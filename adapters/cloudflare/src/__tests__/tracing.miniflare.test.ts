import { afterAll, beforeAll, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
import { z } from 'zod';

import { dispatchMiniflareFetch } from './miniflare-fetch.js';

// Miniflare reports spans only to a streaming tail Worker. This one keeps every
// event and returns them all.
const TAIL_WORKER = `
const events = [];
export default {
  fetch: () =>
    new Response(
      JSON.stringify(events, (_key, value) =>
        typeof value === 'bigint' ? String(value) : value
      )
    ),
  tailStream: (onset) => {
    events.push(onset);
    return (event) => events.push(event);
  },
};
`;

const eventsSchema = z.array(
  z.object({
    event: z.looseObject({
      info: z.unknown().optional(),
      name: z.string().optional(),
      spanId: z.string().optional(),
      type: z.string(),
    }),
    spanContext: z.object({ spanId: z.string().optional() }),
  })
);

let runtime: Miniflare;

const createWorker = (name: string, contents: string) => ({
  compatibilityDate: '2026-12-04',
  compatibilityFlags: ['experimental'],
  manifest: {
    mainModule: 'worker.mjs',
    modules: { 'worker.mjs': { contents, type: 'esm' as const } },
  },
  name,
});

beforeAll(async () => {
  const build = await Bun.build({
    entrypoints: [
      fileURLToPath(new URL('fixtures/tracing-worker.ts', import.meta.url)),
    ],
    external: ['cloudflare:workers'],
    format: 'esm',
    target: 'browser',
  });
  const contents = await build.outputs[0]?.text();
  if (contents === undefined) {
    throw new Error('Worker bundle produced no output');
  }
  runtime = new Miniflare({
    workers: [
      {
        config: {
          ...createWorker('tracing-worker', contents),
          env: { NOTES: { id: 'NOTES', type: 'kv' } },
          experimental: { streamingTailConsumers: [{ worker: 'tail' }] },
        },
      },
      { config: createWorker('tail', TAIL_WORKER) },
    ],
  });
  await runtime.ready;
}, 120_000);

afterAll(async () => {
  await runtime.dispose();
});

const readEvents = async () => {
  const tail = await runtime.getWorker('tail');
  const response = await tail.fetch('http://tail/');
  return eventsSchema.parse(await response.json());
};

test('a trail run is a span that holds the KV read it caused', async () => {
  const response = await dispatchMiniflareFetch(
    runtime,
    'http://localhost/note/show?id=ridge'
  );
  expect(response.status).toBe(404);

  let events = await readEvents();
  while (!events.some(({ event }) => event.type === 'outcome')) {
    await Bun.sleep(20);
    events = await readEvents();
  }

  const spans = events
    .filter(({ event }) => event.type === 'spanOpen')
    .map(({ event, spanContext }) => ({
      id: event.spanId,
      name: event.name,
      parentId: spanContext.spanId,
    }));
  const [show, lookup] = spans;
  expect(spans.map(({ name }) => name)).toEqual([
    'note.show',
    'lookup',
    'kv_get',
  ]);
  expect(spans.slice(1).map(({ parentId }) => parentId)).toEqual([
    String(show?.id),
    String(lookup?.id),
  ]);
  expect(
    events
      .filter(({ event }) => event.type === 'spanUpdate')
      .map(({ event, spanContext }) => [spanContext.spanId, event.info])
  ).toEqual([
    [String(lookup?.id), { status: { code: 'ok' }, type: 'status' }],
    [
      String(show?.id),
      { status: { code: 'error', message: 'not_found' }, type: 'status' },
    ],
  ]);
}, 60_000);
