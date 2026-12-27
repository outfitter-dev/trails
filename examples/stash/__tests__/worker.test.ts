/**
 * The same trails in the real Workers runtime, with a real D1 database and a
 * real R2 bucket. Miniflare runs all three locally, so this needs no
 * Cloudflare account.
 */

import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';

import { connectD1, renderD1SchemaSql } from '@ontrails/cloudflare/d1';
import { Miniflare } from 'miniflare';

import { DB_BINDING, FILES_BINDING } from '../src/host.js';
import { ownerPermit } from '../src/owner.js';
import { db } from '../src/resources/db.js';
import { stashStoreDefinition } from '../src/store.js';

const OWNER_TOKEN = 'a-local-owner-token-for-the-worker-tests';

const readMigration = async (name: string): Promise<string> =>
  await Bun.file(join(import.meta.dir, '../migrations', name)).text();

const schema = await readMigration('0001_store.sql');
const owner = await readMigration('0002_owner.sql');

const buildWorker = async (): Promise<string> => {
  const build = await Bun.build({
    conditions: ['workerd'],
    entrypoints: [Bun.resolveSync('../src/worker.ts', import.meta.dir)],
    external: ['node:*'],
    format: 'esm',
    target: 'browser',
  });
  const [bundle] = build.outputs;
  if (bundle === undefined) {
    throw new Error('The Worker bundle is empty.');
  }
  return await bundle.text();
};

const startWorker = (
  contents: string,
  variables: Record<string, string>
): Miniflare =>
  new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '2026-12-04',
          env: {
            [DB_BINDING]: { id: DB_BINDING, type: 'd1' },
            [FILES_BINDING]: { name: FILES_BINDING, type: 'r2' },
            ...Object.fromEntries(
              Object.entries(variables).map(([name, value]) => [
                name,
                { type: 'text' as const, value },
              ])
            ),
          },
          manifest: {
            mainModule: 'worker.mjs',
            modules: { 'worker.mjs': { contents, type: 'esm' } },
          },
          name: 'stash',
        },
      },
    ],
  });

const applyMigrations = async (runtime: Miniflare): Promise<void> => {
  const database = await runtime.getD1Database(DB_BINDING);
  for (const statement of `${schema}${owner}`.trim().split('\n')) {
    await database.exec(statement);
  }
};

let bundle: string;
let worker: Miniflare;

const send = async (
  path: string,
  init: { body?: object; method?: string; token?: string } = {},
  runtime = worker
): Promise<Response> =>
  await fetch(new URL(path, await runtime.ready), {
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    headers: {
      'content-type': 'application/json',
      ...(init.token === undefined
        ? {}
        : { authorization: `Bearer ${init.token}` }),
    },
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
  });

const call = async (...args: Parameters<typeof send>) => {
  const response = await send(...args);
  return { body: await response.json(), status: response.status };
};

const asOwner = async (path: string, body: object, method = 'POST') =>
  await call(path, { body, method, token: OWNER_TOKEN });

const create = async (input: object): Promise<string> => {
  const { body, status } = await asOwner('/snippet/create', input);
  expect(status).toBe(200);
  return body.data.id;
};

const storedKeys = async (prefix: string): Promise<string[]> => {
  const bucket = await worker.getR2Bucket(FILES_BINDING);
  const { objects } = await bucket.list({ prefix });
  return objects.map(({ key }) => key);
};

beforeAll(async () => {
  bundle = await buildWorker();
  worker = startWorker(bundle, { STASH_OWNER_TOKEN: OWNER_TOKEN });
  await applyMigrations(worker);
}, 60_000);

afterAll(async () => {
  await worker.dispose();
});

test('the committed migrations match the store and the owner', async () => {
  expect(schema).toBe(
    renderD1SchemaSql(stashStoreDefinition, { tablePrefix: db.id })
  );
  expect(await call('/user/me', { token: OWNER_TOKEN })).toMatchObject({
    body: { data: { id: ownerPermit.id, name: 'owner' } },
    status: 200,
  });
});

test('the bundle holds no SQLite and no demo token', () => {
  expect(bundle).not.toContain('from "bun:sqlite"');
  expect(bundle).not.toContain('drizzle-orm');
  expect(bundle).not.toContain('_dev_token');
});

test('file contents go to R2 and come back byte for byte', async () => {
  const bytes = new Uint8Array(300_000).map((_, index) => index % 251);
  const id = await create({
    description: 'Two kinds of file',
    files: [
      { content: '\uFEFFhéllo\n', name: 'hello.txt' },
      {
        content: Buffer.from(bytes).toString('base64'),
        encoding: 'base64',
        name: 'data.png',
      },
    ],
  });
  expect(await storedKeys(`${id}/`)).toHaveLength(2);
  const database = await worker.getD1Database(DB_BINDING);
  const row = await database
    .prepare(`SELECT entity FROM "${db.id}.revisions" WHERE id = ?`)
    .bind(JSON.stringify(`${id}:1`))
    .first<{ entity: string }>();
  expect(row?.entity).not.toContain('content');

  const image = await send(`/file/raw?snippetId=${id}&seq=1&name=data.png`);
  expect(image.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes);

  const revision = await call(`/revision/get?snippetId=${id}&seq=1`);
  expect(revision.body.data.files).toEqual([
    { content: '\uFEFFhéllo\n', encoding: 'utf8', name: 'hello.txt' },
    {
      content: Buffer.from(bytes).toString('base64'),
      encoding: 'base64',
      name: 'data.png',
    },
  ]);
}, 30_000);

test('a snippet is searched, updated, compared, forked and deleted', async () => {
  const id = await create({
    description: 'Trail notes',
    files: [{ content: 'marmot\nridge\n', name: 'notes.md' }],
  });
  const found = await call('/search/query?query=marmot');
  expect(found.body.data).toMatchObject({ results: [{ id }], total: 1 });

  const updated = await asOwner('/snippet/update', {
    files: [{ content: 'pika\nridge\n', name: 'notes.md' }],
    id,
  });
  expect(updated.body.data).toMatchObject({
    files: [{ content: 'pika\nridge\n' }],
    seq: 2,
  });
  expect(
    await call(`/revision/diff?snippetId=${id}&from=1&to=2`)
  ).toMatchObject({
    body: {
      data: { files: [{ addedLines: ['pika'], removedLines: ['marmot'] }] },
    },
  });

  const forked = await asOwner('/snippet/fork', { id });
  const forkId = forked.body.data.id;
  const removed = await asOwner('/snippet/delete', { id }, 'DELETE');
  expect(removed).toMatchObject({ status: 200 });
  expect(await storedKeys(`${id}/`)).toEqual([]);
  // The fork has its own copy.
  const copy = await send(`/file/raw?snippetId=${forkId}&seq=1&name=notes.md`);
  expect(await copy.text()).toBe('pika\nridge\n');
}, 30_000);

test('updates at the same time never share a revision', async () => {
  const id = await create({
    description: 'Contended',
    files: [{ content: 'one\n', name: 'a.txt' }],
  });
  const updates = await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      asOwner('/snippet/update', {
        files: [{ content: `update ${index}\n`, name: 'a.txt' }],
        id,
      })
    )
  );
  const added = updates.filter(({ status }) => status === 200);
  expect(updates.filter(({ status }) => status === 409)).toHaveLength(
    updates.length - added.length
  );
  const { body } = await call(`/revision/list?snippetId=${id}`);
  const seqs = body.data.revisions.map(({ seq }: { seq: number }) => seq);
  expect(seqs).toEqual(
    Array.from({ length: added.length + 1 }, (_, index) => index + 1)
  );
  // A refused update leaves nothing in the bucket.
  expect(await storedKeys(`${id}/`)).toHaveLength(seqs.length);
}, 30_000);

test('a snippet whose first revision cannot be saved is not kept', async () => {
  const count = async () => {
    const { body } = await call('/snippet/list');
    return body.data.total;
  };
  const bucket = await worker.getR2Bucket(FILES_BINDING);
  const stored = async () => {
    const { objects } = await bucket.list();
    return objects.length;
  };
  const before = [await count(), await stored()];
  const database = await worker.getD1Database(DB_BINDING);
  await database.exec(
    `CREATE TRIGGER refuse BEFORE INSERT ON "${db.id}.revisions" WHEN NEW.entity LIKE '%unsaveable%' BEGIN SELECT RAISE(ABORT, 'refused'); END`
  );
  const { status } = await asOwner('/snippet/create', {
    description: 'Refused by the store',
    files: [{ content: 'x\n', name: 'a.txt' }],
    message: 'unsaveable',
  });
  await database.exec('DROP TRIGGER refuse');
  expect(status).toBe(500);
  expect([await count(), await stored()]).toEqual(before);
}, 30_000);

test('a delete that stopped halfway can be repeated', async () => {
  const id = await create({
    description: 'Half gone',
    files: [{ content: 'x\n', name: 'a.txt' }],
  });
  const database = await worker.getD1Database(DB_BINDING);
  await database
    .prepare(`DELETE FROM "${db.id}.revisions" WHERE id = ?`)
    .bind(JSON.stringify(`${id}:1`))
    .run();
  expect(await call(`/snippet/get?id=${id}`)).toMatchObject({ status: 404 });

  const removed = await asOwner('/snippet/delete', { id }, 'DELETE');
  expect(removed.status).toBe(200);
  expect(await storedKeys(`${id}/`)).toEqual([]);
}, 30_000);

test('a secret snippet and its files are hidden from everyone else', async () => {
  const id = await create({
    description: 'Private',
    files: [{ content: 'hidden\n', name: 'a.txt' }],
    visibility: 'secret',
  });
  const raw = `/file/raw?snippetId=${id}&seq=1&name=a.txt`;
  const hidden = await send(raw);
  expect(hidden.status).toBe(404);
  const mine = await send(raw, { token: OWNER_TOKEN });
  expect(await mine.text()).toBe('hidden\n');
  const found = await call('/search/query?query=hidden');
  expect(found.body.data.total).toBe(0);
});

test('the owner creates tokens, and a revoked one stops working', async () => {
  const minted = await asOwner('/token/create', {
    name: 'ci',
    scopes: ['snippet:write'],
  });
  const { id, secret } = minted.body.data;
  expect(await call('/user/me', { token: secret })).toMatchObject({
    body: { data: { id: ownerPermit.id, scopes: ['snippet:write'] } },
  });
  await asOwner('/token/revoke', { id });
  for (const token of [secret, 'stash_alice_dev_token']) {
    const refused = await send('/user/me', { token });
    expect(refused.status).toBe(401);
  }
});

test('agents use the same tools over MCP', async () => {
  const rpc = async (method: string, params: object, token?: string) => {
    const response = await fetch(new URL('/mcp', await worker.ready), {
      body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }),
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      },
      method: 'POST',
    });
    return await response.text();
  };
  const args = {
    arguments: {
      input: {
        description: 'Saved by an agent',
        files: [{ content: 'chickadee\n', name: 'a.txt' }],
      },
      trail: 'snippet.create',
    },
    name: 'stash_snippets',
  };
  expect(await rpc('tools/list', {})).toContain('stash_snippets');
  await rpc('tools/call', args);
  await rpc('tools/call', args, 'wrong');
  const before = await call('/search/query?query=chickadee');
  expect(before.body.data.total).toBe(0);
  await rpc('tools/call', args, OWNER_TOKEN);
  const after = await call('/search/query?query=chickadee');
  expect(after.body.data.total).toBe(1);
}, 30_000);

test('without the secret the Worker is read-only', async () => {
  const open = startWorker(bundle, {});
  try {
    await applyMigrations(open);
    const list = await call('/snippet/list', {}, open);
    expect(list).toMatchObject({ body: { data: { total: 0 } }, status: 200 });
    const body = { description: 'x', files: [{ content: 'x', name: 'x' }] };
    const anonymous = await send('/snippet/create', { body }, open);
    expect(anonymous.status).toBe(403);
    // A token from the time when there was an owner stops working as well.
    const database = await open.getD1Database(DB_BINDING);
    await connectD1(stashStoreDefinition, database, {
      tablePrefix: db.id,
    }).tokens.insert({
      name: 'old',
      revoked: false,
      scopes: ['snippet:write'],
      secret: 'stash_old',
      userId: ownerPermit.id,
    });
    for (const token of ['x', 'stash_old']) {
      const refused = await send('/snippet/create', { body, token }, open);
      expect(refused.status).toBe(401);
    }
  } finally {
    await open.dispose();
  }
}, 30_000);
