import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { deprecated, env, secret } from '../extensions.js';
import { checkConfig } from '../doctor.js';

const schema = z.object({
  debug: z.boolean().default(false),
  host: z.string(),
  port: z.number().default(3000),
});

describe('checkConfig', () => {
  describe('valid fields', () => {
    test('reports status "valid" for present and valid fields', () => {
      const result = checkConfig(schema, { host: 'localhost', port: 8080 });

      const hostDiag = result.fields.find((d) => d.path === 'host');
      expect(hostDiag?.status).toBe('valid');
      expect(hostDiag?.value).toBe('localhost');
    });
  });

  describe('missing required fields', () => {
    test('reports status "missing" for absent required fields', () => {
      const result = checkConfig(schema, { port: 8080 });

      const hostDiag = result.fields.find((d) => d.path === 'host');
      expect(hostDiag?.status).toBe('missing');
      expect(hostDiag?.message).toContain('host');
    });
  });

  describe('default fields', () => {
    test('reports status "default" when field uses schema default', () => {
      const result = checkConfig(schema, { host: 'localhost' });

      const portDiag = result.fields.find((d) => d.path === 'port');
      expect(portDiag?.status).toBe('default');
      expect(portDiag?.value).toBe(3000);

      const debugDiag = result.fields.find((d) => d.path === 'debug');
      expect(debugDiag?.status).toBe('default');
      expect(debugDiag?.value).toBe(false);
    });
  });

  describe('invalid fields', () => {
    test('reports status "invalid" with message for wrong-type values', () => {
      const result = checkConfig(schema, {
        host: 'localhost',
        port: 'not-a-number',
      });

      const portDiag = result.fields.find((d) => d.path === 'port');
      expect(portDiag?.status).toBe('invalid');
      expect(portDiag?.message).toBeDefined();
    });

    test('preserves catch semantics for object fields', () => {
      const catchSchema = z.object({
        db: z
          .object({
            host: z.string(),
          })
          .catch({ host: 'fallback' }),
      });

      const result = checkConfig(catchSchema, { db: 'bad' });

      expect(result.valid).toBe(true);
      expect(result.fields).toEqual([
        expect.objectContaining({
          path: 'db',
          status: 'valid',
          value: 'bad',
        }),
      ]);
    });
  });

  describe('deprecated fields', () => {
    test('reports status "deprecated" with migration message', () => {
      const deprecatedSchema = z.object({
        host: z.string(),
        legacyMode: deprecated(z.boolean(), 'Use "mode" instead').default(
          false
        ),
      });

      const result = checkConfig(deprecatedSchema, {
        host: 'localhost',
        legacyMode: true,
      });

      const legacyDiag = result.fields.find((d) => d.path === 'legacyMode');
      expect(legacyDiag?.status).toBe('deprecated');
      expect(legacyDiag?.message).toContain('Use "mode" instead');
    });
  });

  describe('valid flag', () => {
    test('returns valid: true when no missing or invalid fields', () => {
      const result = checkConfig(schema, { host: 'localhost', port: 8080 });
      expect(result.valid).toBe(true);
    });

    test('returns valid: false when required field is missing', () => {
      const result = checkConfig(schema, { port: 8080 });
      expect(result.valid).toBe(false);
    });

    test('returns valid: false when field is invalid', () => {
      const result = checkConfig(schema, {
        host: 'localhost',
        port: 'bad',
      });
      expect(result.valid).toBe(false);
    });

    test('returns valid: true when deprecated fields are present', () => {
      const deprecatedSchema = z.object({
        host: z.string(),
        legacyMode: deprecated(z.boolean(), 'Use "mode" instead').default(
          false
        ),
      });

      const result = checkConfig(deprecatedSchema, {
        host: 'localhost',
        legacyMode: true,
      });
      expect(result.valid).toBe(true);
    });
  });

  describe('env resolution', () => {
    test('treats env-provided value as valid', () => {
      const envSchema = z.object({
        host: env(z.string(), 'APP_HOST'),
      });

      const result = checkConfig(
        envSchema,
        {},
        { env: { APP_HOST: 'envhost' } }
      );
      const hostDiag = result.fields.find((d) => d.path === 'host');
      expect(hostDiag?.status).toBe('valid');
      expect(hostDiag?.value).toBe('envhost');
    });

    test('coerces primitive env vars before reporting field validity', () => {
      const envSchema = z.object({
        debug: env(z.boolean(), 'DEBUG'),
        port: env(z.number(), 'PORT'),
      });

      const result = checkConfig(
        envSchema,
        {},
        { env: { DEBUG: 'true', PORT: '8080' } }
      );

      const debugDiag = result.fields.find((d) => d.path === 'debug');
      const portDiag = result.fields.find((d) => d.path === 'port');

      expect(result.valid).toBe(true);
      expect(debugDiag?.status).toBe('valid');
      expect(debugDiag?.value).toBe(true);
      expect(portDiag?.status).toBe('valid');
      expect(portDiag?.value).toBe(8080);
    });

    test('resolves env vars for nested schema fields', () => {
      const nestedSchema = z.object({
        db: z.object({
          host: env(z.string(), 'DB_HOST'),
          port: z.number().default(5432),
        }),
      });

      const result = checkConfig(
        nestedSchema,
        { db: {} },
        { env: { DB_HOST: 'dbhost.local' } }
      );
      const dbHostDiag = result.fields.find((d) => d.path === 'db.host');
      expect(dbHostDiag?.status).toBe('valid');
      expect(dbHostDiag?.value).toBe('dbhost.local');
    });

    test('walks optional nested object schemas for env overrides', () => {
      const nestedSchema = z.object({
        db: z
          .object({
            host: env(z.string(), 'DB_HOST'),
          })
          .optional(),
      });

      const result = checkConfig(
        nestedSchema,
        {},
        { env: { DB_HOST: 'dbhost.local' } }
      );
      const dbHostDiag = result.fields.find((d) => d.path === 'db.host');

      expect(dbHostDiag?.status).toBe('valid');
      expect(dbHostDiag?.value).toBe('dbhost.local');
    });

    test('skips object env bindings instead of replacing nested values with a string', () => {
      const envSchema = z.object({
        db: env(
          z.object({
            host: z.string(),
            port: z.number(),
          }),
          'DB_CONFIG'
        ),
      });

      const result = checkConfig(
        envSchema,
        { db: { host: 'db.local', port: 5432 } },
        { env: { DB_CONFIG: '{"host":"env.local","port":9999}' } }
      );

      expect(result.valid).toBe(true);
      expect(result.fields.find((d) => d.path === 'db.host')?.value).toBe(
        'db.local'
      );
      expect(result.fields.find((d) => d.path === 'db.port')?.value).toBe(5432);
    });

    test('skips catch-wrapped object env bindings', () => {
      const envSchema = z.object({
        db: env(
          z
            .object({
              host: z.string(),
            })
            .catch({ host: 'fallback' }),
          'DB_CONFIG'
        ),
      });

      const result = checkConfig(
        envSchema,
        { db: { host: 'db.local' } },
        { env: { DB_CONFIG: '{"host":"env.local"}' } }
      );

      expect(result.valid).toBe(true);
      expect(result.fields).toEqual([
        expect.objectContaining({
          path: 'db',
          status: 'valid',
          value: { host: 'db.local' },
        }),
      ]);
    });
  });
});

describe('checkConfig with nested objects that may be absent', () => {
  const nested = z.object({
    db: z
      .object({ pool: z.number(), region: z.string().optional() })
      .default({ pool: 5 }),
    name: z.string(),
    proxy: z.object({ url: z.string() }).nullable(),
    tls: z.object({ cert: z.string() }).optional(),
  });

  test('an absent optional or null object does not require its fields', () => {
    const report = checkConfig(nested, { name: 'x', proxy: null });

    expect(report.valid).toBe(true);
    expect(report.fields.map((field) => field.path)).not.toContain('tls.cert');
    expect(report.fields.map((field) => field.path)).not.toContain('proxy.url');
  });

  test('an absent defaulted object reports the fields of its default', () => {
    const report = checkConfig(nested, { name: 'x', proxy: null });

    expect(report.fields.find((field) => field.path === 'db.pool')).toEqual({
      message: 'Using default value',
      path: 'db.pool',
      status: 'default',
      value: 5,
    });
  });

  test('a present object still requires its fields', () => {
    const report = checkConfig(nested, { db: {}, name: 'x', tls: {} });
    const missing = report.fields.filter((field) => field.status === 'missing');

    expect(report.valid).toBe(false);
    expect(missing.map((field) => field.path).toSorted()).toEqual([
      'db.pool',
      'proxy.url',
      'tls.cert',
    ]);
  });

  test('an env value inside an absent object makes the object present', () => {
    const schemaWithEnv = z.object({
      tls: z
        .object({ cert: z.string(), port: env(z.number(), 'TLS_PORT') })
        .optional(),
    });

    expect(checkConfig(schemaWithEnv, {}, { env: {} }).valid).toBe(true);
    expect(
      checkConfig(schemaWithEnv, {}, { env: { TLS_PORT: '443' } }).valid
    ).toBe(false);
  });
});

describe('checkConfig with empty environment values', () => {
  test('number and boolean fields treat them as unset', () => {
    const report = checkConfig(
      z.object({
        debug: env(z.boolean(), 'DEBUG').default(false),
        host: env(z.string(), 'HOST').default('localhost'),
        port: env(z.number(), 'PORT').default(3000),
      }),
      {},
      { env: { DEBUG: '', HOST: '', PORT: '' } }
    );

    expect(report.fields).toEqual([
      expect.objectContaining({ path: 'debug', status: 'default' }),
      expect.objectContaining({ path: 'host', status: 'valid', value: '' }),
      expect.objectContaining({ path: 'port', status: 'default', value: 3000 }),
    ]);
  });
});

describe('checkConfig with a value in place of an object', () => {
  test('reports the object as invalid without showing the value', () => {
    const withObject = z.object({
      db: z.object({ host: z.string().optional() }).optional(),
    });
    for (const db of ['postgres://user:pw@host', ['x'], 5]) {
      const report = checkConfig(withObject, { db });
      expect(report.valid).toBe(false);
      expect(report.fields).toEqual([
        { message: expect.any(String), path: 'db', status: 'invalid' },
      ]);
      expect(JSON.stringify(report)).not.toContain('pw@host');
    }
  });
});

describe('checkConfig with a wrapper outside the default', () => {
  test('accepts an absent field', () => {
    const wrapped = z.object({
      caught: z.string().catch('a'),
      prefault: z.string().prefault('b'),
      readonly: z.array(z.string()).default(['c']).readonly(),
      transformed: z
        .string()
        .default('d')
        .transform((value) => value.length),
    });
    const report = checkConfig(wrapped, {});

    expect(report.valid).toBe(true);
    expect(report.fields).toEqual([
      expect.objectContaining({ path: 'caught', status: 'valid' }),
      expect.objectContaining({ path: 'prefault', status: 'default' }),
      expect.objectContaining({ path: 'readonly', status: 'default' }),
      expect.objectContaining({ path: 'transformed', status: 'default' }),
    ]);
  });

  test('still requires a field that rejects being absent', () => {
    const report = checkConfig(
      z.object({ name: z.string().optional().nonoptional() }),
      {}
    );
    expect(report.fields).toEqual([
      expect.objectContaining({ path: 'name', status: 'missing' }),
    ]);
  });
});

describe('checkConfig with a null object', () => {
  test('is invalid unless the object is nullable', () => {
    const db = z.object({ host: z.string().optional() });
    for (const field of [db, db.optional(), db.default({})]) {
      const report = checkConfig(z.object({ db: field }), { db: null });
      expect(report.fields).toEqual([
        { message: expect.any(String), path: 'db', status: 'invalid' },
      ]);
    }
    expect(
      checkConfig(z.object({ db: db.nullable() }), { db: null }).valid
    ).toBe(true);
  });
});

describe('checkConfig with rules on an object', () => {
  const server = z
    .object({ from: z.number(), to: z.number(), token: secret(z.string()) })
    .strict()
    .refine((value) => value.from < value.to, 'from must be below to')
    .readonly();
  const withServer = z.object({ server });

  test('reports a broken rule at the object, without its values', () => {
    const report = checkConfig(withServer, {
      server: { from: 5, to: 2, token: 'hunter2' },
    });
    expect(report.valid).toBe(false);
    expect(report.fields.filter(({ status }) => status !== 'valid')).toEqual([
      { message: 'from must be below to', path: 'server', status: 'invalid' },
    ]);
  });

  test('reports an unknown key of a strict object', () => {
    const report = checkConfig(withServer, {
      server: { extra: 1, from: 1, to: 2, token: 'hunter2' },
    });
    expect(report.valid).toBe(false);
    expect(report.fields).toContainEqual({
      message: expect.stringContaining('extra'),
      path: 'server',
      status: 'invalid',
    });
  });

  test('reports a field once when it and its object fail together', () => {
    const report = checkConfig(withServer, {
      server: { from: 'x', to: 2, token: 'hunter2' },
    });
    expect(report.fields.map(({ path }) => path).toSorted()).toEqual([
      'server.from',
      'server.to',
      'server.token',
    ]);
  });

  test('marks the field a rule across fields points at', () => {
    const report = checkConfig(
      z
        .object({ from: z.number(), to: z.number() })
        .refine((value) => value.from < value.to, {
          message: 'too low',
          path: ['to'],
        }),
      { from: 5, to: 2 }
    );
    expect(report.fields).toContainEqual({
      message: 'too low',
      path: 'to',
      status: 'invalid',
      value: 2,
    });
  });

  test('reports the fields of a missing object, not the object as well', () => {
    const report = checkConfig(withServer, {});
    expect(report.fields.map(({ path }) => path).toSorted()).toEqual([
      'server.from',
      'server.to',
      'server.token',
    ]);
  });
});
