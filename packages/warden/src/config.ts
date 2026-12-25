import { z } from 'zod';

import type { WardenDiagnostic } from './rules/types.js';

/** Accepted values for the Warden `depth` setting. */
export const wardenDepthValues = ['source', 'project', 'topo', 'all'] as const;
/** Accepted values for the Warden `failOn` setting. */
export const wardenFailOnValues = ['error', 'warning'] as const;
/** Accepted values for the Warden `format` setting. */
export const wardenFormatValues = ['summary', 'github', 'json'] as const;
/** Accepted values for the Warden `lock` setting. */
export const wardenLockValues = ['auto', 'cached', 'refresh', 'skip'] as const;
/** Accepted values for the Warden `drafts` setting. */
export const wardenDraftsValues = ['include', 'exclude', 'only'] as const;

const appNameSchema = z.string().min(1);

const wardenScopeSchema = z
  .object({
    exclude: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .default({ exclude: [] });

const wardenConfigObjectSchema = z
  .object({
    apps: z.array(appNameSchema).min(1).optional(),
    depth: z.enum(wardenDepthValues).default('all'),
    drafts: z.enum(wardenDraftsValues).default('include'),
    failOn: z.enum(wardenFailOnValues).default('error'),
    format: z.enum(wardenFormatValues).default('summary'),
    lock: z.enum(wardenLockValues).default('auto'),
    scope: wardenScopeSchema,
  })
  .strict();

/**
 * Schema for the `warden` section of a Trails config.
 *
 * An omitted section parses to the defaults, and unknown keys are rejected.
 */
export const wardenConfigSchema = wardenConfigObjectSchema
  .optional()
  .transform((value) => wardenConfigObjectSchema.parse(value ?? {}));

/** Warden settings with every default filled in. */
export type WardenConfig = z.output<typeof wardenConfigSchema>;
/** Warden settings as written in the `warden` section of a Trails config. */
export type WardenConfigInput = z.input<typeof wardenConfigSchema>;
/**
 * How far a Warden run looks, from single source files to the resolved topo.
 *
 * Each depth includes the ones before it. Advisory rules and the lock drift
 * check run only at `all`.
 */
export type WardenDepth = (typeof wardenDepthValues)[number];
/**
 * Whether a Warden run includes, excludes, or only checks draft-marked files.
 */
export type WardenDraftsMode = (typeof wardenDraftsValues)[number];
/** Lowest diagnostic severity that makes a Warden run fail. */
export type WardenFailOn = (typeof wardenFailOnValues)[number];
/** Output format for a Warden report. */
export type WardenFormat = (typeof wardenFormatValues)[number];
/** Root-relative path globs that Warden leaves out of a run. */
export type WardenScope = z.output<typeof wardenScopeSchema>;
/**
 * How a Warden run treats the committed `trails.lock`.
 *
 * `skip` turns off the drift check and reading of the committed lock.
 */
export type WardenLockMode = (typeof wardenLockValues)[number];

/**
 * Partial Warden settings that override lower layers, such as command line
 * flags.
 */
export interface WardenConfigLayer extends Partial<WardenConfig> {
  readonly noLockMutation?: boolean | undefined;
}

/** Warden settings a run uses after every config layer is merged. */
export interface EffectiveWardenConfig extends WardenConfig {
  readonly noLockMutation: boolean;
}

/** Config layers that `resolveWardenConfig` merges. */
export interface ResolveWardenConfigOptions {
  readonly cli?: WardenConfigLayer | undefined;
  readonly config?: WardenConfigInput | undefined;
  readonly defaults?: Partial<WardenConfig> | undefined;
  readonly env?: Record<string, string | undefined> | undefined;
}

/** Merged Warden settings, with a diagnostic for each invalid layer. */
export interface WardenConfigResolution {
  readonly diagnostics: readonly WardenDiagnostic[];
  readonly effectiveConfig: EffectiveWardenConfig;
}

const baseWardenConfig = (): WardenConfig => {
  const omittedSection: unknown = undefined;
  return wardenConfigSchema.parse(omittedSection);
};

const cleanUndefinedValues = <T extends Record<string, unknown>>(
  value: T
): Partial<T> =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  ) as Partial<T>;

const splitApps = (value: string): readonly string[] =>
  value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

const readEnvLayer = (
  env: Record<string, string | undefined>
): Partial<WardenConfig> =>
  cleanUndefinedValues({
    apps: env['TRAILS_APPS'] ? splitApps(env['TRAILS_APPS']) : undefined,
    depth: env['TRAILS_DEPTH'],
    drafts: env['TRAILS_DRAFTS'],
    failOn: env['TRAILS_FAIL_ON'],
    format: env['TRAILS_FORMAT'],
    lock: env['TRAILS_LOCK'],
  }) as Partial<WardenConfig>;

const configDiagnostic = (message: string): WardenDiagnostic => ({
  filePath: '<warden-config>',
  line: 1,
  message,
  rule: 'warden-config',
  severity: 'error',
});

const formatIssues = (error: z.ZodError): string =>
  error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
      return `${path}: ${issue.message}`;
    })
    .join('; ');

const parseConfigLayer = (
  label: string,
  value: WardenConfigInput | undefined
): {
  readonly data: Partial<WardenConfig>;
  readonly diagnostics: readonly WardenDiagnostic[];
} => {
  if (value === undefined) {
    return { data: {}, diagnostics: [] };
  }

  const parsed = wardenConfigSchema.safeParse(value);
  if (parsed.success) {
    if (typeof value !== 'object' || value === null) {
      return { data: parsed.data, diagnostics: [] };
    }

    return {
      data: Object.fromEntries(
        Object.keys(value).map((key) => [
          key,
          parsed.data[key as keyof WardenConfig],
        ])
      ) as Partial<WardenConfig>,
      diagnostics: [],
    };
  }

  return {
    data: {},
    diagnostics: [
      configDiagnostic(
        `Invalid ${label} Warden config: ${formatIssues(parsed.error)}`
      ),
    ],
  };
};

/**
 * Merge defaults, config file, environment, and command line settings for a
 * Warden run.
 *
 * Later layers win, in that order. An invalid config file or environment layer
 * is dropped and reported as a diagnostic. When the merged settings are still
 * invalid, the defaults are used and a diagnostic says so.
 */
export const resolveWardenConfig = ({
  cli,
  config,
  defaults,
  env = {},
}: ResolveWardenConfigOptions = {}): WardenConfigResolution => {
  const { noLockMutation = false, ...cliConfig } = cli ?? {};
  const defaultLayer = wardenConfigSchema.parse({
    ...baseWardenConfig(),
    ...defaults,
  });
  const configLayer = parseConfigLayer('file', config);
  const envLayer = parseConfigLayer('environment', readEnvLayer(env));
  const merged = {
    ...defaultLayer,
    ...configLayer.data,
    ...envLayer.data,
    ...cleanUndefinedValues(cliConfig),
  };
  const parsed = wardenConfigSchema.safeParse(merged);
  const diagnostics = [...configLayer.diagnostics, ...envLayer.diagnostics];

  if (!parsed.success) {
    return {
      diagnostics: [
        ...diagnostics,
        configDiagnostic(
          `Invalid effective Warden config: ${formatIssues(parsed.error)}`
        ),
      ],
      effectiveConfig: {
        ...defaultLayer,
        noLockMutation,
      },
    };
  }

  return {
    diagnostics,
    effectiveConfig: {
      ...parsed.data,
      noLockMutation,
    },
  };
};
