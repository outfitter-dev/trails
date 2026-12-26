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
 * The parts of Build Output v1 this check relies on. Everything else is the
 * app's own business and passes through.
 *
 * @see https://developers.cloudflare.com/cf/projects/build-output/
 */
const rootConfigSchema = z.looseObject({
  buildContext: z.looseObject({
    isPreview: z.boolean().optional(),
    mode: z.string().optional(),
  }),
});

const workerConfigSchema = z.looseObject({
  assets: z
    .looseObject({
      runWorkerFirst: z.union([z.boolean(), z.array(z.string())]).optional(),
    })
    .optional(),
  env: z
    .record(z.string(), z.looseObject({ type: z.string() }))
    .default(() => ({})),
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

const compareHost = (
  facts: CloudflareLockFacts,
  worker: WorkerConfig,
  hasAssetFiles: boolean
): readonly DeployFinding[] => {
  const { assets, mcp } = facts.host;
  // An app can add static assets in its own config, and the built Worker then
  // has the files but not always an `assets` setting.
  const servesAssets =
    assets !== undefined || worker.assets !== undefined || hasAssetFiles;
  return [
    ...(assets === undefined
      ? []
      : compareEnv(worker.env, assets.binding, 'assets', {
          family: 'host',
          id: 'assets',
        })),
    ...(mcp === undefined ||
    !servesAssets ||
    runsWorkerFirst(worker.assets?.runWorkerFirst, mcp.path)
      ? []
      : [
          {
            code: 'mcp-behind-assets',
            fact: { family: 'endpoint', id: 'mcp' },
            message: `Static assets can answer "${mcp.path}" before the Worker does. Add it to assets.runWorkerFirst.`,
            severity: 'error',
          } as const,
        ]),
  ];
};

const compareWorker = (
  facts: CloudflareLockFacts,
  worker: WorkerConfig,
  hasAssetFiles: boolean
): readonly DeployFinding[] => [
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
  ...compareHost(facts, worker, hasAssetFiles),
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
  const assetFiles = await output.list(`${WORKER_ROOT}/assets`);
  return worker.map((config) => ({
    findings: compareWorker(facts, config, assetFiles.length > 0),
    status: 'verified' as const,
    ...(mode === undefined ? {} : { profile: mode }),
  }));
};
