import { env, secret } from '@ontrails/config';
import { Result, resource, topo } from '@ontrails/core';
import { z } from 'zod';

const api = resource('api', {
  config: z.object({ token: secret(env(z.string(), 'API_TOKEN')) }),
  create: ({ config }) => Result.ok({ token: config.token }),
  mock: () => ({ token: 'mock' }),
});

export const app = topo('config-secrets', { api });
