import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { deprecated, env, secret } from '../extensions.js';
import { deriveConfig } from '../resolve.js';
import {
  deriveConfigEnvExample,
  deriveConfigExample,
  deriveConfigJsonSchema,
} from '../derive/index.js';

/** Shared test schema used across generator tests. */
const testSchema = z.object({
  host: env(z.string().describe('The server hostname'), 'HOST').default(
    'localhost'
  ),
  port: env(z.number().describe('The server port'), 'PORT').default(3000),
  verbose: z.boolean().describe('Enable verbose logging').default(false),
});

/** Schema with deprecated and secret fields. */
const annotatedSchema = z.object({
  apiKey: secret(env(z.string().describe('API authentication key'), 'API_KEY')),
  oldEndpoint: deprecated(
    env(z.string().describe('Legacy API endpoint'), 'OLD_ENDPOINT'),
    'Use newEndpoint instead'
  ),
});

/** Schema with nested objects. */
const nestedSchema = z.object({
  db: z.object({
    host: env(z.string().describe('Database host'), 'DB_HOST').default(
      'localhost'
    ),
    port: env(z.number().describe('Database port'), 'DB_PORT').default(5432),
  }),
  server: z.object({
    name: z.string().describe('Server name').default('app'),
  }),
});

describe('deriveConfigExample()', () => {
  describe('TOML format', () => {
    test('produces valid TOML with comments for descriptions', () => {
      const result = deriveConfigExample(testSchema, 'toml');

      expect(result).toContain('# The server hostname');
      expect(result).toContain('host = "localhost"');
      expect(result).toContain('# The server port');
      expect(result).toContain('port = 3000');
      expect(result).toContain('# Enable verbose logging');
      expect(result).toContain('verbose = false');
    });

    test('annotates deprecated fields in TOML', () => {
      const result = deriveConfigExample(annotatedSchema, 'toml');

      expect(result).toContain('# DEPRECATED: Use newEndpoint instead');
    });

    test('handles nested objects as TOML sections', () => {
      const result = deriveConfigExample(nestedSchema, 'toml');

      expect(result).toContain('[db]');
      expect(result).toContain('[server]');
      expect(result).toContain('host = "localhost"');
      expect(result).toContain('port = 5432');
    });
  });

  describe('JSON format', () => {
    test('produces valid JSON without comments', () => {
      const result = deriveConfigExample(testSchema, 'json');
      const parsed = JSON.parse(result);

      expect(parsed).toEqual({
        host: 'localhost',
        port: 3000,
        verbose: false,
      });
    });

    test('handles nested objects', () => {
      const result = deriveConfigExample(nestedSchema, 'json');
      const parsed = JSON.parse(result);

      expect(parsed).toHaveProperty('db');
      expect(parsed).toHaveProperty('server');
      expect(parsed.db.host).toBe('localhost');
    });
  });

  describe('JSONC format', () => {
    test('produces JSON with // comments for descriptions', () => {
      const result = deriveConfigExample(testSchema, 'jsonc');

      expect(result).toContain('// The server hostname');
      expect(result).toContain('"host"');
      expect(result).toContain('"localhost"');
    });

    test('annotates deprecated fields in JSONC', () => {
      const result = deriveConfigExample(annotatedSchema, 'jsonc');

      expect(result).toContain('// DEPRECATED: Use newEndpoint instead');
    });

    test('handles nested objects', () => {
      const result = deriveConfigExample(nestedSchema, 'jsonc');

      expect(result).toContain('"db"');
      expect(result).toContain('"host"');
      expect(result).toContain('"localhost"');
      expect(result).not.toContain('"db": ""');
    });
  });

  describe('YAML format', () => {
    test('produces valid YAML with comments for descriptions', () => {
      const result = deriveConfigExample(testSchema, 'yaml');

      expect(result).toContain('# The server hostname');
      expect(result).toContain('host: "localhost"');
      expect(result).toContain('# The server port');
      expect(result).toContain('port: 3000');
      expect(result).toContain('# Enable verbose logging');
      expect(result).toContain('verbose: false');
    });

    test('annotates deprecated fields in YAML', () => {
      const result = deriveConfigExample(annotatedSchema, 'yaml');

      expect(result).toContain('# DEPRECATED: Use newEndpoint instead');
    });

    test('handles nested objects', () => {
      const result = deriveConfigExample(nestedSchema, 'yaml');

      expect(result).toContain('db:');
      expect(result).toContain('  host: "localhost"');
      expect(result).toContain('server:');
    });
  });
});

describe('deriveConfigJsonSchema()', () => {
  test('produces valid JSON Schema with $schema, type, and properties', () => {
    const result = deriveConfigJsonSchema(testSchema);

    expect(result.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(result.type).toBe('object');
    expect(result.properties).toBeDefined();
  });

  test('includes title and description from options', () => {
    const result = deriveConfigJsonSchema(testSchema, {
      description: 'Server configuration',
      title: 'ServerConfig',
    });

    expect(result.title).toBe('ServerConfig');
    expect(result.description).toBe('Server configuration');
  });

  test('includes descriptions from .describe()', () => {
    const result = deriveConfigJsonSchema(testSchema);
    const props = result.properties as Record<string, Record<string, unknown>>;

    expect(props['host']?.description).toBe('The server hostname');
    expect(props['port']?.description).toBe('The server port');
  });

  test('includes defaults', () => {
    const result = deriveConfigJsonSchema(testSchema);
    const props = result.properties as Record<string, Record<string, unknown>>;

    expect(props['host']?.default).toBe('localhost');
    expect(props['port']?.default).toBe(3000);
    expect(props['verbose']?.default).toBe(false);
  });

  test('maps string, number, boolean, and enum types correctly', () => {
    const enumSchema = z.object({
      color: z.enum(['red', 'green', 'blue']).describe('The color'),
      count: z.number().describe('A count'),
      enabled: z.boolean().describe('Toggle'),
      name: z.string().describe('A name'),
    });

    const result = deriveConfigJsonSchema(enumSchema);
    const props = result.properties as Record<string, Record<string, unknown>>;

    expect(props['name']?.type).toBe('string');
    expect(props['count']?.type).toBe('number');
    expect(props['enabled']?.type).toBe('boolean');
    expect(props['color']?.enum).toEqual(['red', 'green', 'blue']);
  });

  test('marks deprecated fields', () => {
    const result = deriveConfigJsonSchema(annotatedSchema);
    const props = result.properties as Record<string, Record<string, unknown>>;

    expect(props['oldEndpoint']?.deprecated).toBe(true);
  });

  test('lists required fields (those without defaults or optional)', () => {
    const result = deriveConfigJsonSchema(annotatedSchema);

    expect(result.required).toContain('apiKey');
    expect(result.required).toContain('oldEndpoint');
  });

  test('recurses into nested object fields', () => {
    const result = deriveConfigJsonSchema(nestedSchema);
    const props = result.properties as Record<string, Record<string, unknown>>;

    expect(props['db']?.type).toBe('object');
    const dbProps = props['db']?.properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(dbProps['host']?.type).toBe('string');
    expect(dbProps['host']?.description).toBe('Database host');
    expect(dbProps['port']?.type).toBe('number');

    expect(props['server']?.type).toBe('object');
    const serverProps = props['server']?.properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(serverProps['name']?.type).toBe('string');
  });
});

describe('deriveConfigEnvExample()', () => {
  test('lists env vars with type info', () => {
    const result = deriveConfigEnvExample(testSchema);

    expect(result).toContain('HOST=');
    expect(result).toContain('PORT=');
    expect(result).toContain('string');
    expect(result).toContain('number');
  });

  test('annotates secrets', () => {
    const result = deriveConfigEnvExample(annotatedSchema);

    expect(result).toContain('API_KEY=');
    expect(result).toContain('secret');
  });

  test('shows defaults as comments', () => {
    const result = deriveConfigEnvExample(testSchema);

    expect(result).toContain('default: "localhost"');
    expect(result).toContain('default: 3000');
  });

  test('omits explicit and heuristic secret defaults', () => {
    const schema = z.object({
      credential: secret(env(z.string(), 'EXAMPLE_CREDENTIAL')).default(
        'harmless-explicit-placeholder'
      ),
      token: env(z.string(), 'EXAMPLE_API_TOKEN').default(
        'harmless-heuristic-placeholder'
      ),
    });

    expect(deriveConfigEnvExample(schema)).toBe(
      '# type: string, secret\n# EXAMPLE_CREDENTIAL=\n\n# type: string, secret\n# EXAMPLE_API_TOKEN=\n'
    );
  });

  test('does not evaluate lazy secret defaults', () => {
    let calls = 0;
    const placeholder = () => {
      calls += 1;
      return 'harmless-lazy-placeholder';
    };
    const schema = z.object({
      credential: secret(env(z.string(), 'EXAMPLE_CREDENTIAL')).default(
        placeholder
      ),
      token: env(z.string(), 'EXAMPLE_API_TOKEN').default(placeholder),
    });

    expect(deriveConfigEnvExample(schema)).toBe(
      '# type: string, secret\n# EXAMPLE_CREDENTIAL=\n\n# type: string, secret\n# EXAMPLE_API_TOKEN=\n'
    );
    expect(calls).toBe(0);
  });

  test('preserves lazy nonsecret defaults as comments', () => {
    let calls = 0;
    const schema = z.object({
      host: env(z.string(), 'EXAMPLE_HOST').default(() => {
        calls += 1;
        return 'localhost';
      }),
    });

    expect(deriveConfigEnvExample(schema)).toBe(
      '# type: string, default: "localhost"\n# EXAMPLE_HOST=localhost\n'
    );
    expect(calls).toBe(1);
  });

  test('does not advertise ignored object env bindings', () => {
    const objectEnvSchema = z.object({
      db: env(
        z.object({
          host: env(z.string(), 'DB_HOST'),
          port: z.number().default(5432),
        }),
        'DB_CONFIG'
      ),
    });

    const result = deriveConfigEnvExample(objectEnvSchema);

    expect(result).not.toContain('DB_CONFIG=');
    expect(result).toContain('DB_HOST=');
  });

  test('returns empty string when no env vars are present', () => {
    const noEnvSchema = z.object({
      name: z.string(),
      verbose: z.boolean().default(false),
    });

    const result = deriveConfigEnvExample(noEnvSchema);

    expect(result).toBe('');
  });
});

describe('generated files read back as the schema defaults', () => {
  const schema = z.object({
    ids: z.array(z.number()).default([1, 2]),
    labels: z.record(z.string(), z.unknown()).default({
      'a b': 'x',
      nested: { deep: [true] },
    }),
    note: z
      .string()
      .describe('First line\nsecond = "line"')
      .default('line one\nline "two"\t#3'),
    off: z.string().nullable().default(null),
    path: z.string().default(String.raw`C:\new "x"`),
    server: z.object({
      hosts: z.array(z.string()).default(['a,b', 'c "d"']),
      port: z.number().default(3000),
    }),
    'site.name': z.string().default('app'),
    tags: z.array(z.string()).default(['a', 'b']),
  });

  test.each([
    ['toml', Bun.TOML.parse],
    ['json', JSON.parse],
    ['jsonc', Bun.JSONC.parse],
    ['yaml', Bun.YAML.parse],
  ] as const)('%s', (format, parse) => {
    const parsed = parse(deriveConfigExample(schema, format));

    expect(schema.parse(parsed)).toEqual(schema.parse({ server: {} }));
  });

  test('.env.example leaves defaulted fields commented out', () => {
    const envSchema = z.object({
      debug: env(z.boolean(), 'DEBUG').default(true),
      greeting: env(z.string(), 'GREETING').default('hello there'),
      host: env(z.string(), 'HOST').default('localhost'),
      nickname: env(z.string(), 'NICKNAME').optional(),
      port: env(z.number(), 'PORT').default(3000),
      region: env(z.string().describe('Region\ncode'), 'REGION'),
      token: secret(env(z.string(), 'APP_TOKEN')).default('placeholder'),
    });
    const example = deriveConfigEnvExample(envSchema);
    const active = example
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'));

    expect(example).toContain('\n# PORT=3000\n');
    expect(example).toContain('\n# HOST=localhost\n');
    expect(example).toContain("\n# GREETING='hello there'\n");
    expect(example).toContain('\n# NICKNAME=\n');
    expect(example).toContain('\n# APP_TOKEN=\n');
    expect(active).toEqual(['REGION=']);
    expect(
      deriveConfig({ env: { REGION: '' }, schema: envSchema }).unwrap()
    ).toEqual(envSchema.parse({ region: '' }));
  });
});

describe('defaults that a field does not carry on its outermost schema', () => {
  const wrapped = z.object({
    behindTransform: z
      .string()
      .default('a')
      .transform((value) => value.toUpperCase()),
    nullable: z.string().default('b').nullable(),
    optional: z.string().default('c').optional(),
    prefault: z.string().prefault('d'),
    preprocessed: z.preprocess((value) => value, z.string().default('e')),
    readonly: z.array(z.string()).default(['f']).readonly(),
    server: z
      .object({
        host: z.string(),
        limits: z.object({ max: z.number() }),
        port: z.number().default(1),
      })
      .default({ host: 'localhost', limits: { max: 5 }, port: 3000 }),
    store: z
      .object({ host: z.string(), password: secret(z.string()) })
      .default({ host: 'db', password: 'pw' }),
    unused: z.object({ host: z.string() }).nullable().default(null),
  });

  const readers = {
    json: (text: string): unknown => JSON.parse(text),
    toml: (text: string): unknown => Bun.TOML.parse(text),
    yaml: (text: string): unknown => Bun.YAML.parse(text),
  };

  for (const format of ['json', 'toml', 'yaml'] as const) {
    test(`the ${format} example reads back as the defaults`, () => {
      const text = deriveConfigExample(wrapped, format);
      expect(wrapped.parse(readers[format](text))).toEqual(wrapped.parse({}));
    });
  }

  test('an object with a secret lists fields that have defaults of their own', () => {
    const text = deriveConfigExample(
      z.object({
        db: z
          .object({
            host: z.string().default('localhost'),
            password: secret(z.string()).default('pw'),
          })
          .prefault({}),
      }),
      'toml'
    );
    expect(text).toContain('host = "localhost"');
    expect(text).toContain('# password =');
    expect(text).not.toContain('pw"');
  });

  test('the JSON Schema does not require them', () => {
    expect(deriveConfigJsonSchema(wrapped)).not.toHaveProperty('required');
  });

  test('requires a field when a later pipe stage rejects an unset value', () => {
    const piped = z.object({
      checked: z.string().optional().pipe(z.string().min(1)),
      filled: z.string().default('a').pipe(z.string().min(1)),
      optional: z.string().optional().pipe(z.string().optional()),
      transformed: z
        .string()
        .optional()
        .transform((value) => value ?? 'a')
        .pipe(z.string().min(1)),
    });
    expect(piped.safeParse({}).error?.issues.map(({ path }) => path)).toEqual([
      ['checked'],
    ]);
    expect(deriveConfigJsonSchema(piped)).toMatchObject({
      required: ['checked'],
    });
  });

  test('a computed default of an object that holds a secret is not evaluated', () => {
    let reads = 0;
    const guarded = z.object({
      db: z
        .object({ host: z.string(), pass: secret(z.string()) })
        .default(() => {
          reads += 1;
          return { host: 'h', pass: 'hidden-value' };
        }),
    });
    expect(deriveConfigExample(guarded, 'json')).not.toContain('hidden-value');
    expect(reads).toBe(0);
  });

  test('.env.example comments out whatever may stay unset', () => {
    const text = deriveConfigEnvExample(
      z.object({
        caught: env(z.string(), 'CAUGHT').catch('x'),
        db: z.object({ host: env(z.string(), 'DB_HOST') }).optional(),
        required: env(z.string().optional(), 'REQUIRED').nonoptional(),
        server: z
          .object({ host: env(z.string(), 'SERVER_HOST') })
          .default({ host: 'localhost' }),
      })
    );
    expect(text).toContain('# CAUGHT=');
    expect(text).toContain('# DB_HOST=');
    expect(text).toContain('# SERVER_HOST=');
    expect(text).toMatch(/^REQUIRED=/mu);
  });
});
