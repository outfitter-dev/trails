import { afterEach, describe, expect, test } from 'bun:test';

import {
  clearTraceSink,
  createSpanRecord,
  createTraceRecord,
  enterTraceSink,
  getTraceSink,
  withContextTraceSink,
  withTraceCapture,
  registerTraceSink,
  traceContextFromRecord,
  writeActivationTraceRecord,
} from '../tracing';
import type { TraceSink } from '../tracing';
import { createTrailContext } from '../context';
import { createRuntimeUuid } from '../runtime-uuid';
import { executeTrail } from '../execute';
import { Result } from '../result';
import { topo } from '../topo';
import { trail } from '../trail';
import { z } from 'zod';

afterEach(() => {
  clearTraceSink();
});

const capture = (ids: unknown[]): TraceSink => ({
  write(record) {
    ids.push(record.attrs['id']);
  },
});

describe('withTraceCapture', () => {
  const emit = (id: string) =>
    writeActivationTraceRecord('activation.webhook', { id }, 'ok');
  test('isolates overlapping scopes and preserves the registered sink', async () => {
    const host: unknown[] = [];
    const first: unknown[] = [];
    const second: unknown[] = [];
    const sink = capture(host);
    registerTraceSink(sink);
    const barrier = Promise.withResolvers<undefined>();
    const pending = withTraceCapture(capture(first), async () => {
      await emit('A');
      await barrier.promise;
      await emit('C');
    });
    await withTraceCapture(capture(second), async () => {
      await emit('B');
      barrier.resolve();
      await pending;
      await emit('D');
    });
    await emit('E');
    expect(first).toEqual(['A', 'C']);
    expect(second).toEqual(['B', 'D']);
    expect(host).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(getTraceSink()).toBe(sink);
  });

  test('drops the capture after a thrown action even for detached continuations', async () => {
    const ids: unknown[] = [];
    const barrier = Promise.withResolvers<undefined>();
    let detached: Promise<unknown> | undefined;
    await expect(
      withTraceCapture(capture(ids), async () => {
        await emit('inside');
        detached = barrier.promise.then(() => emit('detached'));
        throw new Error('interrupted');
      })
    ).rejects.toThrow('interrupted');
    barrier.resolve();
    await detached;
    expect(await emit('outside')).toBeUndefined();
    expect(ids).toEqual(['inside']);
  });
});

describe('withContextTraceSink', () => {
  const pong = trail('pong', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    output: z.object({}),
    visibility: 'internal',
  });
  const ping = trail('ping', {
    composes: [pong],
    implementation: async (_input, ctx) => {
      await ctx.compose([
        [pong, {}],
        [pong, {}],
      ]);
      return Result.ok({});
    },
    input: z.object({}),
    output: z.object({}),
  });
  const pings = topo('pings', { ping, pong });
  const collect = () => {
    const names: string[] = [];
    return {
      names,
      write: ({ name }: { name: string }) => {
        names.push(name);
      },
    };
  };
  const optionsFor = (sink: Pick<TraceSink, 'write'>, graph = pings) => ({
    createContext: () => withContextTraceSink(createTrailContext(), sink),
    topo: graph,
  });

  test('gets the records of its own execution, beside the sink the app chose', async () => {
    const [one, two, chosen] = [collect(), collect(), collect()];
    await Promise.all([
      executeTrail(ping, {}, optionsFor(one)),
      executeTrail(
        ping,
        {},
        optionsFor(
          two,
          topo('pings', { ping, pong }, { observe: { trace: chosen } })
        )
      ),
      executeTrail(ping, {}, { topo: pings }),
    ]);
    expect(one.names).toEqual(['pong', 'pong', 'ping']);
    expect(two.names).toEqual(['pong', 'pong', 'ping']);
    expect(chosen.names).toEqual(['pong', 'pong', 'ping']);
  });

  test('writes once to a sink that is added, chosen and capturing', async () => {
    const sink = collect();
    const added = collect();
    registerTraceSink(sink);
    await executeTrail(ping, {}, optionsFor(sink));
    await withTraceCapture(sink, () =>
      executeTrail(ping, {}, optionsFor(added))
    );
    expect(sink.names).toHaveLength(6);
    expect(added.names).toHaveLength(3);
  });

  test('writes once to a sink that is added and capturing, not chosen', async () => {
    const sink = collect();
    await withTraceCapture(sink, () =>
      executeTrail(ping, {}, optionsFor(sink))
    );
    expect(sink.names).toEqual(['pong', 'pong', 'ping']);
  });

  test('a failure in it does not reach the trail or the other sink', async () => {
    const chosen = collect();
    registerTraceSink(chosen);
    const result = await executeTrail(
      ping,
      {},
      optionsFor({
        write: () => {
          throw new Error('full');
        },
      })
    );
    expect(result.isOk()).toBe(true);
    expect(chosen.names).toEqual(['pong', 'pong', 'ping']);
  });
});

test('trace records use runtime-safe IDs without the Bun global', () => {
  expect(createRuntimeUuid()).toMatch(/^[0-9a-f-]{36}$/u);
  const root = createTraceRecord({ trailId: 'work.list' });
  const child = createSpanRecord(traceContextFromRecord(root), 'lookup');

  expect(root.id).toMatch(/^[0-9a-f-]{36}$/u);
  expect(root.traceId).toMatch(/^[0-9a-f-]{36}$/u);
  expect(child.id).toMatch(/^[0-9a-f-]{36}$/u);
  expect(child.parentId).toBe(root.id);
});

describe('writeActivationTraceRecord', () => {
  test('returns the written record when the sink accepts it', async () => {
    const writes: unknown[] = [];
    const sink: TraceSink = {
      write(record) {
        writes.push(record);
      },
    };
    registerTraceSink(sink);

    const record = await writeActivationTraceRecord(
      'activation.webhook',
      { 'trails.activation.target_trail.id': 'demo' },
      'ok'
    );

    expect(record).toBeDefined();
    expect(writes).toHaveLength(1);
    expect(record?.name).toBe('activation.webhook');
  });

  test('accepts queue activation records', async () => {
    const writes: unknown[] = [];
    const sink: TraceSink = {
      write(record) {
        writes.push(record);
      },
    };
    registerTraceSink(sink);

    const record = await writeActivationTraceRecord(
      'activation.queue',
      { 'trails.activation.source.queue': 'email-outbox' },
      'ok'
    );

    expect(record?.name).toBe('activation.queue');
    expect(writes).toHaveLength(1);
  });

  test('returns undefined when the sink synchronously throws', async () => {
    const sink: TraceSink = {
      write() {
        throw new Error('synchronous sink failure');
      },
    };
    registerTraceSink(sink);

    const record = await writeActivationTraceRecord(
      'activation.webhook',
      { 'trails.activation.target_trail.id': 'demo' },
      'ok'
    );

    // Caller must not adopt the record as a parent trace context when the
    // sink dropped it -- doing so would create a child span that points at
    // an activation record that never reached storage.
    expect(record).toBeUndefined();
  });

  test('returns undefined when the sink asynchronously rejects', async () => {
    const sink: TraceSink = {
      write() {
        return Promise.reject(new Error('async sink failure'));
      },
    };
    registerTraceSink(sink);

    const record = await writeActivationTraceRecord(
      'activation.webhook',
      { 'trails.activation.target_trail.id': 'demo' },
      'ok'
    );

    expect(record).toBeUndefined();
  });

  test('defaults sampled to true on parentless activation records', async () => {
    const writes: unknown[] = [];
    const sink: TraceSink = {
      write(record) {
        writes.push(record);
      },
    };
    registerTraceSink(sink);

    const record = await writeActivationTraceRecord(
      'activation.webhook',
      { 'trails.activation.target_trail.id': 'demo' },
      'ok'
    );

    // Without a parent context, the activation record is the root span. It
    // must carry sampled=true so child trail records (which derive sampled
    // via traceContextFromRecord, defaulting to true) stay consistent with
    // their activation parent. Otherwise filters/exporters that gate on the
    // activation boundary's sampled flag drop the entire trace tree.
    expect(record?.sampled).toBe(true);
    expect(writes).toHaveLength(1);
    const written = writes[0] as { sampled?: boolean };
    expect(written.sampled).toBe(true);
  });

  test('inherits sampled from parent when provided', async () => {
    const writes: unknown[] = [];
    const sink: TraceSink = {
      write(record) {
        writes.push(record);
      },
    };
    registerTraceSink(sink);

    const record = await writeActivationTraceRecord(
      'activation.webhook',
      { 'trails.activation.target_trail.id': 'demo' },
      'ok',
      undefined,
      {
        rootId: 'root-1',
        sampled: false,
        spanId: 'span-1',
        traceId: 'trace-1',
      }
    );

    expect(record?.sampled).toBe(false);
  });
});

describe('TraceSink.enter', () => {
  const record = createTraceRecord({ trailId: 'peak.show' });

  test('covers each trail and span while it runs, and writes before it ends', async () => {
    const events: string[] = [];
    const sink: TraceSink = {
      enter: async ({ name }, action) => {
        events.push(`open ${name}`);
        await action();
        events.push(`close ${name}`);
      },
      write: ({ name, status }) => {
        events.push(`${status} ${name}`);
      },
    };
    const child = trail('peak.child', {
      implementation: () => Result.err(new Error('no peak')),
      input: z.object({}),
      output: z.object({}),
    });
    const parent = trail('peak.parent', {
      composes: [child],
      implementation: async (_input, ctx) => {
        await ctx.trace?.('lookup', () => 1);
        await ctx.compose?.(child, {});
        return Result.ok({});
      },
      input: z.object({}),
      output: z.object({}),
    });

    const result = await executeTrail(
      parent,
      {},
      { topo: topo('peaks', { child, parent }, { observe: { trace: sink } }) }
    );

    expect(result.isOk()).toBe(true);
    expect(events).toEqual([
      'open peak.parent',
      'open lookup',
      'ok lookup',
      'close lookup',
      'open peak.child',
      'err peak.child',
      'close peak.child',
      'ok peak.parent',
      'close peak.parent',
    ]);
  });

  const failingSinks: [string, TraceSink['enter']][] = [
    ['throws before the work', () => Promise.reject(new Error('sink failed'))],
    [
      'throws after the work',
      async (_record, action) => {
        await action();
        throw new Error('sink failed');
      },
    ],
    ['never starts the work', () => {}],
    [
      'starts the work twice',
      async (_record, action) => {
        await action();
        await action();
      },
    ],
    [
      'does not wait for the work',
      (_record, action) => {
        void action();
      },
    ],
  ];

  test.each(failingSinks)(
    'runs the work once when the sink %s',
    async (_name, enter) => {
      let runs = 0;
      const sink: TraceSink = { enter, write: () => {} };
      const value = await enterTraceSink(sink, record, async () => {
        runs += 1;
        await Promise.resolve();
        return 'done';
      });

      expect(value).toBe('done');
      expect(runs).toBe(1);
      await expect(
        enterTraceSink(sink, record, () => Promise.reject(new Error('work')))
      ).rejects.toThrow('work');

      let throwingRuns = 0;
      await expect(
        enterTraceSink(sink, record, () => {
          throwingRuns += 1;
          throw new Error('work');
        })
      ).rejects.toThrow('work');
      expect(throwingRuns).toBe(1);
    }
  );
});
