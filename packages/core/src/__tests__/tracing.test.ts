import { afterEach, describe, expect, test } from 'bun:test';

import {
  clearTraceSink,
  createSpanRecord,
  createTraceRecord,
  getTraceSink,
  withTraceCapture,
  registerTraceSink,
  traceContextFromRecord,
  writeActivationTraceRecord,
} from '../tracing';
import type { TraceSink } from '../tracing';
import { createRuntimeUuid } from '../runtime-uuid';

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
