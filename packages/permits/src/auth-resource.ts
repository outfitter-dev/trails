import { Result, resource } from '@ontrails/core';
import { z } from 'zod';

import type { AuthAdapter } from './adapters/adapter.js';
import { createJwtAdapter } from './adapters/jwt.js';
import { parseOAuthUrl } from './oauth-format.js';
import type { JwtAdapterOptions } from './adapters/jwt.js';

const authNoneConfigSchema = z
  .object({
    adapter: z.literal('none'),
  })
  .readonly();

const authJwtConfigSchema = z
  .object({
    adapter: z.literal('jwt'),
    allowedAlgorithms: z
      .array(z.enum(['HS256', 'RS256', 'ES256', 'EdDSA']))
      .readonly()
      .optional(),
    audience: z.string().optional(),
    clockSkewSeconds: z.number().int().nonnegative().optional(),
    issuer: z.string().optional(),
    jwksUrl: z.string().optional(),
    login: z
      .object({
        clientId: z.string().min(1),
        grantTypes: z
          .array(
            z.enum([
              'authorization_code',
              'refresh_token',
              'urn:ietf:params:oauth:grant-type:device_code',
            ])
          )
          .min(1)
          .readonly(),
        redirectUris: z.array(z.url()).readonly().default([]),
        resource: z
          .string()
          .refine((value) => parseOAuthUrl(value, 'login resource').isOk(), {
            message:
              'Login resource must be an exact HTTPS protected-resource URI',
          }),
        scopes: z.array(z.string().min(1)).readonly().default([]),
      })
      .strict()
      .readonly()
      .optional(),
    requireExpiration: z.boolean().optional(),
    rolesClaim: z.string().min(1).optional(),
    scopesClaim: z.string().min(1).optional(),
    secret: z.string().min(1).optional(),
  })
  .strict()
  .refine(
    (config) =>
      config.secret !== undefined ||
      (Boolean(config.issuer) && Boolean(config.audience)),
    {
      message: 'JWT requires a secret or an issuer and expected audience',
    }
  )
  .readonly();

/**
 * Schema for the `auth` resource configuration. Defaults to the `none` adapter,
 * which never produces a permit.
 */
export const authResourceConfigSchema = z
  .discriminatedUnion('adapter', [authNoneConfigSchema, authJwtConfigSchema])
  .default({ adapter: 'none' });

/** Settings for the `auth` resource: no authentication, or JWT verification. */
export type AuthResourceConfig = z.infer<typeof authResourceConfigSchema>;

const createNoopAdapter = (): AuthAdapter => ({
  // oxlint-disable-next-line require-await -- no-op adapter satisfies async interface
  authenticate: async () => Result.ok(null),
});

const createAdapter = (config: AuthResourceConfig): AuthAdapter => {
  switch (config.adapter) {
    case 'none': {
      return createNoopAdapter();
    }
    case 'jwt': {
      const jwtOptions: JwtAdapterOptions = {
        ...(config.allowedAlgorithms === undefined
          ? {}
          : { allowedAlgorithms: config.allowedAlgorithms }),
        ...(config.audience === undefined ? {} : { audience: config.audience }),
        ...(config.clockSkewSeconds === undefined
          ? {}
          : { clockSkewSeconds: config.clockSkewSeconds }),
        ...(config.issuer === undefined ? {} : { issuer: config.issuer }),
        ...(config.requireExpiration === undefined
          ? {}
          : { requireExpiration: config.requireExpiration }),
        ...(config.rolesClaim === undefined
          ? {}
          : { rolesClaim: config.rolesClaim }),
        ...(config.scopesClaim === undefined
          ? {}
          : { scopesClaim: config.scopesClaim }),
        ...(config.secret === undefined ? {} : { secret: config.secret }),
        ...(config.jwksUrl === undefined ? {} : { jwksUrl: config.jwksUrl }),
      };
      return createJwtAdapter(jwtOptions);
    }
    default: {
      const exhaustive: never = config;
      void exhaustive;
      return createNoopAdapter();
    }
  }
};

/**
 * Auth resource — manages the auth adapter lifecycle.
 *
 * Defaults to a no-op adapter that always succeeds with a null permit, and
 * can be configured through `ResourceSpec.config` to materialize built-in
 * adapters such as JWT.
 */
export const authResource = resource<AuthAdapter>('auth', {
  config: authResourceConfigSchema,
  create: (resourceCtx) =>
    Result.ok(createAdapter(resourceCtx.config as AuthResourceConfig)),
  description: 'Authentication adapter',
  meta: { category: 'infrastructure' },
  mock: createNoopAdapter,
});
