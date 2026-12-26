import { describe, expect, test } from 'bun:test';
import { createResourceLookup } from '@ontrails/core';
import type { TrailContext } from '@ontrails/core';
import { z } from 'zod';

import { deriveConfigFields } from '../derive-fields.js';
import { deriveConfigProvenance } from '../derive-provenance.js';
import {
  deriveConfigEnvExample,
  deriveConfigExample,
  deriveConfigJsonSchema,
} from '../derive/index.js';
import { env, secret } from '../extensions.js';
import { collectSensitivePaths } from '../sensitive-fields.js';
import { configCheck } from '../trails/config-check.js';

const HIDDEN = 'hidden-placeholder';

type ConfigSchema = z.ZodObject<Record<string, z.ZodType>>;

const checkFields = async (
  schema: ConfigSchema,
  resolved: Record<string, unknown>
) => {
  const base: TrailContext = {
    abortSignal: AbortSignal.timeout(5000),
    cwd: '/tmp',
    env: {},
    extensions: { config: { resolved, schema } },
    requestId: 'test',
    resource: undefined as unknown as TrailContext['resource'],
    workspaceRoot: '/tmp',
  };
  const ctx: TrailContext = {
    ...base,
    resource: createResourceLookup(() => ctx),
  };
  const result = await configCheck.implementation({ values: {} }, ctx);
  return result.unwrap().fields;
};

const containers: readonly (readonly [string, z.ZodType, unknown])[] = [
  ['plain field', secret(z.string()), HIDDEN],
  ['nested object', z.object({ pass: secret(z.string()) }), { pass: HIDDEN }],
  ['secret parent', secret(z.object({ pass: z.string() })), { pass: HIDDEN }],
  [
    'readonly object',
    z.object({ pass: secret(z.string()) }).readonly(),
    { pass: HIDDEN },
  ],
  [
    'array',
    z.array(z.object({ pass: secret(z.string()) })),
    [{ pass: HIDDEN }],
  ],
  ['array element', z.array(secret(z.string())), [HIDDEN]],
  ['record', z.record(z.string(), secret(z.string())), { main: HIDDEN }],
  ['tuple', z.tuple([z.string(), secret(z.string())]), ['a', HIDDEN]],
  [
    'union',
    z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('none') }),
      z.object({ kind: z.literal('basic'), pass: secret(z.string()) }),
    ]),
    { kind: 'basic', pass: HIDDEN },
  ],
  ['transform', secret(z.string()).transform((value) => value), HIDDEN],
  ['lazy', z.lazy(() => z.array(secret(z.string()))), [HIDDEN]],
  [
    'env binding on a wrapper around the secret',
    env(secret(z.string()).optional(), 'APP_VALUE'),
    HIDDEN,
  ],
];

describe('secret fields in config reports', () => {
  test.each(containers)(
    'config.check redacts a %s',
    async (_, field, value) => {
      const fields = await checkFields(
        z.object({ field, region: z.string() }),
        {
          field: value,
          region: 'us-east-1',
        }
      );

      expect(JSON.stringify(fields)).not.toContain(HIDDEN);
      expect(fields.some((entry) => entry.redacted === true)).toBe(true);
      expect(fields.find((entry) => entry.path === 'region')?.value).toBe(
        'us-east-1'
      );
    }
  );

  test.each(containers)('provenance redacts a %s', (_, field, value) => {
    const entries = deriveConfigProvenance({
      resolved: { field: value, region: 'us-east-1' },
      schema: z.object({ field, region: z.string() }),
    });

    expect(JSON.stringify(entries)).not.toContain(HIDDEN);
    expect(entries.some((entry) => entry.redacted)).toBe(true);
    expect(entries.find((entry) => entry.path === 'region')).toMatchObject({
      redacted: false,
      value: 'us-east-1',
    });
  });

  test('fields of a readonly object are reported one by one', async () => {
    const schema = z.object({
      db: z.object({ host: z.string(), pass: secret(z.string()) }).readonly(),
    });
    const resolved = { db: { host: 'db.internal', pass: HIDDEN } };

    expect(await checkFields(schema, resolved)).toEqual([
      expect.objectContaining({ path: 'db.host', value: 'db.internal' }),
      expect.objectContaining({ path: 'db.pass', value: '[REDACTED]' }),
    ]);
    expect(deriveConfigProvenance({ resolved, schema })).toEqual([
      expect.objectContaining({ path: 'db.host', value: 'db.internal' }),
      expect.objectContaining({ path: 'db.pass', value: '[REDACTED]' }),
    ]);
  });
});

describe('secret defaults in generated files', () => {
  const schema = z.object({
    list: z.array(secret(z.string())).default([HIDDEN]),
    nested: z
      .object({ pass: secret(z.string()).default(HIDDEN) })
      .default({ pass: HIDDEN }),
    parent: secret(z.object({ pass: z.string().default(HIDDEN) })),
    port: z.number().default(3000),
    token: env(z.string(), 'APP_TOKEN').default(HIDDEN),
    value: secret(z.string()).default(HIDDEN),
  });

  test.each(['toml', 'json', 'jsonc', 'yaml'] as const)(
    'the %s example leaves them out',
    (format) => {
      const example = deriveConfigExample(schema, format);

      expect(example).not.toContain(HIDDEN);
      expect(example).toContain('3000');
      // JSON has no comments, so there the key is missing.
      expect(example.includes('value')).toBe(format !== 'json');
    }
  );

  const parsers = [
    ['toml', Bun.TOML.parse],
    ['json', JSON.parse],
    ['jsonc', Bun.JSONC.parse],
    ['yaml', Bun.YAML.parse],
  ] as const;

  test.each(parsers)(
    'the %s example still reads back as the schema defaults',
    (format, parse) => {
      const typed = z.object({
        empty: z.object({ pin: secret(z.number()).default(4) }),
        first: secret(z.string()).default(HIDDEN),
        hosts: z.array(z.object({ pass: secret(z.string()) })).default([]),
        nested: z.object({
          pass: secret(z.string().describe('Pass\nphrase')).default(HIDDEN),
          port: z.number().default(3000),
        }),
        parent: secret(z.object({ limit: z.number().default(2) })),
        port: z.number().default(3000),
        zeta: secret(z.boolean()).default(true),
      });

      const parsed = parse(deriveConfigExample(typed, format));

      expect(typed.parse(parsed)).toEqual(
        typed.parse({ empty: {}, nested: {}, parent: {} })
      );
    }
  );

  test.each(parsers)(
    'the %s example is an empty object when every default is secret',
    (format, parse) => {
      const typed = z.object({ value: secret(z.string()).default(HIDDEN) });

      expect(parse(deriveConfigExample(typed, format))).toEqual({});
    }
  );

  test.each(['toml', 'json', 'jsonc', 'yaml'] as const)(
    'the %s example keeps a placeholder for a required secret',
    (format) => {
      const typed = z.object({ token: secret(z.string()) });

      expect(deriveConfigExample(typed, format)).toMatch(/token.*""/);
    }
  );

  test('the JSON Schema omits them', () => {
    const derived = deriveConfigJsonSchema(schema);

    expect(JSON.stringify(derived)).not.toContain(HIDDEN);
    expect(derived['properties']).toMatchObject({ port: { default: 3000 } });
    expect(derived['required']).toEqual(['parent']);
  });

  test('the env example omits them', () => {
    const example = deriveConfigEnvExample(
      z.object({
        parent: secret(
          z.object({ pass: env(z.string(), 'APP_PASS').default(HIDDEN) })
        ),
        value: env(secret(z.string()).default(HIDDEN), 'APP_VALUE'),
      })
    );

    expect(example).not.toContain(HIDDEN);
    expect(example).toContain('APP_PASS');
    expect(example).toContain('APP_VALUE');
  });

  test('field descriptions omit them', () => {
    const fields = deriveConfigFields(schema);

    expect(JSON.stringify(fields)).not.toContain(HIDDEN);
    expect(fields.find((field) => field.path === 'value')).toMatchObject({
      required: false,
      secret: true,
    });
    expect(fields.find((field) => field.path === 'port')?.default).toBe(3000);
  });

  test('a computed secret default is not evaluated', () => {
    let calls = 0;
    const computed = z.object({
      value: secret(z.string()).default(() => {
        calls += 1;
        return HIDDEN;
      }),
    });

    deriveConfigExample(computed, 'json');
    deriveConfigJsonSchema(computed);

    expect(calls).toBe(0);
  });
});

describe('recursive schemas', () => {
  interface Tree {
    readonly children: readonly Tree[];
    readonly name: string;
  }
  // Each read builds new schemas and new getters.
  const tree = (name: () => z.ZodType<string>): z.ZodType<Tree> =>
    z.object({
      children: z.array(z.lazy(() => tree(name))),
      name: name(),
    });

  test('a factory that builds new schemas each time does not hang', () => {
    const schema = z.object({ menu: z.array(tree(() => z.string())) });
    expect(deriveConfigFields(schema).map(({ path }) => path)).toEqual([
      'menu',
    ]);
    expect([...collectSensitivePaths(schema)]).toEqual([]);
  });

  test('a secret inside one is still found', () => {
    const schema = z.object({ menu: z.array(tree(() => secret(z.string()))) });
    expect([...collectSensitivePaths(schema)]).toEqual(['menu']);
  });
});
