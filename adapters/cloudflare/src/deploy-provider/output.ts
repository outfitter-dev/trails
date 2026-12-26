import { ConflictError, Result, ValidationError } from '@ontrails/core';
import type {
  DeployFinding,
  DeployOutputReader,
  DeployVerification,
} from '@ontrails/deploy';
import { z } from 'zod';

import { normalizeCron } from '../cron.js';
import type { CloudflareLockFacts } from '../deploy-schema.js';

const OUTPUT_ROOT = '.cloudflare/output';
const OUTPUT_VERSION = 'v1';
const WORKER_ROOT = `${OUTPUT_ROOT}/${OUTPUT_VERSION}/workers/default`;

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
    .record(z.string(), z.looseObject({ type: z.string() }))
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

const BINDING_TYPES = {
  blob: 'r2',
  kv: 'kv',
  queue: 'queue',
  store: 'd1',
} as const;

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

const compareEnv = (
  env: WorkerConfig['env'],
  name: string,
  type: string | undefined,
  fact: DeployFinding['fact']
): readonly DeployFinding[] => {
  const label =
    fact.family === 'resource'
      ? `Binding "${name}" for resource "${fact.id}"`
      : `${fact.family === 'secret' ? 'Secret' : 'Assets binding'} "${name}"`;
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

/** Whether the Worker answers `path` before static assets do. */
const runsWorkerFirst = (
  setting: boolean | readonly string[] | undefined,
  path: string
): boolean => {
  if (setting === undefined || typeof setting === 'boolean') {
    return setting === true;
  }
  return (
    setting.some(
      (pattern) => !pattern.startsWith('!') && matchesRoute(pattern, path)
    ) &&
    !setting.some(
      (pattern) =>
        pattern.startsWith('!') && matchesRoute(pattern.slice(1), path)
    )
  );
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
 * The part of a path below the base path that assets are served from, or
 * undefined when assets, fallbacks included, never see the path.
 */
const deriveAssetPath = (
  basePath: string | undefined,
  path: string
): readonly string[] | undefined => {
  const base = splitPath(basePath ?? '');
  const segments = splitPath(path);
  return base.every((segment, index) => segments[index] === segment)
    ? segments.slice(base.length)
    : undefined;
};

/**
 * Whether a built asset file has this path, directly or as HTML. Cloudflare
 * serves `/mcp` from `mcp`, and also from `mcp.html` or `mcp/index.html` unless
 * the app turns HTML handling off.
 *
 * @see https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/
 */
const hasAssetFor = async (
  output: DeployOutputReader,
  worker: WorkerConfig,
  served: readonly string[]
): Promise<boolean> => {
  const directory = [`${WORKER_ROOT}/assets`, ...served].join('/');
  const children = await output.list(directory);
  const servesHtml = worker.assets?.htmlHandling !== 'none';
  if (servesHtml && children.includes('index.html')) {
    return true;
  }
  const name = served.at(-1);
  if (name === undefined) {
    return false;
  }
  const siblings = await output.list(directory.slice(0, -name.length - 1));
  return (
    (servesHtml && siblings.includes(`${name}.html`)) ||
    (siblings.includes(name) && children.length === 0)
  );
};

/**
 * Cloudflare runs the Worker when no asset matches, unless a not-found setting
 * lets an asset answer instead.
 *
 * @see https://developers.cloudflare.com/workers/static-assets/routing/worker-script/
 */
const canAssetsAnswer = async (
  output: DeployOutputReader,
  worker: WorkerConfig,
  path: string
): Promise<boolean> => {
  if (runsWorkerFirst(worker.assets?.runWorkerFirst, path)) {
    return false;
  }
  const served = deriveAssetPath(worker.assets?.basePath, path);
  if (served === undefined) {
    return false;
  }
  const fallback = worker.assets?.notFoundHandling ?? 'none';
  return fallback !== 'none' || (await hasAssetFor(output, worker, served));
};

const compareHost = async (
  facts: CloudflareLockFacts,
  worker: WorkerConfig,
  output: DeployOutputReader
): Promise<readonly DeployFinding[]> => {
  const { assets, mcp } = facts.host;
  const findings =
    assets === undefined
      ? []
      : compareEnv(worker.env, assets.binding, 'assets', {
          family: 'host',
          id: 'assets',
        });
  if (mcp === undefined || !(await canAssetsAnswer(output, worker, mcp.path))) {
    return findings;
  }
  return [
    ...findings,
    {
      code: 'mcp-behind-assets',
      fact: { family: 'endpoint', id: 'mcp' },
      message: `Static assets can answer "${mcp.path}" before the Worker does. Add it to assets.runWorkerFirst.`,
      severity: 'error',
    },
  ];
};

const compareWorker = async (
  facts: CloudflareLockFacts,
  worker: WorkerConfig,
  output: DeployOutputReader
): Promise<readonly DeployFinding[]> => [
  ...facts.bindings.flatMap(({ binding, resourceId, role }) =>
    compareEnv(
      worker.env,
      binding,
      role === undefined ? undefined : BINDING_TYPES[role],
      { family: 'resource', id: resourceId }
    )
  ),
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
 * creates on deploy has none yet.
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
  const root = await readJson(
    output,
    `${OUTPUT_ROOT}/${OUTPUT_VERSION}/config.json`,
    rootConfigSchema
  );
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
