import type { WorkerConfig } from 'cf/config';

import { renderTrailsLock } from './render.js';
import type { FromTrailsLockOptions } from './render.js';

export type { FromTrailsLockOptions } from './render.js';

/** Facts rendered for insertion into a consumer-owned typed Worker config. */
export interface CloudflareDeployConfig {
  readonly env: NonNullable<WorkerConfig['env']>;
  readonly triggers: NonNullable<WorkerConfig['triggers']>;
  readonly exports: NonNullable<WorkerConfig['exports']>;
  readonly assets?: NonNullable<WorkerConfig['assets']>;
}

/**
 * Read deployment facts without loading the Trails runtime or rewriting config.
 * @example
 * ```ts
 * import { defineConfig } from 'cf/config';
 * import { fromTrailsLock } from '@ontrails/cloudflare/deploy';
 * export default defineConfig(({ mode }) => ({
 *   worker: {
 *     name: 'my-worker', entrypoint: './src/worker.ts', compatibilityDate: '2026-12-04',
 *     ...fromTrailsLock({ name: 'my-worker', profile: mode }),
 *   },
 * }));
 * ```
 */
export const fromTrailsLock = (
  options: FromTrailsLockOptions = {}
): CloudflareDeployConfig => ({ ...renderTrailsLock(options), exports: {} });
