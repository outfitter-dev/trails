import { afterEach, expect, spyOn, test } from 'bun:test';
import {
  NotFoundError,
  Result,
  createTraceRecord,
  createTrailContext,
  run,
  schedule,
  topo,
  trail,
} from '@ontrails/core';
import { z } from 'zod';

import { deriveAnalyticsPoint } from '../analytics.js';
import { createWorkersHandler } from '../index.js';

const lookup = trail('peak.lookup', {
  implementation: () => Result.err(new NotFoundError('No such peak')),
  input: z.object({}),
  output: z.object({}),
  visibility: 'internal',
});
const show = trail('peak.show', {
  composes: [lookup],
  implementation: async (_input, ctx) =>
    await ctx.trace('find', () => ctx.compose(lookup, {})),
  input: z.object({}),
  intent: 'read',
  output: z.object({}),
  permit: 'public',
});
const sweep = trail('peak.sweep', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  on: [schedule('schedule.tick', { cron: '*/5 * * * *' })],
  output: z.object({}),
});
const host = { analytics: { binding: 'ANALYTICS' } };
const request = () => new Request('https://example.test/peak/show');

const createDataset = () => {
  const points: { blobs: string[]; doubles: number[]; indexes: string[] }[] =
    [];
  return {
    points,
    writeDataPoint(point: (typeof points)[number]) {
      this.points.push(point);
    },
  };
};

const createWorker = (
  graph = topo('peaks', { lookup, show, sweep }),
  options?: Parameters<typeof createWorkersHandler>[1]
) => createWorkersHandler(graph, options ?? { host });

const warn = spyOn(console, 'warn').mockImplementation(() => {});
afterEach(() => {
  warn.mockClear();
});

test('maps a run to columns in a fixed order', () => {
  const record = {
    ...createTraceRecord({ surface: 'http', trailId: 'peak.show' }),
    endedAt: 1250,
    errorCategory: 'not_found',
    startedAt: 1000,
    status: 'err' as const,
  };
  expect(deriveAnalyticsPoint(record)).toEqual({
    blobs: ['peak.show', 'err', 'not_found', 'http'],
    doubles: [250],
    indexes: ['peak.show'],
  });
});

test('keeps the index within 96 bytes without splitting a character', () => {
  const trailId = `${'a'.repeat(95)}é`;
  const { blobs, indexes } = deriveAnalyticsPoint(
    createTraceRecord({ trailId })
  );
  expect(blobs[0]).toBe(trailId);
  expect(indexes).toEqual(['a'.repeat(95)]);
});

test('records each trail run of a request and a schedule, and no other span', async () => {
  const dataset = createDataset();
  const worker = createWorker();
  const env = { ANALYTICS: dataset };

  const response = await worker.fetch(request(), env);
  await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: 0 }, env);

  expect(response.status).toBe(404);
  expect(dataset.points.map(({ blobs }) => blobs)).toEqual([
    ['peak.lookup', 'err', 'not_found', expect.any(String)],
    ['peak.show', 'err', 'not_found', 'http'],
    ['peak.sweep', 'ok', '', ''],
  ]);
});

test('records beside the sink the app chose', async () => {
  const dataset = createDataset();
  const names: string[] = [];
  const trace = {
    write: ({ name }: { name: string }) => {
      names.push(name);
    },
  };
  const worker = createWorker(
    topo('peaks', { lookup, show }, { observe: { trace } })
  );

  await worker.fetch(request(), { ANALYTICS: dataset });

  expect(dataset.points).toHaveLength(2);
  expect(names).toEqual(['peak.lookup', 'find', 'peak.show']);
});

test('handlers in one Worker record only their own runs', async () => {
  const [first, second] = [createDataset(), createDataset()];
  const [one, two] = [createWorker(), createWorker()];
  await one.fetch(request(), { ANALYTICS: first });
  await two.fetch(request(), { ANALYTICS: first });
  expect(first.points).toHaveLength(4);

  await Promise.all([
    one.fetch(request(), { ANALYTICS: second }),
    two.fetch(request(), { ANALYTICS: first }),
    createWorker(undefined, {}).fetch(request(), { ANALYTICS: first }),
  ]);
  expect(first.points).toHaveLength(6);
  expect(second.points).toHaveLength(2);
});

test('keeps the context the app creates, and passes it to the MCP handler', async () => {
  const dataset = createDataset();
  const requestIds: string[] = [];
  const graph = topo('peaks', {
    look: trail('peak.look', {
      implementation: (_input, ctx) => {
        requestIds.push(ctx.requestId);
        return Result.ok({});
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({}),
      permit: 'public',
    }),
  });
  const worker = createWorkersHandler(graph, {
    createContext: () => createTrailContext({ requestId: 'request-1' }),
    host: { ...host, mcp: { path: '/mcp' } },
    mcp: (context) => async () => {
      await run(graph, 'peak.look', {}, context);
      return new Response();
    },
  });

  const env = { ANALYTICS: dataset };
  await worker.fetch(new Request('https://example.test/peak/look'), env);
  await worker.fetch(new Request('https://example.test/mcp'), env);

  expect(requestIds).toEqual(['request-1', 'request-1']);
  expect(dataset.points).toHaveLength(2);
});

test('a full or missing dataset never changes the answer', async () => {
  const full = {
    writeDataPoint: () => {
      throw new Error('Too many data points');
    },
  };
  const worker = createWorker();
  const plain = await createWorker(undefined, {}).fetch(request(), {});
  const expected = await plain.text();

  const failed = await worker.fetch(request(), { ANALYTICS: full });
  expect(await failed.text()).toBe(expected);

  const missing = await worker.fetch(request(), {});
  await worker.fetch(request(), {});
  expect(await missing.text()).toBe(expected);
  expect(warn.mock.calls).toEqual([
    [expect.stringContaining('"ANALYTICS" is not an Analytics Engine')],
  ]);
});
