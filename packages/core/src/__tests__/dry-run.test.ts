import { afterEach, describe, expect, test } from 'bun:test';
import { z } from 'zod';

import {
  Result,
  ValidationError,
  clearTraceSink,
  deriveDryRunSupport,
  describeDryRunBlockers,
  executeTrail,
  registerTraceSink,
  resource,
  run,
  signal,
  offersDryRun,
  topo,
  trail,
} from '../index.js';
import type { ComposeFn, TraceRecord } from '../index.js';

interface Notes {
  readonly add: (note: string) => void;
  readonly list: () => readonly string[];
}

/** A resource over `saved`, whose dry-run instance stages notes instead. */
const createNotes = (id = 'notes') => {
  const saved: string[] = [];
  const events: string[] = [];
  const notes = resource<Notes>(id, {
    create: () => {
      events.push('create');
      return Result.ok({
        add: (note) => {
          saved.push(note);
        },
        list: () => [...saved],
      });
    },
    dispose: () => {
      events.push('dispose live');
    },
    dryRun: (live) => {
      events.push('dry run');
      const staged: string[] = [];
      return Result.ok({
        dispose: () => {
          events.push('dispose dry run');
        },
        instance: {
          add: (note) => {
            staged.push(note);
          },
          list: () => [...live.list(), ...staged],
        },
      });
    },
    mock: () => ({ add: () => {}, list: () => [] }),
  });
  return { events, notes, saved };
};

const input = z.object({ note: z.string() });
const output = z.object({ notes: z.array(z.string()) });

describe('deriveDryRunSupport', () => {
  const writable = resource('writable', { create: () => Result.ok(1) });
  const readonlyResource = resource('readable', {
    access: 'readonly',
    create: () => Result.ok(1),
  });
  const base = { implementation: () => Result.ok(), input: z.object({}) };

  test('a read trail supports it whatever it declares', () => {
    const read = trail('read', {
      ...base,
      intent: 'read',
      resources: [writable],
    });
    expect(deriveDryRunSupport(read)).toEqual({
      source: 'derived',
      supported: true,
    });
  });

  test('a write trail needs every resource to be readonly or have a dry run', () => {
    const { notes } = createNotes();
    const supported = trail('supported', {
      ...base,
      resources: [notes, readonlyResource],
    });
    const blocked = trail('blocked', {
      ...base,
      resources: [notes, writable],
    });
    expect(deriveDryRunSupport(supported).supported).toBe(true);
    expect(deriveDryRunSupport(blocked)).toEqual({
      blockers: [{ kind: 'resource', resourceId: 'writable' }],
      supported: false,
    });
  });

  test('a write trail that declares nothing has nothing to derive from', () => {
    expect(deriveDryRunSupport(trail('bare', base))).toEqual({
      blockers: [{ kind: 'no-resources' }],
      supported: false,
    });
  });

  test('an authored value wins in both directions', () => {
    const { notes } = createNotes();
    const claimed = trail('claimed', { ...base, dryRun: true });
    const declined = trail('declined', {
      ...base,
      dryRun: false,
      resources: [notes],
    });
    expect(deriveDryRunSupport(claimed)).toEqual({
      source: 'declared',
      supported: true,
    });
    expect(deriveDryRunSupport(declined)).toEqual({
      blockers: [{ kind: 'declined' }],
      supported: false,
    });
  });

  test('composed trails must support it too, and cycles end', () => {
    const { notes } = createNotes();
    const child = trail('child', { ...base, resources: [writable] });
    const parent = trail('parent', {
      ...base,
      composes: ['child', 'missing'],
      resources: [notes],
    });
    const left = trail('left', {
      ...base,
      composes: ['right'],
      resources: [notes],
    });
    const right = trail('right', {
      ...base,
      composes: ['left'],
      resources: [notes],
    });
    const app = topo('app', { child, left, right });

    const support = deriveDryRunSupport(parent, app);
    expect(support).toEqual({
      blockers: [
        {
          blockers: [{ kind: 'resource', resourceId: 'writable' }],
          kind: 'compose',
          trailId: 'child',
        },
        { kind: 'unresolved-compose', trailId: 'missing' },
      ],
      supported: false,
    });
    expect(
      support.supported ? '' : describeDryRunBlockers(support.blockers)
    ).toBe(
      'it composes "child", which does not support dry run; it composes "missing", which was not found'
    );
    expect(deriveDryRunSupport(left, app).supported).toBe(true);
  });
});

describe('offersDryRun', () => {
  const versioned = (current: boolean, fork: boolean) =>
    trail('note.save', {
      dryRun: current,
      implementation: () => Result.ok({ notes: [] }),
      input,
      intent: 'write',
      output,
      version: 2,
      versions: {
        1: {
          dryRun: fork,
          implementation: () => Result.ok({ notes: [] }),
          input,
          output,
        },
      },
    });

  test.each([
    [true, false, true],
    [false, true, true],
    [false, false, false],
  ])('current %p, fork %p: %p', (current, fork, expected) => {
    expect(offersDryRun(versioned(current, fork))).toBe(expected);
  });

  test('a read is never offered one, though asking for it is harmless', () => {
    const read = trail('note.read', {
      implementation: () => Result.ok({ notes: [] }),
      input,
      intent: 'read',
      output,
    });
    expect(deriveDryRunSupport(read).supported).toBe(true);
    expect(offersDryRun(read)).toBe(false);
  });
});

describe('resource() dry-run fields', () => {
  test('a readonly resource cannot also define a dry run', () => {
    expect(() =>
      resource('both', {
        access: 'readonly',
        create: () => Result.ok(1),
        dryRun: (live) => Result.ok({ instance: live }),
      })
    ).toThrow('both');
  });
});

describe('executing a dry run', () => {
  afterEach(() => {
    clearTraceSink();
  });

  test('refuses an unsupported trail before creating a resource', async () => {
    let created = false;
    const store = resource('store', {
      create: () => {
        created = true;
        return Result.ok(1);
      },
    });
    const save = trail('save', {
      implementation: () => Result.ok(),
      input: z.object({}),
      resources: [store],
    });

    const result = await executeTrail(save, {}, { dryRun: true });

    expect(created).toBe(false);
    if (result.isOk()) {
      throw new Error('Expected the dry run to be refused');
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.message).toBe(
      'Trail "save" does not support dry run: resource "store" has no dry run'
    );
  });

  test('swaps in one instance for the whole tree and releases it once', async () => {
    const { events, notes, saved } = createNotes();
    const add = trail('note.add', {
      implementation: (value, ctx) => {
        notes.from(ctx).add(value.note);
        return Result.ok({ notes: [...notes.from(ctx).list()] });
      },
      input,
      output,
      resources: [notes],
    });
    const addTwo = trail('note.add-two', {
      composes: ['note.add'],
      implementation: async (value, ctx) => {
        const results = await ctx.compose([
          ['note.add', { note: `${value.note} 1` }],
          ['note.add', { note: `${value.note} 2` }],
        ]);
        const failed = results.find((result) => result.isErr());
        return failed?.isErr()
          ? Result.err(failed.error)
          : Result.ok({ notes: [...notes.from(ctx).list()] });
      },
      input,
      output,
      resources: [notes],
    });
    const app = topo('notes-app', { add, addTwo, notes });

    const result = await run(
      app,
      'note.add-two',
      { note: 'x' },
      { dryRun: true }
    );

    if (result.isErr()) {
      throw result.error;
    }
    expect(result.value).toEqual({
      notes: expect.arrayContaining(['x 1', 'x 2']),
    });
    expect(saved).toEqual([]);
    expect(events.filter((event) => event === 'dry run')).toHaveLength(1);
    expect(events.filter((event) => event === 'dispose dry run')).toHaveLength(
      1
    );
  });

  test('a compose call can dry run one child of a live run', async () => {
    const { notes, saved } = createNotes();
    const add = trail('note.add', {
      implementation: (value, ctx) => {
        notes.from(ctx).add(value.note);
        return Result.ok({ notes: [...notes.from(ctx).list()] });
      },
      input,
      output,
      resources: [notes],
    });
    const plan = trail('note.plan', {
      composes: ['note.add'],
      implementation: async (value, ctx) => {
        const planned = await ctx.compose('note.add', value, { dryRun: true });
        notes.from(ctx).add('live');
        return planned.isErr()
          ? planned
          : Result.ok({ notes: [...notes.from(ctx).list()] });
      },
      input,
      output,
      resources: [notes],
    });

    const result = await run(
      topo('plan-app', { add, notes, plan }),
      'note.plan',
      { note: 'staged' }
    );

    if (result.isErr()) {
      throw result.error;
    }
    expect(result.value).toEqual({ notes: ['live'] });
    expect(saved).toEqual(['live']);
  });

  test('a dry run inside a live run covers the whole tree below it', async () => {
    const { notes, saved } = createNotes();
    const add = trail('note.add', {
      implementation: (value, ctx) => {
        notes.from(ctx).add(value.note);
        return Result.ok({ notes: [...notes.from(ctx).list()] });
      },
      input,
      output,
      resources: [notes],
    });
    const middle = trail('note.middle', {
      composes: ['note.add'],
      implementation: (value, ctx) => ctx.compose('note.add', value),
      input,
      output,
    });
    const viaCompose = trail('note.via-compose', {
      composes: ['note.middle'],
      implementation: (value, ctx) =>
        ctx.compose('note.middle', value, { dryRun: true }),
      input,
      output,
    });
    const viaHost = trail('note.via-host', {
      implementation: (value, ctx) =>
        // A host-style trail starts its own run and hands its context along.
        // oxlint-disable-next-line no-use-before-define -- called after setup
        run(app, 'note.middle', value, { ctx, dryRun: true }) as Promise<
          Result<{ notes: string[] }, Error>
        >,
      input,
      output,
    });
    const app = topo('nested-app', { add, middle, notes, viaCompose, viaHost });

    for (const id of ['note.via-compose', 'note.via-host']) {
      const result = await run(app, id, { note: 'staged' });

      expect(result.isOk() && result.value).toEqual({ notes: ['staged'] });
      expect(saved).toEqual([]);
    }
  });

  test('a dry run keeps a compose function the caller supplied', async () => {
    const outer = trail('outer', {
      composes: ['inner'],
      dryRun: true,
      implementation: (_value, ctx) => ctx.compose('inner', {}),
      input: z.object({}),
      output: z.string(),
    });
    const compose = (() =>
      Promise.resolve(Result.ok('supplied'))) as unknown as ComposeFn;

    const result = await executeTrail(
      outer,
      {},
      { ctx: { compose }, dryRun: true }
    );

    expect(result.isOk() && result.value).toBe('supplied');
  });

  test('a composed trail cannot turn the dry run off', async () => {
    const { notes, saved } = createNotes();
    const add = trail('note.add', {
      implementation: (value, ctx) => {
        notes.from(ctx).add(value.note);
        return Result.ok({ dryRun: ctx.dryRun === true });
      },
      input,
      output: z.object({ dryRun: z.boolean() }),
      resources: [notes],
    });
    const outer = trail('note.outer', {
      composes: ['note.add'],
      implementation: (value, ctx) =>
        ctx.compose('note.add', value, { dryRun: false }),
      input,
      output: z.object({ dryRun: z.boolean() }),
      resources: [notes],
    });

    const result = await run(
      topo('outer-app', { add, notes, outer }),
      'note.outer',
      { note: 'x' },
      { dryRun: true }
    );

    expect(result.isOk() && result.value).toEqual({ dryRun: true });
    expect(saved).toEqual([]);
  });

  test('a failed dryRun fails the run and disposes the live instance', async () => {
    let disposed = 0;
    const broken = resource(`broken-${crypto.randomUUID()}`, {
      create: () => Result.ok(1),
      dispose: () => {
        disposed += 1;
      },
      dryRun: () => {
        throw new Error('no copy');
      },
    });
    const save = trail('save', {
      implementation: () => Result.ok(),
      input: z.object({}),
      resources: [broken],
    });

    const result = await executeTrail(save, {}, { dryRun: true });

    expect(result.isErr()).toBe(true);
    expect(disposed).toBe(1);
  });

  test('holds signals and marks its trace', async () => {
    const delivered: string[] = [];
    const records: TraceRecord[] = [];
    const saved = signal('note.saved', { payload: input });
    const { notes } = createNotes();
    const save = trail('note.save', {
      fires: [saved],
      implementation: async (value, ctx) => {
        await ctx.fire?.(saved, value);
        return Result.ok();
      },
      input,
      resources: [notes],
    });
    const listen = trail('note.listen', {
      implementation: (value) => {
        delivered.push(value.note);
        return Result.ok();
      },
      input,
      on: [saved],
    });
    const app = topo('signal-app', { listen, notes, save, saved });

    registerTraceSink({
      write: (record) => {
        records.push(record);
      },
    });

    const execute = (dryRun: boolean) =>
      run(app, 'note.save', { note: dryRun ? 'dry' : 'live' }, { dryRun });

    const dry = await execute(true);
    expect(dry.isOk()).toBe(true);
    await Bun.sleep(5);
    expect(delivered).toEqual([]);
    expect(records.some((record) => record.name === 'signal.held')).toBe(true);
    expect(
      records.find((record) => record.trailId === 'note.save')?.attrs
    ).toMatchObject({ 'trails.dry_run': true });

    const live = await execute(false);
    expect(live.isOk()).toBe(true);
    await Bun.sleep(5);
    expect(delivered).toEqual(['live']);
  });
});
