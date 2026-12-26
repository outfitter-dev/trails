import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { env } from '../extensions.js';
import { deriveConfig } from '../resolve.js';

const baseSchema = z.object({
  debug: z.boolean().default(false),
  host: z.string().default('localhost'),
  port: z.number().default(3000),
});

describe('deriveConfig', () => {
  describe('schema defaults', () => {
    test('applies schema defaults when no other source provides values', () => {
      const result = deriveConfig({ schema: baseSchema });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap()).toEqual({
        debug: false,
        host: 'localhost',
        port: 3000,
      });
    });

    test('applies a whole-object default when every source is absent', () => {
      const schema = z
        .object({ host: z.string() })
        .default({ host: 'root-default' });

      const result = deriveConfig({ schema });

      expect(result.unwrap()).toEqual({ host: 'root-default' });
    });
  });

  describe('base config', () => {
    test('overrides schema defaults', () => {
      const result = deriveConfig({
        base: { host: 'example.com', port: 8080 },
        schema: baseSchema,
      });

      expect(result.isOk()).toBe(true);
      const value = result.unwrap();
      expect(value.host).toBe('example.com');
      expect(value.port).toBe(8080);
      // Schema default preserved for unspecified fields
      expect(value.debug).toBe(false);
    });
  });

  describe('profiles', () => {
    test('overrides base config for matching profile', () => {
      const result = deriveConfig({
        base: { host: 'example.com', port: 8080 },
        profile: 'production',
        profiles: {
          production: { host: 'prod.example.com', port: 443 },
        },
        schema: baseSchema,
      });

      expect(result.isOk()).toBe(true);
      const value = result.unwrap();
      expect(value.host).toBe('prod.example.com');
      expect(value.port).toBe(443);
      expect(value.debug).toBe(false);
    });

    test('silently ignores unrecognized profile (base only)', () => {
      const result = deriveConfig({
        base: { host: 'example.com' },
        profile: 'staging',
        profiles: {
          production: { host: 'prod.example.com' },
        },
        schema: baseSchema,
      });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap().host).toBe('example.com');
    });
  });

  describe('local overrides', () => {
    test('deep-merge on top of profile', () => {
      const nestedSchema = z.object({
        db: z
          .object({
            host: z.string().default('localhost'),
            port: z.number().default(5432),
          })
          .default({}),
      });

      const result = deriveConfig({
        base: { db: { host: 'db.example.com', port: 5432 } },
        localOverrides: { db: { port: 9999 } },
        profile: 'production',
        profiles: {
          production: { db: { host: 'prod-db.example.com' } },
        },
        schema: nestedSchema,
      });

      expect(result.isOk()).toBe(true);
      const value = result.unwrap();
      expect(value.db.host).toBe('prod-db.example.com');
      expect(value.db.port).toBe(9999);
    });
  });

  describe('env var overrides', () => {
    test('overrides all other sources', () => {
      const schema = z.object({
        host: env(z.string(), 'APP_HOST').default('localhost'),
        port: env(z.number(), 'APP_PORT').default(3000),
      });

      const result = deriveConfig({
        base: { host: 'example.com', port: 8080 },
        env: { APP_HOST: 'env-host.example.com', APP_PORT: '9090' },
        schema,
      });

      expect(result.isOk()).toBe(true);
      const value = result.unwrap();
      expect(value.host).toBe('env-host.example.com');
      expect(value.port).toBe(9090);
    });

    test('applies bindings through optional and default root wrappers', () => {
      const objectSchema = z.object({
        host: env(z.string(), 'APP_HOST'),
      });

      for (const schema of [
        objectSchema.optional(),
        objectSchema.default({ host: 'root-default' }),
      ]) {
        const result = deriveConfig({
          base: { host: 'base.example.com' },
          env: { APP_HOST: 'env.example.com' },
          schema,
        });

        expect(result.unwrap()).toEqual({ host: 'env.example.com' });
      }
    });

    test('coerces string to number', () => {
      const schema = z.object({
        port: env(z.number(), 'PORT').default(3000),
      });

      const result = deriveConfig({
        env: { PORT: '8080' },
        schema,
      });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap().port).toBe(8080);
    });

    test('coerces env values through catch wrappers', () => {
      const schema = z.object({
        port: env(z.number().catch(3000), 'PORT'),
      });

      const result = deriveConfig({
        env: { PORT: '8080' },
        schema,
      });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap().port).toBe(8080);
    });

    test('coerces env values through prefault wrappers', () => {
      const schema = z.object({
        port: env(z.number().prefault(3000), 'PORT'),
      });

      const result = deriveConfig({
        env: { PORT: '8080' },
        schema,
      });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap().port).toBe(8080);
    });

    test('coerces env values through nonoptional wrappers', () => {
      const schema = z.object({
        port: env(z.number().optional().nonoptional(), 'PORT'),
      });

      const result = deriveConfig({
        env: { PORT: '8080' },
        schema,
      });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap().port).toBe(8080);
    });

    test('coerces env values through readonly wrappers', () => {
      const schema = z.object({
        port: env(z.number().readonly(), 'PORT'),
      });

      const result = deriveConfig({
        env: { PORT: '8080' },
        schema,
      });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap().port).toBe(8080);
    });

    test('rejects non-numeric string with Zod error instead of NaN', () => {
      const schema = z.object({
        port: env(z.number(), 'PORT').default(3000),
      });

      const result = deriveConfig({
        env: { PORT: 'abc' },
        schema,
      });

      expect(result.isErr()).toBe(true);
    });

    test('coerces string to boolean', () => {
      const schema = z.object({
        debug: env(z.boolean(), 'DEBUG').default(false),
        verbose: env(z.boolean(), 'VERBOSE').default(false),
      });

      const trueValues = deriveConfig({
        env: { DEBUG: 'true', VERBOSE: '1' },
        schema,
      });
      expect(trueValues.isOk()).toBe(true);
      expect(trueValues.unwrap().debug).toBe(true);
      expect(trueValues.unwrap().verbose).toBe(true);

      const falseValues = deriveConfig({
        env: { DEBUG: 'false', VERBOSE: '0' },
        schema,
      });
      expect(falseValues.isOk()).toBe(true);
      expect(falseValues.unwrap().debug).toBe(false);
      expect(falseValues.unwrap().verbose).toBe(false);
    });

    test('preserves enum-backed env overrides', () => {
      const schema = z.object({
        mode: env(z.enum(['dev', 'prod']), 'APP_MODE').default('dev'),
      });

      const result = deriveConfig({
        env: { APP_MODE: 'prod' },
        schema,
      });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap().mode).toBe('prod');
    });

    test('skips object env bindings instead of replacing nested config with a string', () => {
      const schema = z.object({
        db: env(
          z.object({
            host: z.string(),
            port: z.number(),
          }),
          'DB_CONFIG'
        ),
      });

      const result = deriveConfig({
        base: { db: { host: 'db.example.com', port: 5432 } },
        env: { DB_CONFIG: '{"host":"env.example.com","port":9999}' },
        schema,
      });

      expect(result.isOk()).toBe(true);
      expect(result.unwrap().db).toEqual({
        host: 'db.example.com',
        port: 5432,
      });
    });
  });

  describe('validation', () => {
    test('missing required field returns Result.err', () => {
      const schema = z.object({
        required: z.string(),
      });

      const result = deriveConfig({ schema });

      expect(result.isErr()).toBe(true);
    });
  });

  describe('mutation safety', () => {
    test('repeated resolve() calls do not mutate the original base', () => {
      const schema = z.object({
        host: env(z.string(), 'APP_HOST').default('localhost'),
      });
      const base = { host: 'dev-host' };

      const first = deriveConfig({
        base,
        env: { APP_HOST: 'env-host' },
        schema,
      });
      expect(first.isOk()).toBe(true);
      expect(first.unwrap().host).toBe('env-host');

      const second = deriveConfig({ base, schema });
      expect(second.isOk()).toBe(true);
      expect(second.unwrap().host).toBe('dev-host');
      expect(base.host).toBe('dev-host');
    });
  });

  describe('full stack', () => {
    test('all 6 sources compose correctly', () => {
      const schema = z.object({
        apiUrl: env(z.string(), 'API_URL').default('http://localhost'),
        debug: env(z.boolean(), 'DEBUG').default(false),
        local: z.string().default('default-local'),
        name: z.string().default('app'),
        port: z.number().default(3000),
      });

      const result = deriveConfig({
        // base overrides name
        base: { name: 'my-app', port: 8080 },
        // env overrides debug and apiUrl; flags override apiUrl again
        env: { API_URL: 'https://api.prod.com', DEBUG: 'true' },
        flags: { apiUrl: 'https://api.flag.example' },
        // local overrides local
        localOverrides: { local: 'my-local-value' },
        // profile overrides port
        profile: 'production',
        profiles: { production: { port: 443 } },
        schema,
      });

      expect(result.isOk()).toBe(true);
      const value = result.unwrap();
      // Schema default
      // (nothing left at just default — name was overridden by base)
      // Base
      expect(value.name).toBe('my-app');
      // Profile overrides base port
      expect(value.port).toBe(443);
      // Local overrides
      expect(value.local).toBe('my-local-value');
      // Env overrides
      expect(value.apiUrl).toBe('https://api.flag.example');
      expect(value.debug).toBe(true);
    });
  });
});

describe('empty environment values', () => {
  const emptySchema = z.object({
    debug: env(z.boolean(), 'DEBUG').default(true),
    host: env(z.string(), 'HOST').default('localhost'),
    port: env(z.number(), 'PORT').default(3000),
  });

  test('number and boolean fields treat them as unset', () => {
    const result = deriveConfig({
      base: { port: 8080 },
      env: { DEBUG: '', PORT: ' ' },
      schema: emptySchema,
    });

    expect(result.unwrap()).toEqual({
      debug: true,
      host: 'localhost',
      port: 8080,
    });
  });

  test('string fields keep them', () => {
    const result = deriveConfig({ env: { HOST: '' }, schema: emptySchema });

    expect(result.unwrap().host).toBe('');
  });
});
