import { describe, expect, test } from 'bun:test';

import { executeTrail } from '@ontrails/core';
import { z } from 'zod';

import {
  checkConfig,
  collectConfigMeta,
  deriveConfigEnvExample,
  deriveConfigExample,
  deriveConfigFields,
  deriveConfigJsonSchema,
  deriveConfigProvenance,
  env,
  secret,
} from '../index.js';
import { collectSensitivePaths } from '../sensitive-fields.js';
import { configCheck } from '../trails/config-check.js';

const plain = z.object({
  get child() {
    return plain.optional();
  },
  name: env(z.string(), 'NODE_NAME'),
  token: secret(z.string().optional()),
});
const frozen = z
  .object({
    get child() {
      return frozen.optional();
    },
    name: env(z.string(), 'NODE_NAME'),
    token: secret(z.string().optional()),
  })
  .readonly();

describe.each([
  ['an object', plain],
  ['a readonly object', frozen],
])('%s that contains itself', (_label, node) => {
  const schema = z.object({ node });
  const values = { node: { child: { name: 'inner' }, name: 'outer' } };

  test('is described once, with the inner object as one field', () => {
    expect(deriveConfigFields(schema).map(({ path }) => path)).toEqual([
      'node.child',
      'node.name',
      'node.token',
    ]);
    expect([...collectConfigMeta(schema).keys()]).toEqual([
      'node.name',
      'node.token',
    ]);
  });

  test('withholds the inner object, which holds a secret', () => {
    expect([...collectSensitivePaths(schema)]).toEqual([
      'node.child',
      'node.token',
    ]);
  });

  test('has provenance, a check report and generated files', () => {
    expect(
      deriveConfigProvenance({
        base: values,
        resolved: values,
        schema,
      }).map(({ path }) => path)
    ).toContain('node.child');
    expect(checkConfig(schema, values).valid).toBe(true);
    expect(
      checkConfig(schema, { node: { child: {}, name: 'outer' } }).fields
    ).toContainEqual(
      expect.objectContaining({ path: 'node.child.name', status: 'missing' })
    );
    expect(deriveConfigEnvExample(schema)).toContain('NODE_NAME');
    expect(deriveConfigExample(schema, 'toml')).toContain('# child =');
    expect(deriveConfigJsonSchema(schema)).toMatchObject({
      properties: { node: { properties: { child: { type: 'object' } } } },
    });
  });
});

test('config.check withholds a secret at any depth of the object', async () => {
  const schema = z.object({ node: frozen });
  const token = 'hunter2';
  const resolved = {
    node: {
      child: { child: { name: 'c', token }, name: 'b', token },
      name: 'a',
    },
  };
  const result = await executeTrail(
    configCheck,
    {},
    {
      ctx: { extensions: { config: { resolved, schema } } },
    }
  );
  const { fields } = result.unwrap() as {
    fields: { path: string; redacted?: boolean }[];
  };
  expect(JSON.stringify(fields)).not.toContain(token);
  expect(fields).toContainEqual(
    expect.objectContaining({ path: 'node.child.child.token', redacted: true })
  );
});

test('an object that requires itself is reported as invalid', () => {
  const endless = z.object({
    get child() {
      return endless;
    },
  });
  expect(checkConfig(endless, {}).valid).toBe(false);
});
