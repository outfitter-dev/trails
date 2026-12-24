import { beforeEach, describe, expect, test } from 'bun:test';

import { resource, Result, topo, trail, webhook } from '@ontrails/core';
import { z } from 'zod';

import { createFetchHandler } from '../fetch.js';
import { HTTP_DRY_RUN_HEADER } from '../index.js';
import { deriveOpenApiSpec } from '../openapi.js';

const saved: string[] = [];
const received: unknown[] = [];

beforeEach(() => {
  saved.length = 0;
  received.length = 0;
});

interface Notes {
  readonly add: (note: string) => void;
  readonly list: () => readonly string[];
}

const notes = resource<Notes>('notes', {
  create: () =>
    Result.ok({
      add: (note) => {
        saved.push(note);
      },
      list: () => [...saved],
    }),
  dryRun: (live) => {
    const staged: string[] = [];
    return Result.ok({
      instance: {
        add: (note) => {
          staged.push(note);
        },
        list: () => [...live.list(), ...staged],
      },
    });
  },
  mock: () => ({ add: () => saved.length, list: () => [] }),
});

const input = z.object({ note: z.string() });
const output = z.object({ notes: z.array(z.string()) });

const add = trail('note.add', {
  implementation: ({ note }, ctx) => {
    const store = notes.from(ctx);
    store.add(note);
    return note === 'broken'
      ? Result.err(new Error('broken note'))
      : Result.ok({ notes: [...store.list()] });
  },
  input,
  intent: 'write',
  output,
  permit: 'public',
  resources: [notes],
});

/** Writes with nothing to derive a dry run from. */
const send = trail('note.send', {
  implementation: ({ note }) => {
    saved.push(note);
    return Result.ok({ notes: [note] });
  },
  input,
  intent: 'write',
  output,
  permit: 'public',
});

const list = trail('note.list', {
  implementation: (_input, ctx) =>
    Result.ok({ notes: [...notes.from(ctx).list()] }),
  input: z.object({ tag: z.string().optional() }),
  intent: 'read',
  output,
  permit: 'public',
  resources: [notes],
});

/** A read whose own input is called `dryRun`. */
const search = trail('note.search', {
  implementation: ({ dryRun }) => Result.ok({ notes: [dryRun ?? 'none'] }),
  input: z.object({ dryRun: z.string().optional() }),
  intent: 'read',
  output,
  permit: 'public',
});

/** The same, on one branch of a union. */
const find = trail('note.find', {
  implementation: (query) =>
    Result.ok({ notes: ['dryRun' in query ? query.dryRun : query.text] }),
  input: z.union([
    z.object({ dryRun: z.string() }),
    z.object({ text: z.string() }),
  ]),
  intent: 'read',
  output,
  permit: 'public',
});

const hook = trail('note.hook', {
  implementation: (payload) => {
    received.push(payload);
    return Result.ok({ notes: [] });
  },
  input,
  intent: 'write',
  on: [webhook('webhook.note', { parse: input, path: '/hooks/note' })],
  output,
  permit: 'public',
});

/** The current version has a `dryRun` field of its own; version 1 does not. */
const move = trail('note.move', {
  implementation: ({ dryRun }) => Result.ok({ notes: [dryRun] }),
  input: z.object({ dryRun: z.string() }),
  intent: 'read',
  output,
  permit: 'public',
  version: 2,
  versions: {
    1: {
      implementation: ({ note }) => {
        saved.push(note);
        return Result.ok({ notes: [note] });
      },
      input,
      output,
    },
  },
});

/** The other way round: only version 1 has the field. */
const rename = trail('note.rename', {
  implementation: ({ note }) => Result.ok({ notes: [note] }),
  input,
  intent: 'read',
  output,
  permit: 'public',
  version: 2,
  versions: {
    1: {
      implementation: ({ dryRun }) => Result.ok({ notes: [dryRun] }),
      input: z.object({ dryRun: z.string() }),
      output,
    },
  },
});

const app = topo('notes-app', {
  add,
  find,
  hook,
  list,
  move,
  notes,
  rename,
  search,
  send,
});
const handler = createFetchHandler(app);

const post = (path: string, note = 'one') =>
  handler(
    new Request(`https://notes.test${path}`, {
      body: JSON.stringify({ note }),
      headers: { 'Content-Type': 'application/json' },
      method: 'POST',
    })
  );
const evidence = (response: Response) =>
  response.headers.get(HTTP_DRY_RUN_HEADER);

describe('HTTP dry run', () => {
  test('changes nothing and says so in a header', async () => {
    const preview = await post('/note/add?dryRun=true');
    expect(preview.status).toBe(200);
    expect(evidence(preview)).toBe('true');
    expect(await preview.json()).toEqual({ data: { notes: ['one'] } });
    expect(saved).toEqual([]);
  });

  test.each(['/note/add', '/note/add?dryRun=false'])(
    '%s writes and carries no header',
    async (path) => {
      const response = await post(path);
      expect(response.status).toBe(200);
      expect(evidence(response)).toBeNull();
      expect(saved).toEqual(['one']);
    }
  );

  test('a failed dry run carries the header too', async () => {
    const response = await post('/note/add?dryRun=true', 'broken');
    expect(response.status).toBe(500);
    expect(evidence(response)).toBe('true');
    expect(saved).toEqual([]);
  });

  test.each([
    'dryRun=1',
    'dryRun=TRUE',
    'dryRun=',
    'dryRun=true&dryRun=true',
    'dryRun=true&dryRun=false',
  ])('refuses ?%s before running anything', async (query) => {
    const response = await post(`/note/add?${query}`);
    expect(response.status).toBe(400);
    expect(saved).toEqual([]);
  });

  test('a trail without support refuses instead of writing', async () => {
    const response = await post('/note/send?dryRun=true');
    expect(response.status).toBe(400);
    expect(saved).toEqual([]);
  });

  test('a read accepts it without passing it on as input', async () => {
    const response = await handler(
      new Request('https://notes.test/note/list?dryRun=true')
    );
    expect(response.status).toBe(200);
    expect(evidence(response)).toBe('true');
  });

  test("a trail's own query field wins over the parameter", async () => {
    const response = await handler(
      new Request('https://notes.test/note/search?dryRun=mine')
    );
    expect(evidence(response)).toBeNull();
    expect(await response.json()).toEqual({ data: { notes: ['mine'] } });
  });

  test.each(['mine', 'true'])(
    'a field on one union branch wins over the parameter (%s)',
    async (value) => {
      const response = await handler(
        new Request(`https://notes.test/note/find?dryRun=${value}`)
      );
      expect(evidence(response)).toBeNull();
      expect(await response.json()).toEqual({ data: { notes: [value] } });
    }
  );

  test("leaves a webhook sender's query alone", async () => {
    const response = await post('/hooks/note?dryRun=maybe');
    expect(response.ok).toBe(true);
    expect(evidence(response)).toBeNull();
    expect(received).toEqual([{ note: 'one' }]);
  });

  test('OpenAPI lists the parameter only on writes that support it', () => {
    const { paths } = deriveOpenApiSpec(app);
    const named = Object.entries(paths).flatMap(([path, methods]) =>
      JSON.stringify(methods).includes(`\`${HTTP_DRY_RUN_HEADER}: true\``)
        ? [path]
        : []
    );
    expect(named).toEqual(['/note/add']);
    expect(paths['/note/add']?.['post']).toMatchObject({
      parameters: [
        {
          in: 'query',
          name: 'dryRun',
          required: false,
          schema: { type: 'boolean' },
        },
      ],
    });
  });

  test.each([
    ['/note/move?dryRun=mine', undefined],
    ['/note/rename?dryRun=mine&trailVersion=1', undefined],
    ['/note/rename?dryRun=mine', '1'],
  ])(
    'the selected version keeps its own field (%s, header %p)',
    async (path, version) => {
      const response = await handler(
        new Request(`https://notes.test${path}`, {
          headers: version === undefined ? {} : { 'x-trails-version': version },
        })
      );
      expect(evidence(response)).toBeNull();
      expect(await response.json()).toEqual({ data: { notes: ['mine'] } });
    }
  );

  test('the selected version leaves the parameter to the surface', async () => {
    const response = await handler(
      new Request(
        'https://notes.test/note/move?dryRun=true&note=one&trailVersion=1'
      )
    );
    expect(evidence(response)).toBe('true');
  });
});
