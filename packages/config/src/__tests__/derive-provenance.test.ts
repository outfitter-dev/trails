import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { env, secret } from '../extensions.js';
import { deriveConfigProvenance } from '../derive-provenance.js';
import { deriveConfig } from '../resolve.js';

const schema = z.object({
  debug: z.boolean().default(false),
  host: z.string().default('localhost'),
  port: z.number().default(3000),
});

describe('deriveConfigProvenance', () => {
  describe('default source', () => {
    test('reports "default" when no other source provides value', () => {
      const entries = deriveConfigProvenance({
        resolved: { debug: false, host: 'localhost', port: 3000 },
        schema,
      });

      const host = entries.find((e) => e.path === 'host');
      expect(host?.source).toBe('default');
      expect(host?.value).toBe('localhost');
    });
  });

  describe('base overrides default', () => {
    test('reports "base" when base provides value', () => {
      const entries = deriveConfigProvenance({
        base: { host: 'base.example.com' },
        resolved: { debug: false, host: 'base.example.com', port: 3000 },
        schema,
      });

      const host = entries.find((e) => e.path === 'host');
      expect(host?.source).toBe('base');
      expect(host?.value).toBe('base.example.com');
    });
  });

  describe('profile overrides base', () => {
    test('reports "profile" when profile provides winning value', () => {
      const entries = deriveConfigProvenance({
        base: { host: 'base.example.com' },
        profile: { host: 'profile.example.com' },
        resolved: { debug: false, host: 'profile.example.com', port: 3000 },
        schema,
      });

      const host = entries.find((e) => e.path === 'host');
      expect(host?.source).toBe('profile');
      expect(host?.value).toBe('profile.example.com');
    });
  });

  describe('local overrides profile', () => {
    test('reports "local" when local provides winning value', () => {
      const entries = deriveConfigProvenance({
        base: { host: 'base.example.com' },
        local: { host: 'local.example.com' },
        profile: { host: 'profile.example.com' },
        resolved: { debug: false, host: 'local.example.com', port: 3000 },
        schema,
      });

      const host = entries.find((e) => e.path === 'host');
      expect(host?.source).toBe('local');
    });
  });

  describe('env overrides everything', () => {
    test('reports "env" when env provides winning value', () => {
      const envSchema = z.object({
        host: env(z.string(), 'APP_HOST').default('localhost'),
        port: z.number().default(3000),
      });

      const entries = deriveConfigProvenance({
        base: { host: 'base.example.com' },
        env: { APP_HOST: 'env.example.com' },
        resolved: { host: 'env.example.com', port: 3000 },
        schema: envSchema,
      });

      const host = entries.find((e) => e.path === 'host');
      expect(host?.source).toBe('env');
      expect(host?.value).toBe('env.example.com');
    });

    test('walks optional nested object schemas for env-backed entries', () => {
      const envSchema = z.object({
        db: z
          .object({
            host: env(z.string(), 'DB_HOST').default('localhost'),
          })
          .optional(),
      });

      const entries = deriveConfigProvenance({
        env: { DB_HOST: 'env.example.com' },
        resolved: { db: { host: 'env.example.com' } },
        schema: envSchema,
      });

      const host = entries.find((entry) => entry.path === 'db.host');
      expect(host?.source).toBe('env');
      expect(host?.value).toBe('env.example.com');
    });

    test('does not report env as source for skipped container bindings', () => {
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

      const entries = deriveConfigProvenance({
        base: { db: { host: 'base.example.com' } },
        env: { DB_CONFIG: '{"host":"env.example.com"}' },
        resolved: { db: { host: 'base.example.com' } },
        schema: envSchema,
      });

      const db = entries.find((entry) => entry.path === 'db');
      expect(db?.source).toBe('base');
      expect(db?.value).toEqual({ host: 'base.example.com' });
    });
  });

  describe('secret redaction', () => {
    test('redacts secret fields', () => {
      const secretSchema = z.object({
        apiKey: secret(env(z.string(), 'API_KEY')),
        host: z.string().default('localhost'),
      });

      const entries = deriveConfigProvenance({
        env: { API_KEY: 'super-secret-key' },
        resolved: { apiKey: 'super-secret-key', host: 'localhost' },
        schema: secretSchema,
      });

      const apiKey = entries.find((e) => e.path === 'apiKey');
      expect(apiKey?.redacted).toBe(true);
      expect(apiKey?.value).toBe('[REDACTED]');
    });

    test('does not redact non-secret fields', () => {
      const entries = deriveConfigProvenance({
        resolved: { debug: false, host: 'localhost', port: 3000 },
        schema,
      });

      const host = entries.find((e) => e.path === 'host');
      expect(host?.redacted).toBe(false);
    });
  });
});

describe('empty environment values', () => {
  test('are not reported as the source of a number field', () => {
    const entries = deriveConfigProvenance({
      base: { port: 8080 },
      env: { HOST: '', PORT: '' },
      resolved: { host: '', port: 8080 },
      schema: z.object({
        host: env(z.string(), 'HOST'),
        port: env(z.number(), 'PORT'),
      }),
    });

    expect(entries).toEqual([
      expect.objectContaining({ path: 'host', source: 'env' }),
      expect.objectContaining({ path: 'port', source: 'base' }),
    ]);
  });
});

describe('sources of what deriveConfig() resolves', () => {
  const layered = z.object({
    db: z
      .object({
        host: z.string().default('localhost'),
        port: env(z.number(), 'DB_PORT').default(5432),
      })
      .nullable(),
    host: env(z.string(), 'HOST').default('localhost'),
    level: z.string().trim().catch('info'),
    limit: z.union([z.string(), z.number().catch(0)]).default(1),
    mode: z
      .string()
      .catch('auto')
      .transform((value) => value.toUpperCase()),
    name: z.string().trim().toLowerCase().default('app'),
    port: env(z.number(), 'PORT').default(3000),
    tags: z.record(z.string(), z.number()).default({}),
  });
  const sourcesOf = (layers: {
    readonly base?: Record<string, unknown>;
    readonly env?: Record<string, string>;
    readonly flags?: Record<string, unknown>;
    readonly local?: Record<string, unknown>;
    readonly profile?: Record<string, unknown>;
  }) => {
    const { local, profile, ...rest } = layers;
    const resolved = deriveConfig({
      ...rest,
      localOverrides: local,
      profile: 'selected',
      profiles: { selected: profile ?? {} },
      schema: layered,
    }).unwrap();
    return Object.fromEntries(
      deriveConfigProvenance({ ...layers, resolved, schema: layered }).map(
        ({ path, source }) => [path, source]
      )
    );
  };

  test('a flag wins over the environment, and the environment over files', () => {
    expect(
      sourcesOf({
        base: { db: {}, host: 'a', level: 'warn', port: 1 },
        env: { HOST: 'b', PORT: '2' },
        flags: { host: 'c' },
        local: { host: 'd', port: 3 },
      })
    ).toEqual({
      'db.host': 'default',
      'db.port': 'default',
      host: 'flags',
      level: 'base',
      limit: 'default',
      mode: 'default',
      name: 'default',
      port: 'env',
      tags: 'default',
    });
  });

  test('a value that the schema changes or merges keeps its source', () => {
    expect(
      sourcesOf({
        base: { db: {}, name: ' Ada ', tags: { a: 1 } },
        local: { tags: { b: 2 } },
      })
    ).toMatchObject({ name: 'base', tags: 'local' });
  });

  test('the highest layer is named when layers agree', () => {
    expect(
      sourcesOf({ base: { db: {}, name: 'x' }, profile: { name: 'x' } })
    ).toMatchObject({ name: 'profile' });
  });

  test('a layer that replaces the object around a field decides it', () => {
    expect(
      sourcesOf({ base: { db: { host: 'a' } }, local: { db: null } })
    ).toMatchObject({ 'db.host': 'local' });
  });

  test('a layer that rebuilds a replaced object leaves its fields to their defaults', () => {
    const base = { db: { host: 'a' } };

    expect(
      sourcesOf({ base, local: { db: {} }, profile: { db: null } })
    ).toMatchObject({ 'db.host': 'default' });
    expect(
      sourcesOf({ base, env: { DB_PORT: '1' }, local: { db: null } })
    ).toMatchObject({ 'db.host': 'default', 'db.port': 'env' });
  });

  test('a value that the schema refused and caught is a default', () => {
    const base = { db: {} };

    expect(
      sourcesOf({ base: { ...base, level: 5, limit: true, mode: 5 } })
    ).toMatchObject({
      level: 'default',
      limit: 'default',
      mode: 'default',
    });
    expect(sourcesOf({ base, flags: { level: 5 } })).toMatchObject({
      level: 'default',
    });
  });

  test('a value that the schema could have caught, but kept, has its source', () => {
    expect(
      sourcesOf({ base: { db: {}, level: ' warn ', limit: 5, mode: 'dark' } })
    ).toMatchObject({ level: 'base', limit: 'base', mode: 'base' });
  });
});
