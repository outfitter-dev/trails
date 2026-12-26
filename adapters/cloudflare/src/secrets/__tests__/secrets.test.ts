import { expect, test } from 'bun:test';
import { InternalError, Result, topo, trail } from '@ontrails/core';
import { testAll } from '@ontrails/testing';
import { z } from 'zod';

import { buildEnvResourceOverrides } from '../../env.js';
import {
  cloudflareSecretsStoreSecret,
  createMemorySecretsStoreSecret,
} from '../index.js';

const signing = cloudflareSecretsStoreSecret('signing', {
  binding: 'SIGNING_KEY',
});
const measureKey = trail('key.measure', {
  examples: [
    { expected: { length: 11 }, input: {}, name: 'Reads the mock secret' },
  ],
  implementation: async (_input, ctx) => {
    const key = await signing.from(ctx).get();
    return Result.ok({ length: key.length });
  },
  input: z.object({}),
  intent: 'read',
  output: z.object({ length: z.number() }),
  resources: [signing],
});
const app = topo('secrets-store', { measureKey, signing });

testAll(app);

test('the memory secret answers with the value it was given', async () => {
  expect(await createMemorySecretsStoreSecret('test-key').get()).toBe(
    'test-key'
  );
});

test('passes a native binding through unchanged', () => {
  const native = { get: () => Promise.resolve('live') };

  expect(
    buildEnvResourceOverrides(app, { SIGNING_KEY: native }).unwrap()
  ).toEqual({ signing: native });
});

test('says when the binding is an ordinary Worker secret, without its value', () => {
  const resolved = buildEnvResourceOverrides(app, { SIGNING_KEY: 'hunter2' });

  expect(resolved.isErr() && resolved.error).toBeInstanceOf(InternalError);
  const message = resolved.isErr() ? resolved.error.message : '';
  expect(message).toContain('is an ordinary Worker secret or variable');
  expect(message).not.toContain('hunter2');
});

test('refuses a binding that cannot be read', () => {
  const resolved = buildEnvResourceOverrides(app, { SIGNING_KEY: {} });

  expect(resolved.isErr() && resolved.error.message).toContain(
    'is not a Secrets Store secret'
  );
});
