/**
 * Cloudflare Secrets Store resource for Trails.
 *
 * `cloudflareSecretsStoreSecret` authors an ordinary `resource()` definition
 * wrapping one Secrets Store binding. Such a secret belongs to the account, so
 * several Workers can share it, and the Worker reads its value with an async
 * `get()`. An ordinary Worker secret is a string on `env` and belongs in a
 * resource's config schema instead.
 */

import { InternalError, Result, resource } from '@ontrails/core';
import type { Resource } from '@ontrails/core';

import { registerEnvBinding } from '../env.js';

/**
 * The client trails consume. A real Secrets Store binding satisfies this shape
 * structurally, so the env bridge passes bindings through unchanged.
 */
export interface CloudflareSecretsStoreSecret {
  /** Read the current value. Rejects when the store has no such secret. */
  get(): Promise<string>;
}

/**
 * Create an in-memory {@link CloudflareSecretsStoreSecret} that always answers
 * with `value`.
 *
 * @example
 * ```ts
 * import { createMemorySecretsStoreSecret } from '@ontrails/cloudflare/secrets';
 *
 * const apiKey = createMemorySecretsStoreSecret('test-key');
 * await apiKey.get(); // 'test-key'
 * ```
 */
export const createMemorySecretsStoreSecret = (
  value = 'mock-secret'
): CloudflareSecretsStoreSecret => ({ get: () => Promise.resolve(value) });

/** Options for {@link cloudflareSecretsStoreSecret}. */
export interface CloudflareSecretsStoreSecretOptions {
  /** The name of the binding on the Worker's `env`. */
  readonly binding: string;
  readonly description?: string | undefined;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  /** The secret's name in the store. Defaults to the binding name. */
  readonly secretName?: string | undefined;
}

// A deployed binding may be a remote stub that answers to any property name, so
// `get` is the only thing worth checking.
const isSecretsStoreBinding = (
  value: unknown
): value is CloudflareSecretsStoreSecret =>
  typeof value === 'object' &&
  value !== null &&
  'get' in value &&
  typeof value.get === 'function';

/**
 * Author a Trails resource wrapping a Cloudflare Secrets Store secret.
 *
 * The instance arrives through the Workers env bridge. `create` refuses to run
 * outside a Worker because the binding only exists there. The in-memory mock
 * keeps `testAll(app)` configuration-free.
 *
 * @example
 * ```ts
 * import { cloudflareSecretsStoreSecret } from '@ontrails/cloudflare/secrets';
 * import { trail, Result } from '@ontrails/core';
 * import { z } from 'zod';
 *
 * const signingKey = cloudflareSecretsStoreSecret('signing.key', {
 *   binding: 'SIGNING_KEY',
 * });
 *
 * const checkKey = trail('key.check', {
 *   implementation: async (_input, ctx) => {
 *     const key = await signingKey.from(ctx).get();
 *     return Result.ok({ longEnough: key.length >= 32 });
 *   },
 *   input: z.object({}),
 *   intent: 'read',
 *   output: z.object({ longEnough: z.boolean() }),
 *   resources: [signingKey],
 * });
 * ```
 */
export const cloudflareSecretsStoreSecret = (
  id: string,
  options: CloudflareSecretsStoreSecretOptions
): Resource<CloudflareSecretsStoreSecret> => {
  const { binding, secretName = binding } = options;
  const context = { binding, resourceId: id };
  const definition = resource<CloudflareSecretsStoreSecret>(id, {
    access: 'readonly',
    create: () =>
      Result.err(
        new InternalError(
          `Resource "${id}" wraps Cloudflare Secrets Store binding "${binding}", which only exists on a Workers env. Serve the topo with createWorkersHandler from @ontrails/cloudflare/workers, or rely on the in-memory mock in tests.`,
          { context }
        )
      ),
    description:
      options.description ??
      `Cloudflare Secrets Store secret bound to "${binding}"`,
    meta: {
      ...options.meta,
      'cloudflare.binding': binding,
      'cloudflare.secret': secretName,
      'cloudflare.service': 'secrets-store',
    },
    mock: () => createMemorySecretsStoreSecret(),
  });
  registerEnvBinding(definition, {
    binding,
    fromEnv: (value) =>
      isSecretsStoreBinding(value)
        ? Result.ok(value)
        : Result.err(
            new InternalError(
              typeof value === 'string'
                ? `Worker env binding "${binding}" for resource "${id}" is an ordinary Worker secret or variable, not a Secrets Store binding. Bind a Secrets Store secret, or declare the name in a resource's config schema instead.`
                : `Worker env binding "${binding}" for resource "${id}" is not a Secrets Store secret. Check the binding in your Worker configuration.`,
              { context }
            )
          ),
  });
  return definition;
};
