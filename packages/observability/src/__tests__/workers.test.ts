import { expect, test } from 'bun:test';
import {
  NotFoundError,
  Result,
  executeTrail,
  topo,
  trail,
} from '@ontrails/core';
import type { TraceRecord } from '@ontrails/core';
import { z } from 'zod';

import { createWorkersTraceSink } from '../workers.js';
import type { WorkersSpan, WorkersTracing } from '../workers.js';

const createTracing = () => {
  const events: unknown[] = [];
  const createSpan = (name: string): WorkersSpan => ({
    end: () => {
      events.push(['end', name]);
    },
    setAttributes: (attributes) => {
      events.push(['attributes', name, attributes]);
    },
    setStatus: (status) => {
      events.push(['status', name, status]);
    },
  });
  const tracing: WorkersTracing = {
    enterSpan: (name, action) => {
      events.push(['enter', name]);
      return action(createSpan(name));
    },
    startSpan: (name) => {
      events.push(['start', name]);
      return createSpan(name);
    },
  };
  return { events, tracing };
};

test('opens one span for a trail, with its name, status and attributes', async () => {
  const { events, tracing } = createTracing();
  const show = trail('peak.show', {
    implementation: () => Result.err(new NotFoundError('secret peak')),
    input: z.object({}),
    intent: 'read',
    output: z.object({}),
  });

  await executeTrail(
    show,
    {},
    {
      topo: topo(
        'peaks',
        { show },
        { observe: { trace: createWorkersTraceSink(tracing) } }
      ),
    }
  );

  expect(events).toEqual([
    ['enter', 'peak.show'],
    [
      'attributes',
      'peak.show',
      expect.objectContaining({
        'trails.intent': 'read',
        'trails.trail.id': 'peak.show',
      }),
    ],
    ['status', 'peak.show', { code: 'error', message: 'not_found' }],
  ]);
  expect(JSON.stringify(events)).not.toContain('secret peak');
});

test('writes a record that covers no work as a span of its own', async () => {
  const { events, tracing } = createTracing();
  const record: TraceRecord = {
    attrs: { 'trails.signal.id': 'peak.added', 'user.token': 'hidden' },
    endedAt: 1,
    id: 'record',
    kind: 'signal',
    name: 'signal.fired',
    rootId: 'root',
    startedAt: 1,
    status: 'cancelled',
    traceId: 'trace',
  };

  await createWorkersTraceSink(tracing).write(record);

  expect(events).toEqual([
    ['start', 'signal.fired'],
    [
      'attributes',
      'signal.fired',
      expect.objectContaining({ 'trails.signal.id': 'peak.added' }),
    ],
    ['status', 'signal.fired', { code: 'unset' }],
    ['end', 'signal.fired'],
  ]);
  expect(JSON.stringify(events)).not.toContain('hidden');
});
