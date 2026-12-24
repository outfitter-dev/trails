import { beforeEach, describe, expect, test } from 'bun:test';

import {
  ConflictError,
  resource,
  Result,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import { createFetchHandler, HTTP_DRY_RUN_HEADER } from '@ontrails/http';
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  TRAILS_LOCK_SCHEMA_VERSION,
} from '@ontrails/topography';
import { z } from 'zod';

import { deriveRemoteCliCommands } from '../cli.js';
import { deriveClientContract } from '../generate.js';
import { createClient, fetchTransport, webSocketTransport } from '../index.js';

const saved: string[] = [];
const requested: string[] = [];

beforeEach(() => {
  saved.length = 0;
  requested.length = 0;
});

const notes = resource<{ readonly add: (note: string) => void }>('notes', {
  create: () =>
    Result.ok({
      add: (note) => {
        saved.push(note);
      },
    }),
  dryRun: () => Result.ok({ instance: { add: () => saved.length } }),
  mock: () => ({ add: () => saved.length }),
});

const input = z.object({ note: z.string() });
const output = z.object({ added: z.string() });

const add = trail('note.add', {
  implementation: ({ note }, ctx) => {
    notes.from(ctx).add(note);
    return note === 'broken'
      ? Result.err(new ValidationError('broken note'))
      : Result.ok({ added: note });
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
    return Result.ok({ added: note });
  },
  input,
  intent: 'write',
  output,
  permit: 'public',
});

const app = topo('notes-app', { add, notes, send });
const topoGraph = deriveTopoGraph(app);
const contract = deriveClientContract({
  scope: { app: 'notes-app' },
  summary: { entities: 0, resources: 1, signals: 0, trails: 2 },
  topoGraph,
  topoGraphHash: deriveTopoGraphHash(topoGraph),
  version: TRAILS_LOCK_SCHEMA_VERSION,
}).unwrap();

const handler = createFetchHandler(app);
const transport = fetchTransport({
  baseUrl: 'https://notes.test',
  fetch: (url, init) => {
    requested.push(`${url.pathname}${url.search}`);
    return handler(new Request(url, init));
  },
});

/** A server from before dry run: it ignores the parameter and writes. */
const olderTransport = fetchTransport({
  baseUrl: 'https://notes.test',
  fetch: async (url, init) => {
    url.searchParams.delete('dryRun');
    const response = await handler(new Request(url, init));
    response.headers.delete(HTTP_DRY_RUN_HEADER);
    return response;
  },
});

const errorOf = (result: Result<unknown, Error> | undefined) => {
  if (!result?.isErr()) {
    throw new Error('Expected an error');
  }
  return result.error;
};

describe('typed client dry run', () => {
  test('the contract marks only the writes that support it', () => {
    expect(contract.trails['note.add']?.dryRun).toBe(true);
    expect(contract.trails['note.send']?.dryRun).toBeUndefined();
  });

  test('asks the server and changes nothing', async () => {
    const client = createClient({ contract, transport });
    const preview = await client.call(
      'note.add',
      { note: 'one' },
      { dryRun: true }
    );
    expect(preview.unwrap()).toEqual({ added: 'one' });
    expect(saved).toEqual([]);
    const live = await client.call('note.add', { note: 'two' });
    expect(live.isOk()).toBe(true);
    expect(saved).toEqual(['two']);
    expect(requested).toEqual(['/note/add?dryRun=true', '/note/add']);
  });

  test('refuses before sending when the lock or transport cannot do it', async () => {
    const unsupported = await createClient({ contract, transport }).call(
      'note.send',
      { note: 'one' },
      { dryRun: true }
    );
    const overRpc = await createClient({
      contract,
      transport: webSocketTransport({ url: 'wss://notes.test/rpc' }),
    }).call('note.add', { note: 'one' }, { dryRun: true });
    for (const result of [unsupported, overRpc]) {
      expect(errorOf(result)).toBeInstanceOf(ValidationError);
      expect(errorOf(result)).toMatchObject({
        context: { code: 'dry_run_unsupported' },
      });
    }
    expect(requested).toEqual([]);
    expect(saved).toEqual([]);
  });

  test.each(['one', 'broken'])(
    'says the write may have happened without evidence (%s)',
    async (note) => {
      const result = await createClient({
        contract,
        transport: olderTransport,
      }).call('note.add', { note }, { dryRun: true });
      const error = errorOf(result);
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.message).toContain('the write may have happened');
      expect(error).toMatchObject({
        context: { reason: 'dry_run_unconfirmed' },
        retryable: false,
      });
      expect(saved).toEqual([note]);
    }
  );

  test('says the same when the reply is lost', async () => {
    const lost = fetchTransport({
      baseUrl: 'https://notes.test',
      fetch: async (url, init) => {
        await handler(new Request(url, init));
        throw new TypeError('socket closed');
      },
    });
    const client = createClient({ contract, transport: lost });
    const preview = errorOf(
      await client.call('note.add', { note: 'one' }, { dryRun: true })
    );
    expect(preview).toBeInstanceOf(ConflictError);
    expect(preview).toMatchObject({
      context: { reason: 'dry_run_unconfirmed' },
      retryable: false,
    });
    const live = errorOf(await client.call('note.add', { note: 'two' }));
    expect(live).toMatchObject({ retryable: true });
  });

  test('the WebSocket transport refuses it when called directly', async () => {
    let sockets = 0;
    const direct = webSocketTransport({
      createSocket: () => {
        sockets += 1;
        throw new Error('no socket');
      },
      url: 'wss://notes.test/rpc',
    });
    const entry = contract.trails['note.add'];
    if (entry === undefined) {
      throw new Error('Expected note.add');
    }
    const result = await direct.call({
      dryRun: true,
      input: { note: 'one' },
      trail: entry,
    });
    expect(errorOf(result)).toMatchObject({
      context: { code: 'dry_run_unsupported' },
    });
    expect(sockets).toBe(0);
  });

  test('a confirmed failure keeps its own error', async () => {
    const result = await createClient({ contract, transport }).call(
      'note.add',
      { note: 'broken' },
      { dryRun: true }
    );
    expect(errorOf(result)).toBeInstanceOf(ValidationError);
    expect(saved).toEqual([]);
  });
});

describe('remote CLI dry run', () => {
  const command = (id: 'note.add' | 'note.send', over = transport) => {
    const [found] = deriveRemoteCliCommands({
      contract,
      include: [id],
      transport: over,
    }).unwrap();
    if (!found) {
      throw new Error(`Expected ${id}`);
    }
    return found;
  };
  const flags = (...args: Parameters<typeof command>) =>
    command(...args).flags.map(({ name }) => name);

  test('offers --dry-run only where the lock and transport support it', () => {
    expect(flags('note.add')).toContain('dry-run');
    expect(flags('note.send')).not.toContain('dry-run');
    expect(
      flags('note.add', webSocketTransport({ url: 'wss://notes.test/rpc' }))
    ).not.toContain('dry-run');
  });

  test.each(['dry-run', 'dryRun'])('%s previews remotely', async (flag) => {
    const result = await command('note.add').execute(
      { note: 'one' },
      { [flag]: true }
    );
    expect(result.unwrap()).toEqual({ added: 'one' });
    expect(requested).toEqual(['/note/add?dryRun=true']);
    expect(saved).toEqual([]);
  });

  test('reports an unconfirmed dry run', async () => {
    const result = await command('note.add', olderTransport).execute(
      { note: 'one' },
      { 'dry-run': true }
    );
    expect(errorOf(result)).toBeInstanceOf(ConflictError);
  });
});
