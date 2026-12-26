import { describe, expect, test } from 'bun:test';
import { LAYER_INPUTS_KEY, Result, run, topo, trail } from '@ontrails/core';
import type { Implementation, Layer } from '@ontrails/core';
import { z } from 'zod';

import { runLibraryResult, surface } from '../surface.js';

const priceShape = {
  dollars: z.number().transform((value) => value * 100),
  tags: z.string().transform((value) => value.split(',')),
};
const priceOutput = z.object({
  dollars: z.number(),
  tags: z.array(z.string()),
});

const price = trail('price.set', {
  implementation: (input: { dollars: number; tags: string[] }) =>
    Result.ok(input),
  input: z.object(priceShape),
  intent: 'read',
  output: priceOutput,
});

const guestV1 = z.object({ first: z.string() });

const greet = trail('guest.greet', {
  implementation: (input: { fullName: string }) =>
    Result.ok({ text: `hi ${input.fullName}` }),
  input: z.object({ fullName: z.string() }),
  intent: 'read',
  output: z.object({ text: z.string() }),
  version: 2,
  versions: {
    1: {
      input: guestV1,
      output: z.object({ greeting: z.string() }),
      transpose: {
        input: ({ input }: { input: unknown }) => ({
          fullName: guestV1.parse(input).first,
        }),
        output: ({ output }) => ({ greeting: output.text }),
      },
    },
  },
});

const app = topo('library-input', { greet, price });
const priceInput = { dollars: 5, tags: 'a,b' };

describe('library input parsing', () => {
  test('input transforms run once, as they do through run()', async () => {
    const expected = { dollars: 500, tags: ['a', 'b'] };
    const direct = await run(app, 'price.set', priceInput);
    expect(direct.unwrap()).toEqual(expected);

    const lib = await surface(app);
    expect(await lib.call['priceSet']?.(priceInput)).toEqual(expected);
    const held = await lib.result['priceSet']?.(priceInput);
    expect(held?.unwrap()).toEqual(expected);
    const helper = await runLibraryResult(app, 'price.set', priceInput);
    expect(helper.unwrap()).toEqual(expected);
  });

  test('layer input transforms run once, including for omitted fields', async () => {
    const seen: unknown[] = [];
    const scale: Layer = {
      input: z.object({
        factor: z
          .number()
          .optional()
          .transform((value) => (value ?? 1) * 10),
      }),
      name: 'scale',
      wrap<I, O>(
        _trail: unknown,
        implementation: Implementation<I, O>
      ): Implementation<I, O> {
        return (input, ctx) => {
          seen.push(ctx.extensions);
          return implementation(input, ctx);
        };
      },
    };
    const lib = await surface(app, { layers: [scale] });

    await lib.call['priceSet']?.({ ...priceInput, factor: 2 });
    await lib.call['priceSet']?.(priceInput);

    expect(JSON.stringify(seen[0])).toContain('"scale":{"factor":20}');
    expect(JSON.stringify(seen[1])).toContain('"scale":{"factor":10}');
  });

  test('a class instance keeps its getters when a layer has input', async () => {
    class Price {
      readonly #dollars = 5;
      readonly tags = 'a,b';
      get dollars() {
        return this.#dollars;
      }
      get unused(): never {
        throw new Error(`not part of the input: ${this.tags}`);
      }
    }
    const label: Layer = {
      input: z.object({ label: z.string().optional() }),
      name: 'label',
      wrap: (_trail, implementation) => implementation,
    };
    const lib = await surface(app, { layers: [label] });
    expect(await lib.call['priceSet']?.(new Price())).toEqual({
      dollars: 500,
      tags: ['a', 'b'],
    });

    const hidden = Object.defineProperty({ tags: 'a,b' }, 'dollars', {
      value: 5,
    });
    expect(await lib.call['priceSet']?.(hidden)).toEqual({
      dollars: 500,
      tags: ['a', 'b'],
    });

    const literal = {
      dollars: 5,
      tags: 'a,b',
      get unused(): never {
        throw new Error('not part of the input');
      },
    };
    expect(await lib.call['priceSet']?.(literal)).toEqual({
      dollars: 500,
      tags: ['a', 'b'],
    });
  });

  test('a selected version takes that version’s input', async () => {
    const lib = await surface(app, { version: 1 });
    expect(await lib.call['guestGreet']?.({ first: 'Ann' })).toEqual({
      greeting: 'hi Ann',
    });
    const helper = await runLibraryResult(
      app,
      'guest.greet',
      { first: 'Ann' },
      { version: 1 }
    );
    expect(helper.unwrap()).toEqual({ greeting: 'hi Ann' });

    const rejected = await runLibraryResult(
      app,
      'guest.greet',
      { fullName: 'Ann' },
      { version: 1 }
    );
    expect(rejected.isErr()).toBe(true);
  });

  test('a selected version still checks and routes layer input', async () => {
    const seen: unknown[] = [];
    const audit: Layer = {
      input: z.object({ reason: z.string() }),
      name: 'audit',
      wrap: (_trail, implementation) => (input, ctx) => {
        seen.push(ctx.extensions?.[LAYER_INPUTS_KEY]);
        return implementation(input, ctx);
      },
    };
    const layered = { layers: [audit] };
    const input = { first: 'Ann', reason: 'visit' };
    const pinned = await surface(app, { ...layered, version: 1 });
    const results = [
      (value: unknown) =>
        runLibraryResult(app, 'guest.greet@1', value, layered),
      (value: unknown) =>
        runLibraryResult(app, 'guest.greet', value, { ...layered, version: 1 }),
      (value: unknown) => pinned.result['guestGreet']?.(value),
    ];
    for (const call of results) {
      const refused = await call({ first: 'Ann' });
      expect(refused?.isErr() && refused.error.message).toContain(
        "Invalid input for layer 'audit'"
      );
      const accepted = await call(input);
      expect(accepted?.unwrap()).toEqual({ greeting: 'hi Ann' });
    }
    expect(seen).toEqual(results.map(() => ({ audit: { reason: 'visit' } })));
  });

  const suffixedVisit = z.object({
    auditReason: z.string(),
    auditReason2: z.string(),
    reason: z.string(),
  });

  test.each([
    ['an object', suffixedVisit],
    ['a union', z.union([z.object({ visitor: z.string() }), suffixedVisit])],
  ])(
    'a renamed layer field leaves every field of a selected version with %s input',
    async (_kind, previous) => {
      const seen: unknown[] = [];
      const audit: Layer = {
        input: z.object({ reason: z.string().optional() }),
        name: 'audit',
        wrap: (_trail, implementation) => (input, ctx) => {
          seen.push(ctx.extensions?.[LAYER_INPUTS_KEY]);
          return implementation(input, ctx);
        },
      };
      const versioned = trail('visit.log', {
        implementation: () => Result.ok({}),
        input: z.object({}),
        output: z.object({}),
        version: 2,
        versions: {
          1: {
            implementation: (input: unknown) =>
              Result.ok(suffixedVisit.parse(input)),
            input: previous,
            output: suffixedVisit,
          },
        },
      });
      const lib = await surface(topo('library-suffixes', { versioned }), {
        layers: [audit],
        version: 1,
      });
      const input = { auditReason: 'b', auditReason2: 'c', reason: 'a' };
      expect(
        await lib.call['visitLog']?.({ ...input, auditReason3: 'layer' })
      ).toEqual(input);
      expect(seen).toEqual([{ audit: { reason: 'layer' } }]);
    }
  );

  test.each([
    ['an object', guestV1],
    ['a union', z.union([guestV1, z.object({ nickname: z.string() })])],
    ['a transform', guestV1.transform((value) => value)],
    ['an intersection', guestV1.and(z.object({ age: z.number().optional() }))],
  ])(
    'a selected version with %s input keeps a field a layer also names',
    async (_kind, previous) => {
      const seen: unknown[] = [];
      const audit: Layer = {
        input: z.object({ first: z.string().optional() }),
        name: 'audit',
        wrap: (_trail, implementation) => (input, ctx) => {
          seen.push(ctx.extensions?.[LAYER_INPUTS_KEY]);
          return implementation(input, ctx);
        },
      };
      const versioned = trail('guest.echo', {
        implementation: () => Result.ok({ first: 'current' }),
        input: z.object({}),
        output: guestV1,
        version: 2,
        versions: {
          1: {
            implementation: (input: unknown) => Result.ok(guestV1.parse(input)),
            input: previous,
            output: guestV1,
          },
        },
      });
      const versionedApp = topo('library-version-input', { versioned });
      const layered = { layers: [audit] };
      const input = { auditFirst: 'layer', first: 'Ann' };
      const pinned = await surface(versionedApp, { ...layered, version: 1 });
      const results = [
        await runLibraryResult(versionedApp, 'guest.echo@1', input, layered),
        await pinned.result['guestEcho']?.(input),
      ];
      for (const result of results) {
        expect(result?.unwrap()).toEqual({ first: 'Ann' });
      }
      expect(seen).toEqual(results.map(() => ({ audit: { first: 'layer' } })));
    }
  );

  test('invalid current input still names the library export', async () => {
    const result = await runLibraryResult(app, 'guest.greet', { nope: 1 });
    expect(result.isErr() && result.error.message).toContain(
      "Invalid input for library export 'guestGreet'"
    );
  });
});
