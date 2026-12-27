import { describe, expect, test } from 'bun:test';
import {
  InternalError,
  NetworkError,
  PermitError,
  RateLimitError,
  Result,
  executeTrail,
  topo,
  trail,
} from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';
import { testAll } from '@ontrails/testing';
import { z } from 'zod';

import { buildEnvResourceOverrides } from '../../env.js';
import {
  cloudflareRateLimit,
  createMemoryRateLimiter,
  rateLimitLayer,
} from '../index.js';
import type { CloudflareRateLimiter, RateLimitLayerOptions } from '../index.js';

const searches = cloudflareRateLimit('searches', {
  binding: 'SEARCH_LIMIT',
  limit: 20,
  period: 60,
});

const createSearch = (id: string, options?: RateLimitLayerOptions) =>
  trail(id, {
    examples: [
      { expected: { term: 'stove' }, input: { term: 'stove' }, name: 'Search' },
    ],
    implementation: ({ term }) => Result.ok({ term }),
    input: z.object({ term: z.string() }),
    intent: 'read',
    layers: [rateLimitLayer(searches, options)],
    output: z.object({ term: z.string() }),
    permit: { scopes: ['gear:read'] },
    resources: [searches],
  });

const search = createSearch('gear.search');
const app = topo('rate-limit', { search, searches });

const permitFor = (
  id: string,
  extra: Partial<BasePermit> = {}
): BasePermit => ({ actors: [], id, scopes: ['gear:read'], ...extra });

const call = async (
  target: ReturnType<typeof createSearch>,
  limiter: CloudflareRateLimiter,
  permit?: BasePermit,
  term = 'stove'
) => {
  const result = await executeTrail(
    target,
    { term },
    { ctx: { permit }, resources: { searches: limiter } }
  );
  return result.isErr() ? result.error : 'ok';
};

testAll(app);

describe('rateLimitLayer', () => {
  test('refuses a caller over the limit, and only that caller', async () => {
    const limiter = createMemoryRateLimiter(1);

    expect(await call(search, limiter, permitFor('ada'))).toBe('ok');
    const refused = await call(search, limiter, permitFor('ada'));
    expect(refused).toBeInstanceOf(RateLimitError);
    expect(String(refused)).toContain('Too many calls to "gear.search"');

    expect(await call(search, limiter, permitFor('lin'))).toBe('ok');
    for (const extra of [{ tenantId: 'acme' }, { issuer: 'acme' }]) {
      expect(await call(search, limiter, permitFor('ada', extra))).toBe('ok');
    }
  });

  test('counts each trail separately', async () => {
    const limiter = createMemoryRateLimiter(1);

    expect(await call(search, limiter, permitFor('ada'))).toBe('ok');
    expect(
      await call(createSearch('gear.browse'), limiter, permitFor('ada'))
    ).toBe('ok');
  });

  test('takes a key of your own', async () => {
    const limiter = createMemoryRateLimiter(1);
    const byTerm = createSearch('gear.search', {
      key: ({ input }) => JSON.stringify(input),
    });

    expect(await call(byTerm, limiter, permitFor('ada'))).toBe('ok');
    expect(await call(byTerm, limiter, permitFor('lin'))).toBeInstanceOf(
      RateLimitError
    );
    expect(await call(byTerm, limiter, permitFor('lin'), 'tent')).toBe('ok');
  });

  test('does not count a caller without the scope', async () => {
    const limiter = createMemoryRateLimiter(0);

    expect(
      await call(search, limiter, permitFor('ada', { scopes: [] }))
    ).toBeInstanceOf(PermitError);
  });

  test('reports a failed check as an error worth retrying', async () => {
    const refused = await call(
      search,
      { limit: () => Promise.reject(new Error('binding unavailable')) },
      permitFor('ada')
    );

    expect(refused).toBeInstanceOf(NetworkError);
    expect(refused).toMatchObject({ retryable: true });
  });

  test('counts a dry run', async () => {
    const limiter = createMemoryRateLimiter(1);
    const ctx = { dryRun: true, permit: permitFor('ada') };
    const preview = await executeTrail(
      search,
      { term: 'stove' },
      { ctx, resources: { searches: limiter } }
    );

    expect(preview.isOk()).toBe(true);
    expect(await call(search, limiter, permitFor('ada'))).toBeInstanceOf(
      RateLimitError
    );
  });

  test('limits a fork that declares the limiter', async () => {
    const withFork = (resources: readonly (typeof searches)[]) =>
      trail('gear.search', {
        implementation: ({ term }) => Result.ok({ term }),
        input: z.object({ term: z.string() }),
        intent: 'read',
        layers: [rateLimitLayer(searches)],
        output: z.object({ term: z.string() }),
        resources: [searches],
        version: 2,
        versions: {
          1: {
            implementation: ({ q }: { q: string }) => Result.ok({ q }),
            input: z.object({ q: z.string() }),
            output: z.object({ q: z.string() }),
            resources,
          },
        },
      });
    const callFork = async (resources: readonly (typeof searches)[]) => {
      const result = await executeTrail(
        withFork(resources),
        { q: 'stove' },
        { resources: { searches: createMemoryRateLimiter(0) }, version: 1 }
      );
      return result.isErr() ? result.error : 'ok';
    };

    expect(await callFork([searches])).toBeInstanceOf(RateLimitError);
    expect(String(await callFork([]))).toContain('each fork in its versions');
  });

  test('fails when the trail does not declare the limiter', async () => {
    const undeclared = trail('gear.count', {
      implementation: () => Result.ok({ count: 0 }),
      input: z.object({}),
      intent: 'read',
      layers: [rateLimitLayer(searches)],
      output: z.object({ count: z.number() }),
    });

    const result = await executeTrail(undeclared, {});

    expect(result.isErr() && result.error).toBeInstanceOf(InternalError);
    expect(result.isErr() && result.error.message).toContain(
      'Add "searches" to the resources of the trail'
    );
  });
});

test('passes a native binding through unchanged', () => {
  const native = createMemoryRateLimiter();

  expect(
    buildEnvResourceOverrides(app, { SEARCH_LIMIT: native }).unwrap()
  ).toEqual({ searches: native });
});

test('refuses a binding that cannot limit', () => {
  const resolved = buildEnvResourceOverrides(app, { SEARCH_LIMIT: {} });

  expect(resolved.isErr() && resolved.error.message).toContain(
    'is not a rate limiter'
  );
});
