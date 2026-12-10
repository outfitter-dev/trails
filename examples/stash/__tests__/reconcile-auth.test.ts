import { describe, expect, test } from 'bun:test';

import { createProgram } from '@ontrails/commander';
import { tokenPreset } from '@ontrails/cli';
import {
  AuthError,
  ConflictError,
  NotFoundError,
  PermissionError,
  PermitError,
  Result,
  RetryExhaustedError,
  run,
} from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';
import { deriveMcpTools, MCP_TOOL_ERROR_META_KEY } from '@ontrails/mcp';

import { graph } from '../src/app.js';
import { stashMcpOptions } from '../src/mcp-options.js';
import { createStashAuthAdapter } from '../src/resources/auth.js';
import type { StashConnection } from '../src/resources/db.js';
import { db } from '../src/resources/db.js';
import { createStashApp } from '../src/server.js';

const ALICE_TOKEN = 'stash_alice_dev_token';
const ALICE_SPARE_TOKEN = 'stash_alice_spare_token';
const BOB_TOKEN = 'stash_bob_dev_token';
const BOB_ADMIN_TOKEN = 'stash_bob_admin_test_token';

const ALICE_ADMIN_PERMIT: BasePermit = {
  actors: [],
  id: 'usr_alice',
  scopes: ['snippet:admin'],
};

const BOB_ADMIN_PERMIT: BasePermit = {
  actors: [],
  id: 'usr_bob',
  scopes: ['snippet:admin'],
};

const BOB_WRITER_PERMIT: BasePermit = {
  actors: [],
  id: 'usr_bob',
  scopes: ['snippet:write', 'snippet:interact'],
};

interface ReconcilePayload {
  readonly description: string;
  readonly forkOf: string | null;
  readonly id?: string;
  readonly ownerId: string;
  readonly version: number;
  readonly visibility: 'public' | 'secret';
}

const createStashTestDb = async (): Promise<StashConnection> => {
  if (db.mock === undefined) {
    throw new Error('Expected db.mock() to be defined');
  }
  return await db.mock();
};

const seedBobAdminToken = async (conn: StashConnection): Promise<void> => {
  await conn.tokens.upsert({
    createdAt: '2026-07-06T00:00:00.000Z',
    id: 'tok_bob_admin_test',
    name: 'bob-admin-test',
    revoked: false,
    scopes: ['snippet:admin'],
    secret: BOB_ADMIN_TOKEN,
    userId: 'usr_bob',
  });
};

const readRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : undefined;

const readHttpErrorName = async (
  res: Response
): Promise<string | undefined> => {
  const parsed = readRecord(await res.json());
  const errObj = readRecord(parsed?.['error']);
  if (typeof errObj?.['name'] === 'string') {
    return errObj['name'];
  }
  return typeof errObj?.['code'] === 'string' ? errObj['code'] : undefined;
};

const readMcpErrorName = (result: {
  readonly _meta?: Record<string, unknown> | undefined;
}): string | undefined => {
  const errObj = readRecord(result._meta?.[MCP_TOOL_ERROR_META_KEY]);
  return typeof errObj?.['name'] === 'string' ? errObj['name'] : undefined;
};

const setupSurfaceHarness = async () => {
  const conn = await createStashTestDb();
  await seedBobAdminToken(conn);
  const adapter = createStashAuthAdapter(conn);
  const app = createStashApp(conn);

  const resolvePermit = async (input: {
    readonly bearerToken?: string | undefined;
  }) => {
    const authed = await adapter.authenticate({
      ...(input.bearerToken === undefined
        ? {}
        : { bearerToken: input.bearerToken }),
      requestId: 'stash-mcp-test',
      surface: 'mcp',
    });
    if (authed.isErr()) {
      return Result.err(new AuthError(authed.error.message));
    }
    return Result.ok(authed.value);
  };

  const mcpTools = deriveMcpTools(graph, {
    ...stashMcpOptions,
    credentialPosture: 'network',
    resolvePermit,
    resources: { [db.id]: conn, auth: adapter },
  }).unwrap();
  const reconcileTool = mcpTools.find(
    (tool) => tool.trailId === 'snippets.reconcile'
  );
  if (reconcileTool === undefined) {
    throw new Error('Expected snippets.reconcile MCP tool to be derived');
  }

  const runCli = async (argv: readonly string[]) => {
    let outcome:
      | {
          readonly ok: boolean;
          readonly error?: Error;
          readonly value?: unknown;
        }
      | undefined;

    const program = createProgram(graph, {
      onResult: ({ result }) => {
        if (result.isErr()) {
          outcome = { error: result.error, ok: false };
          return Promise.resolve();
        }
        outcome = { ok: true, value: result.value };
        return Promise.resolve();
      },
      presets: [tokenPreset()],
      resolvePermitFromToken: async ({ token }) => {
        const authed = await adapter.authenticate({
          bearerToken: token,
          requestId: 'stash-cli-test',
          surface: 'cli',
        });
        if (authed.isErr()) {
          return Result.err(new AuthError(authed.error.message));
        }
        if (authed.value === null) {
          return Result.err(new AuthError('Unknown or revoked token'));
        }
        return Result.ok(authed.value);
      },
      resources: { [db.id]: conn, auth: adapter },
    });

    program.exitOverride();
    await program.parseAsync(['node', 'stash', ...argv], { from: 'node' });
    if (outcome === undefined) {
      throw new Error('CLI did not produce a trail result');
    }
    return outcome;
  };

  const assertRejectedAcrossSurfaces = async (opts: {
    readonly errorClass: abstract new (...args: never[]) => Error;
    readonly errorName: string;
    readonly httpStatus: number;
    readonly payload: ReconcilePayload;
    readonly permit?: BasePermit;
    readonly token?: string;
  }) => {
    const headless = await run(graph, 'snippets.reconcile', opts.payload, {
      ...(opts.permit === undefined ? {} : { ctx: { permit: opts.permit } }),
      resources: { [db.id]: conn },
    });
    expect(headless.isErr() && headless.error).toBeInstanceOf(opts.errorClass);

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(opts.token === undefined
        ? {}
        : { authorization: `Bearer ${opts.token}` }),
    };
    const httpResp = await app.request('/snippets/reconcile', {
      body: JSON.stringify(opts.payload),
      headers,
      method: 'POST',
    });
    expect(httpResp.status).toBe(opts.httpStatus);
    expect(await readHttpErrorName(httpResp)).toBe(opts.errorName);

    const mcpResp = await reconcileTool.handler(
      { ...opts.payload },
      opts.token === undefined ? {} : { authorization: `Bearer ${opts.token}` }
    );
    expect(mcpResp.isError).toBe(true);
    expect(readMcpErrorName(mcpResp)).toBe(opts.errorName);

    const cliResp = await runCli([
      'snippets',
      'reconcile',
      ...(opts.token === undefined ? [] : ['--token', opts.token]),
      '--input-json',
      JSON.stringify(opts.payload),
    ]);
    expect(cliResp.ok).toBe(false);
    expect(cliResp.error).toBeInstanceOf(opts.errorClass);

    return { mcpResp };
  };

  return {
    app,
    assertRejectedAcrossSurfaces,
    conn,
    reconcileTool,
    runCli,
  };
};

describe('TRL-1605: restrict Stash snippet reconciliation to authorized maintenance', () => {
  test('anonymous callers and revoked tokens are rejected across all surfaces without mutating rows', async () => {
    const { assertRejectedAcrossSurfaces, conn, reconcileTool, runCli } =
      await setupSurfaceHarness();
    const initialHello = await conn.snippets.get('snip_hello');
    const initialSecret = await conn.snippets.get('snip_secret');

    const payload: ReconcilePayload = {
      description: 'Tampered via anonymous reconcile',
      forkOf: null,
      id: 'snip_secret',
      ownerId: 'usr_alice',
      version: 1,
      visibility: 'public',
    };

    await assertRejectedAcrossSurfaces({
      errorClass: PermitError,
      errorName: 'PermitError',
      httpStatus: 403,
      payload,
    });

    const cliInvalid = await runCli([
      'snippets',
      'reconcile',
      '--token',
      'stash_revoked_or_unknown',
      '--input-json',
      JSON.stringify(payload),
    ]);
    expect(cliInvalid.ok).toBe(false);
    expect(cliInvalid.error).toBeInstanceOf(AuthError);

    const mcpInvalid = await reconcileTool.handler(
      { ...payload },
      { authorization: 'Bearer stash_revoked_or_unknown' }
    );
    expect(mcpInvalid.isError).toBe(true);
    expect(readMcpErrorName(mcpInvalid)).toBe('PermitError');

    expect(await conn.snippets.get('snip_hello')).toEqual(initialHello);
    expect(await conn.snippets.get('snip_secret')).toEqual(initialSecret);
  });

  test('non-maintenance tokens (bob and owner write-only spare) fail with PermitError across all surfaces', async () => {
    const { assertRejectedAcrossSurfaces, conn } = await setupSurfaceHarness();
    const initialSecret = await conn.snippets.get('snip_secret');

    const payload: ReconcilePayload = {
      description: 'Attempt without snippet:admin',
      forkOf: null,
      id: 'snip_secret',
      ownerId: 'usr_alice',
      version: 1,
      visibility: 'public',
    };

    await assertRejectedAcrossSurfaces({
      errorClass: PermitError,
      errorName: 'PermitError',
      httpStatus: 403,
      payload,
      permit: BOB_WRITER_PERMIT,
      token: BOB_TOKEN,
    });

    await assertRejectedAcrossSurfaces({
      errorClass: PermitError,
      errorName: 'PermitError',
      httpStatus: 403,
      payload,
      permit: { actors: [], id: 'usr_alice', scopes: ['snippet:write'] },
      token: ALICE_SPARE_TOKEN,
    });

    expect(await conn.snippets.get('snip_secret')).toEqual(initialSecret);
  });

  test('non-owner with snippet:admin receives NotFoundError on secret snippets and PermissionError on public or forged ownerId', async () => {
    const { assertRejectedAcrossSurfaces, conn, reconcileTool } =
      await setupSurfaceHarness();
    const initialSecret = await conn.snippets.get('snip_secret');
    const initialHello = await conn.snippets.get('snip_hello');

    const secretTargetPayload: ReconcilePayload = {
      description: 'Attempt to read or hijack secret snippet',
      forkOf: null,
      id: 'snip_secret',
      ownerId: 'usr_bob',
      version: 1,
      visibility: 'public',
    };

    const { mcpResp: secretMcp } = await assertRejectedAcrossSurfaces({
      errorClass: NotFoundError,
      errorName: 'NotFoundError',
      httpStatus: 404,
      payload: secretTargetPayload,
      permit: BOB_ADMIN_PERMIT,
      token: BOB_ADMIN_TOKEN,
    });

    const missingMcp = await reconcileTool.handler(
      { ...secretTargetPayload, id: 'snip_nonexistent' },
      { authorization: `Bearer ${BOB_ADMIN_TOKEN}` }
    );
    expect(readMcpErrorName(missingMcp)).toBe('NotFoundError');
    expect(missingMcp.content).toEqual([
      { text: 'Snippet "snip_nonexistent" not found', type: 'text' },
    ]);
    expect(secretMcp.content).toEqual([
      { text: 'Snippet "snip_secret" not found', type: 'text' },
    ]);

    await assertRejectedAcrossSurfaces({
      errorClass: PermissionError,
      errorName: 'PermissionError',
      httpStatus: 403,
      payload: {
        description: 'Attempt to overwrite another user public snippet',
        forkOf: null,
        id: 'snip_hello',
        ownerId: 'usr_alice',
        version: 1,
        visibility: 'public',
      },
      permit: BOB_ADMIN_PERMIT,
      token: BOB_ADMIN_TOKEN,
    });

    const forgedRes = await run(
      graph,
      'snippets.reconcile',
      {
        description: 'Attempt to insert row owned by alice',
        forkOf: null,
        ownerId: 'usr_alice',
        version: 1,
        visibility: 'public',
      },
      {
        ctx: { permit: BOB_ADMIN_PERMIT },
        resources: { [db.id]: conn },
      }
    );
    expect(forgedRes.isErr() && forgedRes.error).toBeInstanceOf(
      PermissionError
    );
    const allSnippets = await conn.snippets.list();
    expect(
      allSnippets.every(
        (row) => row.description !== 'Attempt to insert row owned by alice'
      )
    ).toBe(true);

    expect(await conn.snippets.get('snip_secret')).toEqual(initialSecret);
    expect(await conn.snippets.get('snip_hello')).toEqual(initialHello);
  });

  test('detour conflict recovery re-enforces authorization before reading or modifying a row', async () => {
    const conn = await createStashTestDb();
    const secretRow = await conn.snippets.get('snip_secret');
    if (secretRow === null) {
      throw new Error('Expected seeded snip_secret');
    }

    let getCalls = 0;
    const racedConn: StashConnection = {
      ...conn,
      snippets: {
        ...conn.snippets,
        get: async (id) => {
          getCalls += 1;
          if (id === 'snip_secret' && getCalls === 1) {
            return {
              ...secretRow,
              ownerId: 'usr_bob',
              visibility: 'public',
            };
          }
          return await conn.snippets.get(id);
        },
        upsert: () => {
          throw new ConflictError('Simulated concurrent conflict on upsert');
        },
      },
    };

    const result = await run(
      graph,
      'snippets.reconcile',
      {
        description: 'Race attack attempting detour read/merge leak',
        forkOf: null,
        id: 'snip_secret',
        ownerId: 'usr_bob',
        version: 1,
        visibility: 'public',
      },
      {
        ctx: { permit: BOB_ADMIN_PERMIT },
        resources: { [db.id]: racedConn },
      }
    );

    expect(result.isErr() && result.error).toBeInstanceOf(NotFoundError);
    expect(await conn.snippets.get('snip_secret')).toEqual(secretRow);
  });

  test('authorized maintenance succeeds across surfaces and preserves ConflictError retry & exhaustion', async () => {
    const { app, conn, reconcileTool, runCli } = await setupSurfaceHarness();

    const httpRes = await app.request('/snippets/reconcile', {
      body: JSON.stringify({
        description: 'Reconciled over HTTP by Alice',
        forkOf: null,
        id: 'snip_hello',
        ownerId: 'usr_alice',
        version: 1,
        visibility: 'public',
      }),
      headers: {
        authorization: `Bearer ${ALICE_TOKEN}`,
        'content-type': 'application/json',
      },
      method: 'POST',
    });
    expect(httpRes.status).toBe(200);
    const afterHttp = await conn.snippets.get('snip_hello');
    expect(afterHttp?.description).toBe('Reconciled over HTTP by Alice');

    const mcpRes = await reconcileTool.handler(
      {
        description: 'Reconciled over MCP by Alice',
        forkOf: null,
        id: 'snip_secret',
        ownerId: 'usr_alice',
        version: 1,
        visibility: 'secret',
      },
      { authorization: `Bearer ${ALICE_TOKEN}` }
    );
    expect(mcpRes.isError).toBeFalsy();
    const afterMcp = await conn.snippets.get('snip_secret');
    expect(afterMcp?.description).toBe('Reconciled over MCP by Alice');

    const cliRes = await runCli([
      'snippets',
      'reconcile',
      '--token',
      ALICE_TOKEN,
      '--input-json',
      JSON.stringify({
        description: 'Reconciled over CLI by Alice',
        forkOf: null,
        id: 'snip_scratch',
        ownerId: 'usr_alice',
        version: 1,
        visibility: 'public',
      }),
    ]);
    expect(cliRes.ok).toBe(true);
    const afterCli = await conn.snippets.get('snip_scratch');
    expect(afterCli?.description).toBe('Reconciled over CLI by Alice');

    let conflictAttempts = 0;
    const flakyConn: StashConnection = {
      ...conn,
      snippets: {
        ...conn.snippets,
        upsert: async (input) => {
          conflictAttempts += 1;
          if (conflictAttempts === 1) {
            throw new ConflictError('Version conflict on first write');
          }
          return await conn.snippets.upsert(input);
        },
      },
    };

    const currentHello = await conn.snippets.get('snip_hello');
    const recovered = await run(
      graph,
      'snippets.reconcile',
      {
        description: 'Recovered after version conflict',
        forkOf: null,
        id: 'snip_hello',
        ownerId: 'usr_alice',
        version: currentHello?.version ?? 1,
        visibility: 'public',
      },
      {
        ctx: { permit: ALICE_ADMIN_PERMIT },
        resources: { [db.id]: flakyConn },
      }
    );
    expect(recovered.isOk()).toBe(true);
    expect(conflictAttempts).toBe(2);
    const afterRecovery = await conn.snippets.get('snip_hello');
    expect(afterRecovery?.description).toBe('Recovered after version conflict');

    const stubbornConn: StashConnection = {
      ...conn,
      snippets: {
        ...conn.snippets,
        upsert: () => {
          throw new ConflictError('Persistent conflict');
        },
      },
    };

    const exhausted = await run(
      graph,
      'snippets.reconcile',
      {
        description: 'Will exhaust conflict retry',
        forkOf: null,
        id: 'snip_hello',
        ownerId: 'usr_alice',
        version: 1,
        visibility: 'public',
      },
      {
        ctx: { permit: ALICE_ADMIN_PERMIT },
        resources: { [db.id]: stubbornConn },
      }
    );
    expect(exhausted.isErr()).toBe(true);
    if (exhausted.isErr()) {
      expect(exhausted.error).toBeInstanceOf(RetryExhaustedError);
      if (exhausted.error instanceof RetryExhaustedError) {
        expect(exhausted.error.cause).toBeInstanceOf(ConflictError);
      }
    }
  });
});
