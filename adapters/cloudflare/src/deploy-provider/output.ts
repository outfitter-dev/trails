import { ConflictError, Result, ValidationError } from '@ontrails/core';
import type {
  DeployFinding,
  DeployOutputReader,
  DeployVerification,
} from '@ontrails/deploy';
import { z } from 'zod';

import { normalizeCron } from '../cron.js';
import type { CloudflareLockFacts } from '../deploy-schema.js';
import { matchesRedirect } from './redirects.js';

const OUTPUT_ROOT = '.cloudflare/output';
const OUTPUT_VERSION = 'v1';
export const BUILD_DIRECTORY = `${OUTPUT_ROOT}/${OUTPUT_VERSION}`;
/** The root config, which `cf build` rewrites every time. */
export const BUILD_CONFIG_FILE = `${BUILD_DIRECTORY}/config.json`;
const WORKER_ROOT = `${BUILD_DIRECTORY}/workers/default`;
const ASSETS_ROOT = `${WORKER_ROOT}/assets`;

/**
 * The parts of Build Output v1 this check relies on, and the fields every v1
 * file carries, so that an incomplete build fails here and not on deploy.
 * Everything else is the app's own business and passes through.
 *
 * @see https://developers.cloudflare.com/cf/projects/build-output/
 */
const rootConfigSchema = z.looseObject({
  buildContext: z.looseObject({
    isPreview: z.boolean(),
    mode: z.string().optional(),
  }),
});

const workerConfigSchema = z.looseObject({
  assets: z
    .looseObject({
      basePath: z.string().optional(),
      htmlHandling: z.string().optional(),
      notFoundHandling: z.string().optional(),
      runWorkerFirst: z.union([z.boolean(), z.array(z.string())]).optional(),
    })
    .optional(),
  compatibilityDate: z.string(),
  env: z
    .record(
      z.string(),
      z.looseObject({
        allowedDestinationAddresses: z.array(z.string()).optional(),
        allowedSenderAddresses: z.array(z.string()).optional(),
        destinationAddress: z.string().optional(),
        secretName: z.string().optional(),
        simple: z
          .looseObject({ limit: z.number(), period: z.number() })
          .optional(),
        type: z.string(),
      })
    )
    .default(() => ({})),
  name: z.string(),
  triggers: z
    .array(
      z.looseObject({
        name: z.string().optional(),
        schedule: z.string().optional(),
        type: z.string(),
      })
    )
    .default(() => []),
});

type WorkerConfig = z.infer<typeof workerConfigSchema>;

const EMAIL_TYPE = 'send-email';
const RATE_LIMIT_TYPE = 'rate-limit';
const SECRETS_STORE_TYPE = 'secrets-store-secret';

const BINDING_TYPES = {
  blob: 'r2',
  kv: 'kv',
  queue: 'queue',
  store: 'd1',
} as const;

const deriveBindingType = ({
  email,
  rateLimit,
  role,
  secretName,
}: CloudflareLockFacts['bindings'][number]): string | undefined => {
  if (secretName !== undefined) {
    return SECRETS_STORE_TYPE;
  }
  if (rateLimit !== undefined) {
    return RATE_LIMIT_TYPE;
  }
  if (email !== undefined) {
    return EMAIL_TYPE;
  }
  return role === undefined ? undefined : BINDING_TYPES[role];
};

const readJson = async <Schema extends z.ZodType>(
  output: DeployOutputReader,
  path: string,
  schema: Schema
): Promise<Result<z.infer<Schema>, ValidationError>> => {
  const text = await output.read(path);
  if (text === undefined) {
    return Result.err(
      new ValidationError(
        `The Cloudflare build output has no ${path}. Run cf build again.`
      )
    );
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return Result.err(
      new ValidationError(
        `${path} is not valid JSON.`,
        error instanceof Error ? { cause: error } : undefined
      )
    );
  }
  const parsed = schema.safeParse(value);
  return parsed.success
    ? Result.ok(parsed.data)
    : Result.err(
        new ValidationError(
          `${path} does not have the ${OUTPUT_VERSION} shape this version of @ontrails/cloudflare can check.`,
          { cause: parsed.error }
        )
      );
};

const HOST_LABELS: Readonly<Record<string, string>> = {
  analytics: 'Analytics binding',
  assets: 'Assets binding',
};

const compareEnv = (
  env: WorkerConfig['env'],
  name: string,
  type: string | undefined,
  fact: DeployFinding['fact']
): readonly DeployFinding[] => {
  const label =
    fact.family === 'resource'
      ? `Binding "${name}" for resource "${fact.id}"`
      : `${fact.family === 'secret' ? 'Secret' : (HOST_LABELS[fact.id] ?? 'Binding')} "${name}"`;
  const built = Object.hasOwn(env, name) ? env[name] : undefined;
  if (built === undefined) {
    return [
      {
        code: fact.family === 'secret' ? 'secret-missing' : 'binding-missing',
        fact,
        message: `${label} is missing from the built Worker.`,
        severity: 'error',
      },
    ];
  }
  return type === undefined || built.type === type
    ? []
    : [
        {
          code: 'binding-type-changed',
          fact,
          message: `${label} has type "${built.type}" in the built Worker, but the app needs "${type}".`,
          severity: 'error',
        },
      ];
};

/** A Secrets Store binding can keep its name and type but read another secret. */
const compareSecretName = (
  env: WorkerConfig['env'],
  { binding, resourceId, secretName }: CloudflareLockFacts['bindings'][number]
): readonly DeployFinding[] => {
  const built = Object.hasOwn(env, binding) ? env[binding] : undefined;
  if (
    secretName === undefined ||
    built?.type !== SECRETS_STORE_TYPE ||
    built.secretName === secretName
  ) {
    return [];
  }
  const actual =
    built.secretName === undefined
      ? 'names no secret'
      : `reads the secret "${built.secretName}"`;
  return [
    {
      code: 'binding-secret-changed',
      fact: { family: 'resource', id: resourceId },
      message: `Binding "${binding}" for resource "${resourceId}" ${actual} in the built Worker, but the app needs "${secretName}".`,
      severity: 'error',
    },
  ];
};

const describeRateLimit = (
  rateLimit: { readonly limit: number; readonly period: number } | undefined
): string =>
  rateLimit === undefined
    ? 'no limit'
    : `${rateLimit.limit} calls in ${rateLimit.period} seconds`;

const compareRateLimit = (
  env: WorkerConfig['env'],
  { binding, rateLimit, resourceId }: CloudflareLockFacts['bindings'][number]
): readonly DeployFinding[] => {
  const built = Object.hasOwn(env, binding) ? env[binding] : undefined;
  if (
    rateLimit === undefined ||
    built?.type !== RATE_LIMIT_TYPE ||
    (built.simple?.limit === rateLimit.limit &&
      built.simple.period === rateLimit.period)
  ) {
    return [];
  }
  return [
    {
      code: 'binding-limit-changed',
      fact: { family: 'resource', id: resourceId },
      message: `Binding "${binding}" for resource "${resourceId}" allows ${describeRateLimit(built.simple)} in the built Worker, but the app declares ${describeRateLimit(rateLimit)}.`,
      severity: 'error',
    },
  ];
};

/** The addresses as one text that does not depend on their order. */
const addressKey = (addresses: readonly string[] | undefined): string =>
  JSON.stringify(addresses?.toSorted() ?? null);

const compareEmail = (
  env: WorkerConfig['env'],
  { binding, email, resourceId }: CloudflareLockFacts['bindings'][number]
): readonly DeployFinding[] => {
  const built = Object.hasOwn(env, binding) ? env[binding] : undefined;
  if (email === undefined || built?.type !== EMAIL_TYPE) {
    return [];
  }
  // A build may name one fixed recipient instead of a list. Cloudflare allows
  // only one of the two, and they restrict a message in the same way.
  const destinations =
    built.destinationAddress === undefined
      ? built.allowedDestinationAddresses
      : [built.destinationAddress];
  return (
    [
      ['to', destinations, email.allowedDestinationAddresses],
      ['from', built.allowedSenderAddresses, email.allowedSenderAddresses],
    ] as const
  )
    .filter(
      ([, actual, declared]) => addressKey(actual) !== addressKey(declared)
    )
    .map(([direction]) => ({
      code: 'binding-addresses-changed',
      fact: { family: 'resource', id: resourceId },
      message: `Binding "${binding}" for resource "${resourceId}" allows other addresses to send ${direction} in the built Worker than the app declares.`,
      severity: 'error',
    }));
};

const compareTriggers = (
  facts: CloudflareLockFacts,
  triggers: WorkerConfig['triggers']
): readonly DeployFinding[] => {
  const crons = new Set(
    triggers.flatMap(({ schedule, type }) =>
      type === 'scheduled' && schedule !== undefined
        ? [normalizeCron(schedule)]
        : []
    )
  );
  const queues = new Set(
    triggers.flatMap(({ name, type }) =>
      type === 'queue' && name !== undefined ? [name] : []
    )
  );
  return [
    ...facts.schedules
      .filter(({ cron }) => !crons.has(cron))
      .map(({ cron, sourceId }): DeployFinding => ({
        code: 'schedule-missing',
        fact: { family: 'trigger', id: sourceId },
        message: `Schedule "${sourceId}" needs cron "${cron}", which is missing from the built Worker.`,
        severity: 'error',
      })),
    ...facts.queueConsumers
      .filter(({ queue }) => !queues.has(queue))
      .map(({ queue, sourceId }): DeployFinding => ({
        code: 'queue-consumer-missing',
        fact: { family: 'trigger', id: sourceId },
        message: `The built Worker does not consume queue "${queue}", which "${sourceId}" needs.`,
        severity: 'error',
      })),
  ];
};

/** `*` matches any run of characters, slashes included. */
const matchesRoute = (pattern: string, path: string): boolean =>
  new RegExp(
    `^${pattern
      .split('*')
      .map((part) => RegExp.escape(part))
      .join('.*')}$`
  ).test(path);

/**
 * Where Cloudflare sends `path` first: to the Worker, to the assets even when
 * none matches, or undefined to try the assets and then run the Worker.
 */
const deriveRoute = (
  setting: boolean | readonly string[] | undefined,
  path: string
): 'assets' | 'worker' | undefined => {
  if (setting === undefined || typeof setting === 'boolean') {
    return setting === true ? 'worker' : undefined;
  }
  const excluded = setting.some(
    (pattern) => pattern.startsWith('!') && matchesRoute(pattern.slice(1), path)
  );
  if (excluded) {
    return 'assets';
  }
  return setting.some((pattern) => matchesRoute(pattern, path))
    ? 'worker'
    : undefined;
};

const decodeSegment = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** Path segments as the names of asset files, which are not URL-encoded. */
const splitPath = (path: string): string[] =>
  path
    .split('/')
    .filter((segment) => segment !== '')
    .map(decodeSegment);

/**
 * The decoded path below the base path that assets are served from, or
 * undefined when assets, fallbacks included, never see the path.
 */
const deriveAssetPath = (
  basePath: string | undefined,
  path: string
): string | undefined => {
  const base = splitPath(basePath ?? '');
  const segments = splitPath(path);
  if (!base.every((segment, index) => segments[index] === segment)) {
    return undefined;
  }
  const served = segments.slice(base.length);
  const isDirectory = path.endsWith('/') && served.length > 0;
  return `/${served.join('/')}${isDirectory ? '/' : ''}`;
};

const hasAsset = async (
  output: DeployOutputReader,
  file: string
): Promise<boolean> => {
  const nameStart = file.lastIndexOf('/') + 1;
  // The listing keeps the case of names on a disk that ignores case.
  const siblings = await output.list(
    `${ASSETS_ROOT}${file.slice(0, nameStart - 1)}`
  );
  return (
    siblings.includes(file.slice(nameStart)) &&
    (await output.isFile(`${ASSETS_ROOT}${file}`))
  );
};

/**
 * Files that answer a path or redirect it. Unless the app turns HTML handling
 * off, one page answers `/a`, `/a/`, `/a.html`, `/a/index` and `/a/index.html`.
 *
 * @see https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/
 */
const listMatchingFiles = (
  worker: WorkerConfig,
  path: string
): readonly string[] => {
  if (worker.assets?.htmlHandling === 'none') {
    return [path];
  }
  const page = path.replace(/(?:\/(?:index(?:\.html)?)?|\.html)$/, '');
  return [
    path,
    ...[path, page].flatMap((name) => [`${name}.html`, `${name}/index.html`]),
  ];
};

/**
 * Files that answer when nothing matches a path. Without one, Cloudflare runs
 * the Worker. It also runs the Worker when `runWorkerFirst` lists no routes,
 * except for a page load in a browser, which no MCP client sends.
 *
 * @see https://developers.cloudflare.com/workers/static-assets/routing/worker-script/
 */
const listFallbackFiles = (
  worker: WorkerConfig,
  path: string
): readonly string[] => {
  if (!Array.isArray(worker.assets?.runWorkerFirst)) {
    return [];
  }
  switch (worker.assets.notFoundHandling) {
    case 'single-page-application': {
      return ['/index.html'];
    }
    case '404-page': {
      // The nearest directory that has a 404.html answers.
      const directories = path.split('/').slice(0, -1);
      return directories.map(
        (_segment, index) =>
          `${directories.slice(0, index + 1).join('/')}/404.html`
      );
    }
    default: {
      return [];
    }
  }
};

/** Whether the built assets can answer `path` before the Worker does. */
const canAssetsAnswer = async (
  output: DeployOutputReader,
  worker: WorkerConfig,
  path: string
): Promise<boolean> => {
  const route = deriveRoute(worker.assets?.runWorkerFirst, path);
  if (route !== undefined) {
    return route === 'assets';
  }
  const served = deriveAssetPath(worker.assets?.basePath, path);
  if (served === undefined) {
    return false;
  }
  const redirects = await output.read(`${ASSETS_ROOT}/_redirects`);
  if (matchesRedirect(redirects ?? '', path, worker.assets?.htmlHandling)) {
    return true;
  }
  const found = await Promise.all(
    [
      ...listMatchingFiles(worker, served),
      ...listFallbackFiles(worker, served),
    ].map((file) => hasAsset(output, file))
  );
  return found.includes(true);
};

const compareHost = async (
  facts: CloudflareLockFacts,
  worker: WorkerConfig,
  output: DeployOutputReader
): Promise<readonly DeployFinding[]> => {
  const { analytics, assets, mcp } = facts.host;
  const findings = [
    ...(analytics === undefined
      ? []
      : compareEnv(worker.env, analytics.binding, 'analytics-engine-dataset', {
          family: 'host',
          id: 'analytics',
        })),
    ...(assets === undefined
      ? []
      : compareEnv(worker.env, assets.binding, 'assets', {
          family: 'host',
          id: 'assets',
        })),
  ];
  if (mcp === undefined || !(await canAssetsAnswer(output, worker, mcp.path))) {
    return findings;
  }
  return [
    ...findings,
    {
      code: 'mcp-behind-assets',
      fact: { family: 'endpoint', id: 'mcp' },
      message: `Static assets can answer "${mcp.path}" before the Worker does. Add it to assets.runWorkerFirst, with no "!" route that excludes it.`,
      severity: 'error',
    },
  ];
};

const compareWorker = async (
  facts: CloudflareLockFacts,
  worker: WorkerConfig,
  output: DeployOutputReader
): Promise<readonly DeployFinding[]> => [
  ...facts.bindings.flatMap((fact) => [
    ...compareEnv(worker.env, fact.binding, deriveBindingType(fact), {
      family: 'resource',
      id: fact.resourceId,
    }),
    ...compareSecretName(worker.env, fact),
    ...compareRateLimit(worker.env, fact),
    ...compareEmail(worker.env, fact),
  ]),
  ...[...new Set(facts.requiredSecrets.map(({ name }) => name))].flatMap(
    (name) =>
      compareEnv(worker.env, name, 'secret', { family: 'secret', id: name })
  ),
  ...compareTriggers(facts, worker.triggers),
  ...(await compareHost(facts, worker, output)),
];

/**
 * Compare the lock with what `cf build` resolved for the main Worker.
 *
 * Bindings compare by name and type, never by ID, because a binding Cloudflare
 * creates on deploy has none yet. A Secrets Store binding also compares by the
 * secret it reads, a rate limiter by its limit and an email binding by its
 * allowed addresses.
 */
export const verifyCloudflareOutput = async (
  facts: CloudflareLockFacts,
  output: DeployOutputReader,
  profile: string | undefined
): Promise<Result<DeployVerification, Error>> => {
  const entries = await output.list(OUTPUT_ROOT);
  const versions = entries.filter((name) => !name.startsWith('.'));
  if (versions.length === 0) {
    return Result.ok({ status: 'absent' });
  }
  if (versions.length > 1 || versions[0] !== OUTPUT_VERSION) {
    return Result.err(
      new ValidationError(
        `Cannot check Cloudflare build output ${versions.toSorted().join(', ')}. This version of @ontrails/cloudflare reads ${OUTPUT_VERSION} only.`,
        { context: { found: versions.toSorted(), supported: OUTPUT_VERSION } }
      )
    );
  }
  const root = await readJson(output, BUILD_CONFIG_FILE, rootConfigSchema);
  if (root.isErr()) {
    return root;
  }
  const { isPreview, mode } = root.value.buildContext;
  if (isPreview === true) {
    return Result.err(
      new ConflictError(
        'The Cloudflare build output is for a preview, which cf deploy does not accept. Run cf build again.'
      )
    );
  }
  if (profile !== undefined && mode !== profile) {
    return Result.err(
      new ConflictError(
        `The Cloudflare build output is for ${mode === undefined ? 'no mode' : `mode "${mode}"`}, not "${profile}". Run cf build --mode ${profile}.`,
        { context: { built: mode, requested: profile } }
      )
    );
  }
  const worker = await readJson(
    output,
    `${WORKER_ROOT}/worker.config.json`,
    workerConfigSchema
  );
  if (worker.isErr()) {
    return worker;
  }
  return Result.ok({
    findings: await compareWorker(facts, worker.value, output),
    status: 'verified',
    ...(mode === undefined ? {} : { profile: mode }),
  });
};
