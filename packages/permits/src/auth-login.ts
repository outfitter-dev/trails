import {
  AUTH_LOGIN_META_KEY,
  PermitError,
  Result,
  resource,
  trail,
} from '@ontrails/core';
import type { Resource, Trail, TrailContext } from '@ontrails/core';
import { z } from 'zod';

import { authResource, authResourceConfigSchema } from './auth-resource.js';
import type { AuthResourceConfig } from './auth-resource.js';
import type { AuthAdapter } from './adapters/adapter.js';
import {
  authLogoutHostResource,
  authLogoutInputSchema,
  authLogoutReceiptSchema,
} from './auth-logout.js';
import type { AuthLogoutReceipt } from './auth-logout.js';
import {
  authStatusHostResource,
  authStatusInputSchema,
  authStatusOutputSchema,
} from './auth-status.js';
import type { AuthStatus } from './auth-status.js';
import type { LoginReceipt } from './login/browser.js';

/** Input for `auth.login`: whether to use the device flow. */
export const authLoginInputSchema = z.object({
  device: z.boolean().default(false),
});
/** Token-free summary of a sign-in, returned by `auth.login`. */
export const authLoginReceiptSchema = z.object({
  audience: z.string(),
  clientId: z.string(),
  expiresAt: z.number().optional(),
  issuer: z.string(),
  scopes: z.array(z.string()).readonly(),
  storage: z.string(),
});

/** Host capability that runs sign-in for the `auth.login` trail. */
export interface AuthLoginHost {
  execute(
    input: z.infer<typeof authLoginInputSchema>,
    ctx: TrailContext
  ): Promise<Result<LoginReceipt, PermitError>>;
}

/** The CLI supplies local interaction and credential storage through this port. */
export const authLoginHostResource = resource<AuthLoginHost>(
  'auth.login-host',
  {
    create: () =>
      Result.err(new PermitError('The CLI login host is unavailable.')),
    description: 'Local login interaction and credential storage',
    mock: () => ({
      execute: async () =>
        Result.ok({
          audience: 'test-app',
          clientId: 'test-client',
          issuer: 'https://issuer.example',
          scopes: [],
          storage: 'memory',
        }),
    }),
  }
);

type AuthLoginTrail = Trail<
  z.infer<typeof authLoginInputSchema>,
  z.infer<typeof authLoginReceiptSchema>
>;
type AuthLogoutTrail = Trail<
  z.infer<typeof authLogoutInputSchema>,
  AuthLogoutReceipt
>;
type AuthStatusTrail = Trail<z.infer<typeof authStatusInputSchema>, AuthStatus>;
const configurations = new WeakMap<object, AuthResourceConfig>();

/** Read the static factory configuration when the CLI installs its host port. */
export const getAuthLoginConfiguration = (
  value: object
): AuthResourceConfig | undefined => configurations.get(value);

/**
 * Auth resource, trails and host resources that `authLogin` adds to a topo.
 * Only `auth` is present unless the JWT configuration has an issuer, an
 * audience and a login client.
 */
export interface AuthLoginModule extends Readonly<Record<string, unknown>> {
  readonly auth: Resource<AuthAdapter, AuthResourceConfig | undefined>;
  readonly login?: AuthLoginTrail | undefined;
  readonly loginHost?: typeof authLoginHostResource | undefined;
  readonly logout?: AuthLogoutTrail | undefined;
  readonly logoutHost?: typeof authLogoutHostResource | undefined;
  readonly status?: AuthStatusTrail | undefined;
  readonly statusHost?: typeof authStatusHostResource | undefined;
}

/**
 * Contribute the canonical login trail before topo construction. The same static
 * configuration creates the verifier, so a runtime profile cannot change graph
 * membership behind an already compiled lock.
 *
 * @example
 * ```ts
 * const authentication = authLogin({
 *   adapter: 'jwt',
 *   audience: 'https://app.example',
 *   issuer: 'https://issuer.example',
 *   login: {
 *     clientId: 'native-client',
 *     grantTypes: ['authorization_code'],
 *     redirectUris: ['http://127.0.0.1/callback'],
 *     resource: 'https://app.example',
 *     scopes: [],
 *   },
 * });
 * const app = topo('example', authentication);
 * ```
 */
export const authLogin = (
  configuration: AuthResourceConfig
): AuthLoginModule => {
  const config = authResourceConfigSchema.parse(configuration);
  // Keep resolved values in the parsing closure, outside serializable defaults.
  const schema = authResourceConfigSchema
    .removeDefault()
    .optional()
    .overwrite((value) => value ?? config)
    .refine(
      (value) => JSON.stringify(value) === JSON.stringify(config),
      'Auth configuration must match the configuration used to construct this topo'
    );
  const auth = resource<AuthAdapter, typeof schema>('auth', {
    ...authResource,
    config: schema,
  });
  if (
    config.adapter !== 'jwt' ||
    !config.issuer ||
    !config.audience ||
    !config.login?.clientId
  ) {
    return { auth };
  }
  const authLoginMeta = {
    audience: config.audience,
    issuer: config.issuer,
    ...config.login,
  };
  const login = trail('auth.login', {
    allowedSurfaces: ['cli'],
    description: "Sign in through the app's configured issuer",
    implementation: async (input, ctx) => {
      // Resolve the verifier resource to validate this invocation's static config.
      auth.from(ctx);
      const result: Result<LoginReceipt, PermitError> =
        await authLoginHostResource.from(ctx).execute(input, ctx);
      return result;
    },
    input: authLoginInputSchema,
    intent: 'write',
    meta: { [AUTH_LOGIN_META_KEY]: authLoginMeta },
    output: authLoginReceiptSchema,
    permit: 'public',
    resources: [auth, authLoginHostResource],
  });
  const logout = trail('auth.logout', {
    allowedSurfaces: ['cli'],
    description:
      'Revoke stored CLI credentials where supported and clear local storage',
    implementation: async (_input, ctx) => {
      // Resolve the verifier resource to validate this invocation's static config.
      auth.from(ctx);
      const result: Result<AuthLogoutReceipt, PermitError> =
        await authLogoutHostResource.from(ctx).execute(ctx);
      return result;
    },
    input: authLogoutInputSchema,
    intent: 'write',
    meta: { [AUTH_LOGIN_META_KEY]: authLoginMeta },
    output: authLogoutReceiptSchema,
    permit: 'public',
    resources: [auth, authLogoutHostResource],
  });
  const status = trail('auth.status', {
    allowedSurfaces: ['cli'],
    description:
      'Inspect the current CLI credential, its source and the store in use',
    implementation: async (_input, ctx) => {
      // Resolve the verifier resource to validate this invocation's static config.
      auth.from(ctx);
      const result: Result<AuthStatus, PermitError> =
        await authStatusHostResource.from(ctx).execute(ctx);
      return result;
    },
    input: authStatusInputSchema,
    intent: 'read',
    meta: { [AUTH_LOGIN_META_KEY]: authLoginMeta },
    output: authStatusOutputSchema,
    permit: 'public',
    resources: [auth, authStatusHostResource],
  });
  configurations.set(login, config);
  configurations.set(logout, config);
  configurations.set(status, config);
  return {
    auth,
    login,
    loginHost: authLoginHostResource,
    logout,
    logoutHost: authLogoutHostResource,
    status,
    statusHost: authStatusHostResource,
  };
};
