import { describe, expect, test } from 'bun:test';

import { Result, resource, signal, topo, trail } from '@ontrails/core';
import type { Layer } from '@ontrails/core';
import { z } from 'zod';

import { deriveTopoGraph } from '../derive.js';
import {
  deriveTopoGraphBreakingChanges,
  deriveTopoGraphDiff,
} from '../diff.js';
import { deriveTopoGraphHash } from '../hash.js';
import type { DiffResult, TopoGraph } from '../types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type TrailOptions = Parameters<typeof trail>[1];

const ok = z.object({ ok: z.boolean() });

const graphOf = (
  overrides: Record<string, unknown>,
  extras: Record<string, unknown> = {},
  layers?: readonly Layer[]
): TopoGraph =>
  deriveTopoGraph(
    topo(
      'app',
      {
        ...extras,
        subject: trail('w.x', {
          implementation: () => Result.ok({ ok: true }),
          input: z.object({}),
          intent: 'write',
          output: ok,
          permit: 'public',
          ...overrides,
        } as unknown as TrailOptions),
      },
      topo.options(layers === undefined ? {} : { layers })
    )
  );

const diffOf = (prev: TopoGraph, curr: TopoGraph): DiffResult => {
  // Every case here changes the saved graph, so an empty diff is a miss.
  expect(deriveTopoGraphHash(prev)).not.toBe(deriveTopoGraphHash(curr));
  return deriveTopoGraphDiff(prev, curr);
};

const detailsOf = (diff: DiffResult): readonly string[] =>
  diff.entries.flatMap((entry) => entry.details);

const breakingDetails = (diff: DiffResult): readonly string[] =>
  diff.breaking.flatMap((entry) => entry.details);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('deriveTopoGraphDiff contract changes', () => {
  describe('schemas below the first level', () => {
    const breakingCases: readonly (readonly [
      string,
      Record<string, unknown>,
      Record<string, unknown>,
      string,
    ])[] = [
      [
        'required field added inside a nested input object',
        { input: z.object({ filter: z.object({}) }) },
        { input: z.object({ filter: z.object({ tenant: z.string() }) }) },
        'Required input field "filter.tenant" added',
      ],
      [
        'field removed from a nested output object',
        {
          output: z.object({
            user: z.object({ id: z.string(), n: z.number() }),
          }),
        },
        { output: z.object({ user: z.object({ id: z.string() }) }) },
        'Output field "user.n" removed',
      ],
      [
        'output array item type changed',
        { output: z.object({ ids: z.array(z.string()) }) },
        { output: z.object({ ids: z.array(z.number()) }) },
        'Output field "ids[]" type changed: string -> number',
      ],
      [
        'field removed from an output array item',
        {
          output: z.object({
            items: z.array(z.object({ id: z.string(), total: z.number() })),
          }),
        },
        { output: z.object({ items: z.array(z.object({ id: z.string() })) }) },
        'Output field "items[].total" removed',
      ],
      [
        'input enum value removed',
        { input: z.object({ status: z.enum(['open', 'closed']) }) },
        { input: z.object({ status: z.enum(['open']) }) },
        'Input field "status" enum values removed: "closed"',
      ],
      [
        'output enum value added',
        { output: z.object({ status: z.enum(['open']) }) },
        { output: z.object({ status: z.enum(['open', 'closed']) }) },
        'Output field "status" enum values added: "closed"',
      ],
      [
        'output field made optional',
        { output: z.object({ id: z.string() }) },
        { output: z.object({ id: z.string().optional() }) },
        'Output field "id" changed from required to optional',
      ],
      [
        'root output type changed',
        { output: z.string() },
        { output: z.number() },
        'Output schema type changed: string -> number',
      ],
      [
        'root output array item type changed',
        { output: z.array(z.string()) },
        { output: z.array(z.number()) },
        'Output field "[]" type changed: string -> number',
      ],
      [
        'input union member removed',
        { input: z.object({ id: z.union([z.string(), z.number()]) }) },
        { input: z.object({ id: z.string() }) },
        'Input field "id" union member removed: number',
      ],
      [
        'output made nullable',
        { output: z.object({ note: z.string() }) },
        { output: z.object({ note: z.string().nullable() }) },
        'Output field "note" union member added: null',
      ],
    ];

    for (const [name, before, after, detail] of breakingCases) {
      test(`${name} is breaking`, () => {
        const diff = diffOf(graphOf(before), graphOf(after));
        expect(breakingDetails(diff)).toContain(detail);
      });
    }

    const compatibleCases: readonly (readonly [
      string,
      Record<string, unknown>,
      Record<string, unknown>,
    ])[] = [
      [
        'input enum value added',
        { input: z.object({ status: z.enum(['open']) }) },
        { input: z.object({ status: z.enum(['open', 'closed']) }) },
      ],
      [
        'output enum value removed',
        { output: z.object({ status: z.enum(['open', 'closed']) }) },
        { output: z.object({ status: z.enum(['open']) }) },
      ],
      [
        'input made nullable',
        { input: z.object({ note: z.string() }) },
        { input: z.object({ note: z.string().nullable() }) },
      ],
      [
        'required input made optional',
        { input: z.object({ note: z.string() }) },
        { input: z.object({ note: z.string().optional() }) },
      ],
      [
        'optional output made required',
        { output: z.object({ note: z.string().optional() }) },
        { output: z.object({ note: z.string() }) },
      ],
      [
        'nested optional input field added',
        { input: z.object({ filter: z.object({}) }) },
        { input: z.object({ filter: z.object({ q: z.string().optional() }) }) },
      ],
    ];

    for (const [name, before, after] of compatibleCases) {
      test(`${name} is reported without breaking`, () => {
        const diff = diffOf(graphOf(before), graphOf(after));
        expect(diff.breaking).toEqual([]);
        expect(detailsOf(diff).length).toBeGreaterThan(0);
      });
    }

    /**
     * A saved schema is `{}` for every type it cannot describe, such as a date,
     * a record or a tuple. Nothing is known about the values such a field
     * takes, so a change to or from one is never read as a widening.
     */
    const undescribedCases: readonly (readonly [
      string,
      Record<string, unknown>,
      Record<string, unknown>,
      string,
    ])[] = [
      [
        'input string changed to a date',
        { input: z.object({ when: z.string() }) },
        { input: z.object({ when: z.date() }) },
        'Input field "when" type changed: string -> unknown',
      ],
      [
        'input number changed to a bigint',
        { input: z.object({ n: z.number() }) },
        { input: z.object({ n: z.bigint() }) },
        'Input field "n" type changed: number -> unknown',
      ],
      [
        'input string changed to a tuple',
        { input: z.object({ p: z.string() }) },
        { input: z.object({ p: z.tuple([z.number(), z.number()]) }) },
        'Input field "p" type changed: string -> unknown',
      ],
      [
        'optional input string changed to never',
        { input: z.object({ p: z.string().optional() }) },
        { input: z.object({ p: z.never().optional() }) },
        'Input field "p" type changed: string -> unknown',
      ],
      [
        'input literal changed to a date',
        { input: z.object({ k: z.literal('a') }) },
        { input: z.object({ k: z.date() }) },
        'Input field "k" type changed: "a" -> unknown',
      ],
      [
        'input object changed to a record',
        { input: z.object({ meta: z.object({ a: z.string() }) }) },
        { input: z.object({ meta: z.record(z.string(), z.number()) }) },
        'Input field "meta" type changed: object -> unknown',
      ],
      [
        'input array items changed to dates',
        { input: z.object({ days: z.array(z.string()) }) },
        { input: z.object({ days: z.array(z.date()) }) },
        'Input field "days[]" type changed: string -> unknown',
      ],
      [
        'output date changed to a string',
        { output: z.object({ at: z.date() }) },
        { output: z.object({ at: z.string() }) },
        'Output field "at" type changed: unknown -> string',
      ],
      [
        'output record changed to a number',
        { output: z.object({ m: z.record(z.string(), z.string()) }) },
        { output: z.object({ m: z.number() }) },
        'Output field "m" type changed: unknown -> number',
      ],
      [
        'output nullable date changed to a nullable string',
        { output: z.object({ at: z.date().nullable() }) },
        { output: z.object({ at: z.string().nullable() }) },
        'Output field "at" union member added: string',
      ],
      [
        'input union member changed beside a date member',
        { input: z.object({ v: z.union([z.string(), z.date()]) }) },
        { input: z.object({ v: z.union([z.number(), z.date()]) }) },
        'Input field "v" union member removed: string',
      ],
    ];

    for (const [name, before, after, detail] of undescribedCases) {
      test(`${name} is breaking`, () => {
        const diff = diffOf(graphOf(before), graphOf(after));
        expect(breakingDetails(diff)).toContain(detail);
      });
    }

    test('two fields the saved schema cannot describe compare equal', () => {
      const prev = graphOf({ input: z.object({ when: z.date() }) });
      const curr = graphOf({ input: z.object({ when: z.bigint() }) });
      expect(deriveTopoGraphHash(prev)).toBe(deriveTopoGraphHash(curr));
      expect(deriveTopoGraphDiff(prev, curr).entries).toEqual([]);
    });

    test('an optional field added under a built-in object member name is breaking', () => {
      const diff = diffOf(
        graphOf({ input: z.object({}) }),
        graphOf({ input: z.object({ constructor: z.string().optional() }) })
      );
      expect(breakingDetails(diff)).toEqual([
        'Input field "constructor" added under a built-in object member name',
      ]);
    });

    test('a removed field named like an Object.prototype member is breaking', () => {
      const diff = diffOf(
        graphOf({ input: z.object({ toString: z.string().optional() }) }),
        graphOf({ input: z.object({}) })
      );
      expect(breakingDetails(diff)).toEqual(['Input field "toString" removed']);
    });

    test('a changed input default is a warning', () => {
      const diff = diffOf(
        graphOf({ input: z.object({ limit: z.number().default(10) }) }),
        graphOf({ input: z.object({ limit: z.number().default(50) }) })
      );
      expect(diff.breaking).toEqual([]);
      expect(diff.warnings.flatMap((entry) => entry.details)).toEqual([
        'Input field "limit" default changed: 10 -> 50',
      ]);
    });

    describe('signal payloads', () => {
      const shipped = (payload: z.ZodType) =>
        signal('order.shipped', { payload } as never);
      const payloadDiff = (before: z.ZodType, after: z.ZodType): DiffResult =>
        diffOf(
          graphOf({}, { s: shipped(before) }),
          graphOf({}, { s: shipped(after) })
        );

      test('a payload is compared at depth', () => {
        const diff = payloadDiff(
          z.object({ order: z.object({ id: z.string() }) }),
          z.object({ order: z.object({ id: z.number() }) })
        );
        expect(breakingDetails(diff)).toEqual([
          'Payload field "order.id" type changed: string -> number',
        ]);
      });

      // A payload is sent by one side and read by another, so neither
      // direction of change is safe for both.
      test('a payload field that may carry more is breaking', () => {
        const diff = payloadDiff(
          z.object({ note: z.string() }),
          z.object({ note: z.string().nullable() })
        );
        expect(breakingDetails(diff)).toEqual([
          'Payload field "note" union member added: null',
        ]);
      });

      test('a payload field that accepts less is breaking', () => {
        const diff = payloadDiff(
          z.object({ status: z.enum(['open', 'closed']) }),
          z.object({ status: z.enum(['open']) })
        );
        expect(breakingDetails(diff)).toEqual([
          'Payload field "status" enum values removed: "closed"',
        ]);
      });

      test('a required payload field added is breaking', () => {
        const diff = payloadDiff(z.object({}), z.object({ id: z.string() }));
        expect(breakingDetails(diff)).toEqual([
          'Required payload field "id" added',
        ]);
      });

      test('an optional payload field added is informational', () => {
        const diff = payloadDiff(
          z.object({}),
          z.object({ id: z.string().optional() })
        );
        expect(diff.breaking).toEqual([]);
        expect(detailsOf(diff)).toEqual(['Optional payload field "id" added']);
      });
    });
  });

  describe('visibility', () => {
    test('a public trail made internal is breaking', () => {
      const diff = diffOf(graphOf({}), graphOf({ visibility: 'internal' }));
      expect(diff.breaking).toEqual([
        {
          change: 'modified',
          details: ['visibility changed: public -> internal'],
          id: 'w.x',
          kind: 'trail',
          severity: 'breaking',
        },
      ]);
    });

    test('an internal trail made public is informational', () => {
      const diff = diffOf(graphOf({ visibility: 'internal' }), graphOf({}));
      expect(diff.breaking).toEqual([]);
      expect(detailsOf(diff)).toContain(
        'visibility changed: internal -> public'
      );
    });

    test('a graph saved without library facts reports no visibility change', () => {
      const { library: _library, ...legacy } = graphOf({});
      const diff = deriveTopoGraphDiff(
        legacy,
        graphOf({ visibility: 'internal' })
      );
      expect(detailsOf(diff)).toEqual([]);
    });
  });

  describe('layer inputs', () => {
    const tenant = (input?: z.ZodType): Layer =>
      ({
        ...(input === undefined ? {} : { input }),
        name: 'tenant',
        wrap: (_trail: unknown, implementation: unknown) => implementation,
      }) as unknown as Layer;
    const withLayer = (input?: z.ZodType): TopoGraph =>
      graphOf({ layers: [tenant(input)] });

    test('a required layer input added is breaking', () => {
      const diff = diffOf(
        withLayer(z.object({})),
        withLayer(z.object({ tenant: z.string() }))
      );
      expect(breakingDetails(diff)).toEqual([
        'Required layer "tenant" input field "tenant" added',
      ]);
    });

    test('a layer attached with a required input is breaking', () => {
      const diff = diffOf(
        graphOf({}),
        withLayer(z.object({ tenant: z.string() }))
      );
      expect(breakingDetails(diff)).toEqual([
        'Layer "tenant" attached (trail scope)',
        'Required layer "tenant" input field "tenant" added',
      ]);
    });

    test('a removed layer input is breaking', () => {
      const diff = diffOf(
        withLayer(z.object({ tenant: z.string() })),
        withLayer(z.object({}))
      );
      expect(breakingDetails(diff)).toEqual([
        'Layer "tenant" input field "tenant" removed',
      ]);
    });

    test('a changed layer input type is breaking', () => {
      const diff = diffOf(
        withLayer(z.object({ tenant: z.string() })),
        withLayer(z.object({ tenant: z.number() }))
      );
      expect(breakingDetails(diff)).toEqual([
        'Layer "tenant" input field "tenant" type changed: string -> number',
      ]);
    });

    test('an optional layer input added is informational', () => {
      const diff = diffOf(
        withLayer(z.object({})),
        withLayer(z.object({ tenant: z.string().optional() }))
      );
      expect(diff.breaking).toEqual([]);
      expect(detailsOf(diff)).toEqual([
        'Optional layer "tenant" input field "tenant" added',
      ]);
    });

    test('a layer moved to another scope is a warning', () => {
      const layer = tenant(z.object({ tenant: z.string().optional() }));
      const onTrail = graphOf({ layers: [layer] });
      const onTopo = graphOf({}, {}, [layer]);
      for (const diff of [diffOf(onTrail, onTopo), diffOf(onTopo, onTrail)]) {
        expect(diff.breaking).toEqual([]);
        expect(diff.warnings).toHaveLength(1);
      }

      const changed = graphOf({}, {}, [
        tenant(z.object({ tenant: z.string() })),
      ]);
      expect(breakingDetails(diffOf(onTrail, changed))).toContain(
        'Layer "tenant" input field "tenant" changed from optional to required'
      );
    });

    test('a layer without input attached or detached is a warning', () => {
      const attached = diffOf(graphOf({}), withLayer());
      expect(attached.warnings.flatMap((entry) => entry.details)).toEqual([
        'Layer "tenant" attached (trail scope)',
      ]);
      const detached = diffOf(withLayer(), graphOf({}));
      expect(detached.warnings.flatMap((entry) => entry.details)).toEqual([
        'Layer "tenant" detached (trail scope)',
      ]);
    });

    test('a topo layer input reaches every trail it wraps', () => {
      const diff = diffOf(
        graphOf({}, {}, [tenant(z.object({}))]),
        graphOf({}, {}, [tenant(z.object({ tenant: z.string() }))])
      );
      expect(breakingDetails(diff)).toEqual([
        'Required layer "tenant" input field "tenant" added',
      ]);
    });
  });

  describe('the list of breaking changes', () => {
    test('leaves out harmless changes to the same entry', () => {
      const prev = graphOf({
        description: 'Old',
        input: z.object({ gone: z.string().optional() }),
      });
      const curr = graphOf({
        description: 'New',
        input: z.object({ extra: z.string().optional(), must: z.string() }),
      });

      expect(diffOf(prev, curr).breaking[0]?.details).toContain(
        'Optional input field "extra" added'
      );
      expect(deriveTopoGraphBreakingChanges(prev, curr)).toEqual([
        { detail: 'Input field "gone" removed', id: 'w.x', kind: 'trail' },
        {
          detail: 'Required input field "must" added',
          id: 'w.x',
          kind: 'trail',
        },
      ]);
    });

    test('includes removed entries', () => {
      const prev = graphOf(
        {},
        { r: resource('r', { create: () => Result.ok({}) } as never) }
      );
      expect(deriveTopoGraphBreakingChanges(prev, graphOf({}))).toEqual([
        { detail: 'Resource "r" removed', id: 'r', kind: 'resource' },
      ]);
    });
  });

  describe('entries that share an id across kinds', () => {
    const sameIdResource = resource('w.x', {
      create: () => Result.ok({}),
    } as never);

    test('a removed trail is reported while a resource keeps its id', () => {
      const prev = graphOf({}, { r: sameIdResource });
      const { entries, ...rest } = prev;
      const curr = {
        ...rest,
        entries: entries.filter((entry) => entry.kind !== 'trail'),
      };
      const diff = deriveTopoGraphDiff(prev, curr);
      expect(diff.breaking).toEqual([
        {
          change: 'removed',
          details: ['Trail "w.x" removed'],
          id: 'w.x',
          kind: 'trail',
          severity: 'breaking',
        },
      ]);
      expect(deriveTopoGraphDiff(curr, prev).info).toEqual([
        {
          change: 'added',
          details: ['Trail "w.x" added'],
          id: 'w.x',
          kind: 'trail',
          severity: 'info',
        },
      ]);
    });

    test('each kind is compared with its own previous entry', () => {
      const prev = graphOf({}, { r: sameIdResource });
      const curr = graphOf(
        { output: z.object({ ok: z.string() }) },
        { r: sameIdResource }
      );
      expect(deriveTopoGraphDiff(prev, curr).entries).toEqual([
        {
          change: 'modified',
          details: ['Output field "ok" type changed: boolean -> string'],
          id: 'w.x',
          kind: 'trail',
          severity: 'breaking',
        },
      ]);
    });
  });
});
