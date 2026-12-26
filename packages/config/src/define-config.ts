/**
 * Trails-specific config wrapper — `appConfig('trails', ...)` with
 * framework conventions for profile selection and local overrides.
 */

import type { z } from 'zod';

import { appConfig } from './app-config.js';
import { deriveConfig } from './resolve.js';
import { loadTrailsLocalConfigValue } from './trails-config-file.js';
import type { TrailsWorkspaceConfig } from './workspace-types.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Options for defining a Trails app config. */
export interface DefineConfigOptions<T extends z.ZodType> {
  readonly schema: T;
  readonly base?: Partial<z.infer<T>>;
  readonly profiles?: Record<string, Partial<z.infer<T>>>;
  /** When true, fall back to `NODE_ENV` when `TRAILS_ENV` is unset. */
  readonly envFromNodeEnv?: boolean;
  /** Static workspace identity. This is never included in runtime resolution. */
  readonly workspace?: TrailsWorkspaceConfig | undefined;
}

/** Options passed to `resolve()` on a defined config. */
interface DefineConfigResolveOptions {
  readonly profile?: string | undefined;
  readonly env?: Record<string, string | undefined> | undefined;
  /** Working directory for local overrides discovery. Defaults to `process.cwd()`. */
  readonly cwd?: string | undefined;
}

// ---------------------------------------------------------------------------
// Local overrides discovery
// ---------------------------------------------------------------------------

/**
 * Discover and synchronously import a `trails.config.local.*` file.
 *
 * Skipped when `TRAILS_ENV=test` for hermetic test environments.
 */
const discoverLocalOverrides = async (
  cwd: string,
  envRecord: Record<string, string | undefined>
): Promise<Record<string, unknown> | undefined> => {
  if (envRecord['TRAILS_ENV'] === 'test') {
    return undefined;
  }

  const loaded = await loadTrailsLocalConfigValue(cwd);
  return loaded.value === undefined
    ? undefined
    : (loaded.value as Record<string, unknown>);
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Define Trails app config.
 *
 * This is `appConfig('trails', ...)` with the framework's own conventions:
 * `TRAILS_ENV` selects the profile. When `envFromNodeEnv` is true,
 * `NODE_ENV` is used as a fallback when `TRAILS_ENV` is unset.
 *
 * @example
 * ```ts
 * const config = defineConfig({
 *   schema: z.object({
 *     port: z.number().default(3000),
 *     debug: z.boolean().default(false),
 *   }),
 *   base: { port: 8080 },
 *   profiles: {
 *     production: { debug: false },
 *     test: { debug: true, port: 0 },
 *   },
 * });
 *
 * const result = config.resolve();
 * ```
 */
export const defineConfig = <T extends z.ZodType>(
  options: DefineConfigOptions<T>
) => {
  const config = appConfig('trails', { schema: options.schema });

  return {
    ...config,
    base: options.base,
    profiles: options.profiles,
    resolve: async (resolveOpts?: DefineConfigResolveOptions) => {
      const envRecord = {
        ...(resolveOpts?.env ?? process.env),
      } as Record<string, string | undefined>;

      if (
        options.envFromNodeEnv &&
        envRecord['TRAILS_ENV'] === undefined &&
        envRecord['NODE_ENV'] !== undefined
      ) {
        envRecord['TRAILS_ENV'] = envRecord['NODE_ENV'];
      }

      const cwd = resolveOpts?.cwd ?? process.cwd();
      const localOverrides = await discoverLocalOverrides(cwd, envRecord);

      return deriveConfig({
        base: options.base as Record<string, unknown> | undefined,
        env: envRecord,
        localOverrides,
        profile: resolveOpts?.profile ?? envRecord['TRAILS_ENV'],
        profiles: options.profiles as
          | Record<string, Record<string, unknown>>
          | undefined,
        schema: options.schema,
      });
    },
    schema: options.schema,
    workspace: options.workspace,
  };
};
