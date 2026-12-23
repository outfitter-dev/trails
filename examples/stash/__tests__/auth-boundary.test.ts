import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tokenPreset } from '@ontrails/cli';
import type { ActionResultContext } from '@ontrails/cli';
import { createProgram } from '@ontrails/commander';
import {
  AuthError,
  PermitError,
  Result,
  run,
  ValidationError,
} from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';
import {
  deriveMcpTools,
  deriveToolName,
  MCP_TOOL_ERROR_META_KEY,
} from '@ontrails/mcp';
import type { McpToolDefinition } from '@ontrails/mcp';

import { graph } from '../src/app.js';
import {
  createStashMcpResolvePermit,
  STASH_MCP_TOKEN_ENV,
  verifyConfiguredStashMcpToken,
} from '../src/mcp-auth.js';
import { stashMcpOptions } from '../src/mcp-options.js';
import { createStashAuthAdapter } from '../src/resources/auth.js';
import { createMockDb, db } from '../src/resources/db.js';
import { createStashApp } from '../src/server.js';

const ALICE_TOKEN = 'stash_alice_dev_token';
const BOB_TOKEN = 'stash_bob_dev_token';
const STASH_DIR = fileURLToPath(new URL('..', import.meta.url));
const STASH_MCP_ENTRY = fileURLToPath(
  new URL('../src/mcp.ts', import.meta.url)
);

const isJsonRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readToolErrorName = (result: {
  readonly _meta?: unknown;
}): string | undefined => {
  const meta = result._meta;
  if (!isJsonRecord(meta)) {
    return undefined;
  }
  const errorMeta = meta[MCP_TOOL_ERROR_META_KEY];
  if (!isJsonRecord(errorMeta) || typeof errorMeta['name'] !== 'string') {
    return undefined;
  }
  return errorMeta['name'];
};

const findTrailheadTool = (
  tools: readonly McpToolDefinition[],
  trailheadId: string
): McpToolDefinition => {
  const match = tools.find(
    (candidate) => candidate.trailheadId === trailheadId
  );
  if (match === undefined) {
    throw new Error(`Expected trailhead tool "${trailheadId}"`);
  }
  return match;
};

const findNamedTool = (
  tools: readonly McpToolDefinition[],
  toolName: string
): McpToolDefinition => {
  const match = tools.find((candidate) => candidate.name === toolName);
  if (match === undefined) {
    throw new Error(`Expected MCP tool "${toolName}"`);
  }
  return match;
};

const createCustomToken = async (
  conn: ReturnType<typeof createMockDb>,
  options: {
    readonly name: string;
    readonly revoked?: boolean | undefined;
    readonly scopes: readonly string[];
    readonly secret: string;
    readonly userId?: string | undefined;
  }
): Promise<BasePermit> => {
  await conn.tokens.insert({
    name: options.name,
    revoked: options.revoked ?? false,
    scopes: [...options.scopes],
    secret: options.secret,
    userId: options.userId ?? 'usr_bob',
  });
  return {
    actors: [],
    id: options.userId ?? 'usr_bob',
    scopes: [...options.scopes],
  };
};

// ---------------------------------------------------------------------------
// token.create scope-minting boundary
// ---------------------------------------------------------------------------

describe('token.create scope-minting boundary', () => {
  test('token:manage holder cannot escalate to unheld Stash scopes', async () => {
    const conn = createMockDb();
    const tokenManagerPermit: BasePermit = {
      actors: [],
      id: 'usr_bob',
      scopes: ['token:manage'],
    };
    const beforeTokens = await conn.tokens.list();

    for (const escalatedScopes of [
      ['snippet:admin'],
      ['search:admin'],
      ['snippet:write'],
      ['snippet:interact'],
      ['token:manage', 'snippet:admin'],
    ]) {
      const outcome = await run(
        graph,
        'token.create',
        { name: 'escalated', scopes: escalatedScopes },
        { permit: tokenManagerPermit, resources: { [db.id]: conn } }
      );
      expect(outcome.isErr()).toBe(true);
      if (outcome.isErr()) {
        expect(outcome.error).toBeInstanceOf(PermitError);
      }
    }

    const afterTokens = await conn.tokens.list();
    expect(afterTokens).toHaveLength(beforeTokens.length);
  });

  test('rejects unknown, empty, and wildcard scopes with ValidationError', async () => {
    const conn = createMockDb();
    const alicePermit: BasePermit = {
      actors: [],
      id: 'usr_alice',
      scopes: [
        'snippet:write',
        'snippet:interact',
        'token:manage',
        'search:admin',
        'snippet:admin',
      ],
    };
    const beforeTokens = await conn.tokens.list();

    for (const badScopes of [
      ['super:admin'],
      [''],
      ['*'],
      ['snippet:write', 'unknown:scope'],
    ]) {
      const outcome = await run(
        graph,
        'token.create',
        { name: 'invalid-scopes', scopes: badScopes },
        { permit: alicePermit, resources: { [db.id]: conn } }
      );
      expect(outcome.isErr()).toBe(true);
      if (outcome.isErr()) {
        expect(outcome.error).toBeInstanceOf(ValidationError);
      }
    }

    const afterTokens = await conn.tokens.list();
    expect(afterTokens).toHaveLength(beforeTokens.length);
  });

  test('rejects callers without token:manage even when they hold target scopes', async () => {
    const conn = createMockDb();
    const adminWithoutManage: BasePermit = {
      actors: [],
      id: 'usr_bob',
      scopes: ['snippet:admin', 'search:admin', 'snippet:write'],
    };

    const outcome = await run(
      graph,
      'token.create',
      { name: 'no-manage', scopes: ['snippet:write'] },
      { permit: adminWithoutManage, resources: { [db.id]: conn } }
    );
    expect(outcome.isErr()).toBe(true);
    if (outcome.isErr()) {
      expect(outcome.error).toBeInstanceOf(PermitError);
    }

    const anon = await run(
      graph,
      'token.create',
      { name: 'anon', scopes: ['snippet:write'] },
      { resources: { [db.id]: conn } }
    );
    expect(anon.isErr()).toBe(true);
    if (anon.isErr()) {
      expect(anon.error).toBeInstanceOf(PermitError);
    }
  });

  test('allows minting held scopes cleanly and deduplicates requested scopes', async () => {
    const conn = createMockDb();
    const scopedManager: BasePermit = {
      actors: [],
      id: 'usr_bob',
      scopes: ['token:manage', 'snippet:write'],
    };

    const minted = await run(
      graph,
      'token.create',
      {
        name: 'scoped-ci',
        scopes: ['snippet:write', 'snippet:write', 'token:manage'],
      },
      { permit: scopedManager, resources: { [db.id]: conn } }
    );
    expect(minted.isOk()).toBe(true);
    if (minted.isOk()) {
      expect(minted.value).toMatchObject({
        scopes: ['snippet:write', 'token:manage'],
      });
    }

    const aliceAdminMint = await run(
      graph,
      'token.create',
      { name: 'alice-maint', scopes: ['snippet:admin'] },
      {
        permit: {
          actors: [],
          id: 'usr_alice',
          scopes: [
            'snippet:write',
            'snippet:interact',
            'token:manage',
            'search:admin',
            'snippet:admin',
          ],
        },
        resources: { [db.id]: conn },
      }
    );
    expect(aliceAdminMint.isOk()).toBe(true);
    if (aliceAdminMint.isOk()) {
      expect(aliceAdminMint.value).toMatchObject({ scopes: ['snippet:admin'] });
    }
  });

  test('enforces scope-minting boundary across HTTP and CLI surfaces', async () => {
    const conn = createMockDb();
    const limitedSecret = 'stash_bob_manage_only_token';
    await createCustomToken(conn, {
      name: 'bob-manage-only',
      scopes: ['token:manage', 'snippet:write'],
      secret: limitedSecret,
    });
    const app = createStashApp(conn);

    const httpEscalate = await app.request('/token/create', {
      body: JSON.stringify({
        name: 'http-escalate',
        scopes: ['snippet:admin'],
      }),
      headers: {
        Authorization: `Bearer ${limitedSecret}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    });
    expect(httpEscalate.status).toBe(403);

    const httpUnknown = await app.request('/token/create', {
      body: JSON.stringify({
        name: 'http-unknown',
        scopes: ['not:a:scope'],
      }),
      headers: {
        Authorization: `Bearer ${limitedSecret}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    });
    expect(httpUnknown.status).toBe(400);

    const httpAllowed = await app.request('/token/create', {
      body: JSON.stringify({
        name: 'http-allowed',
        scopes: ['snippet:write'],
      }),
      headers: {
        Authorization: `Bearer ${limitedSecret}`,
        'Content-Type': 'application/json',
      },
      method: 'POST',
    });
    expect(httpAllowed.status).toBe(200);

    const adapter = createStashAuthAdapter(conn);
    const cliResults: ActionResultContext[] = [];
    const program = createProgram(graph, {
      name: 'stash',
      onResult: (resultCtx) => {
        cliResults.push(resultCtx);
        return Promise.resolve();
      },
      presets: [tokenPreset()],
      resolvePermitFromToken: async ({ requestId, token }) => {
        const authed = await adapter.authenticate({
          ...(token === undefined ? {} : { bearerToken: token }),
          requestId,
          surface: 'cli',
        });
        if (authed.isErr()) {
          return Result.err(new AuthError(authed.error.message));
        }
        return authed.value === null
          ? Result.err(new AuthError('Unknown or revoked token'))
          : Result.ok(authed.value);
      },
      resources: { [db.id]: conn, auth: adapter },
    });

    await program.parseAsync([
      'node',
      'stash',
      'token',
      'create',
      '--name',
      'cli-escalate',
      '--scopes',
      'snippet:admin',
      '--token',
      limitedSecret,
    ]);
    const cliResult = cliResults[0]?.result;
    expect(cliResult?.isErr()).toBe(true);
    if (cliResult?.isErr()) {
      expect(cliResult.error).toBeInstanceOf(PermitError);
    }
  });
});

// ---------------------------------------------------------------------------
// Stash stdio MCP credential policy
// ---------------------------------------------------------------------------

describe('stash stdio MCP credential boundary', () => {
  test('verifyConfiguredStashMcpToken fails closed on empty, unknown, and revoked tokens', async () => {
    const conn = createMockDb();
    const adapter = createStashAuthAdapter(conn);

    const unset = await verifyConfiguredStashMcpToken(adapter);
    expect(unset.isOk()).toBe(true);
    if (unset.isOk()) {
      expect(unset.value).toBeNull();
    }

    for (const badEnv of ['', '   ', 'stash_nonexistent_token']) {
      const checked = await verifyConfiguredStashMcpToken(adapter, badEnv);
      expect(checked.isErr()).toBe(true);
      if (checked.isErr()) {
        expect(checked.error).toBeInstanceOf(AuthError);
      }
    }

    await createCustomToken(conn, {
      name: 'revoked-startup',
      revoked: true,
      scopes: ['snippet:admin'],
      secret: 'stash_revoked_startup_token',
      userId: 'usr_alice',
    });
    const revokedStartup = await verifyConfiguredStashMcpToken(
      adapter,
      'stash_revoked_startup_token'
    );
    expect(revokedStartup.isErr()).toBe(true);
    if (revokedStartup.isErr()) {
      expect(revokedStartup.error).toBeInstanceOf(AuthError);
    }

    const active = await verifyConfiguredStashMcpToken(adapter, ALICE_TOKEN);
    expect(active.isOk()).toBe(true);
    if (active.isOk()) {
      expect(active.value?.id).toBe('usr_alice');
    }
  });

  test('createStashMcpResolvePermit ignores _meta and fails closed on invalid credentials without falling back to envToken', async () => {
    const conn = createMockDb();
    const adapter = createStashAuthAdapter(conn);

    const anonResolver = createStashMcpResolvePermit(adapter);
    const metaAttempt = await anonResolver({
      _meta: {
        authorization: `Bearer ${ALICE_TOKEN}`,
        token: ALICE_TOKEN,
      },
    });
    expect(metaAttempt.isOk()).toBe(true);
    if (metaAttempt.isOk()) {
      expect(metaAttempt.value).toBeNull();
    }

    const configuredResolver = createStashMcpResolvePermit(adapter, {
      envToken: ALICE_TOKEN,
    });

    for (const badInput of [
      { authorization: '' },
      { authorization: 'Basic bad' },
      { authorization: 'Bearer ' },
      { authorization: 'Bearer stash_unknown_token' },
      {
        authorization: `Bearer ${ALICE_TOKEN}`,
        bearerToken: BOB_TOKEN,
      },
      { bearerToken: '' },
      { bearerToken: 'stash_unknown_token' },
    ]) {
      const rejected = await configuredResolver(badInput);
      expect(rejected.isErr()).toBe(true);
      if (rejected.isErr()) {
        expect(rejected.error).toBeInstanceOf(AuthError);
      }
    }

    const fallbackToEnv = await configuredResolver({
      _meta: { authorization: 'Bearer bogus' },
    });
    expect(fallbackToEnv.isOk()).toBe(true);
    if (fallbackToEnv.isOk()) {
      expect(fallbackToEnv.value?.id).toBe('usr_alice');
    }
  });

  test('MCP tool dispatch stays anonymous without token, authorizes with STASH_MCP_TOKEN, and revokes live', async () => {
    const conn = createMockDb();
    const adapter = createStashAuthAdapter(conn);

    const unauthDerived = deriveMcpTools(graph, {
      ...stashMcpOptions,
      resolvePermit: createStashMcpResolvePermit(adapter),
      resources: { [db.id]: conn, auth: adapter },
    });
    expect(unauthDerived.isOk()).toBe(true);
    if (unauthDerived.isErr()) {
      return;
    }

    const reconcileToolName = deriveToolName(graph.name, 'snippets.reconcile');
    const snippetsTool = findTrailheadTool(unauthDerived.value, 'snippets');
    const reconcileTool = findNamedTool(unauthDerived.value, reconcileToolName);

    const publicRead = await snippetsTool.handler(
      { input: { id: 'snip_hello' }, trail: 'snippet.get' },
      { _meta: { authorization: `Bearer ${ALICE_TOKEN}` } }
    );
    expect(publicRead.isError ?? false).toBe(false);

    const gatedWithMetaOnly = await reconcileTool.handler(
      {
        description: 'spoofed via _meta',
        forkOf: null,
        id: 'snip_hello',
        ownerId: 'usr_alice',
        version: 1,
        visibility: 'public',
      },
      { _meta: { authorization: `Bearer ${ALICE_TOKEN}` } }
    );
    expect(gatedWithMetaOnly.isError).toBe(true);
    expect(readToolErrorName(gatedWithMetaOnly)).toBe('PermitError');

    const authedDerived = deriveMcpTools(graph, {
      ...stashMcpOptions,
      resolvePermit: createStashMcpResolvePermit(adapter, {
        envToken: ALICE_TOKEN,
      }),
      resources: { [db.id]: conn, auth: adapter },
    });
    expect(authedDerived.isOk()).toBe(true);
    if (authedDerived.isErr()) {
      return;
    }

    const authedReconcile = findNamedTool(
      authedDerived.value,
      reconcileToolName
    );
    const authedAccount = findTrailheadTool(authedDerived.value, 'account');
    const authedSnippets = findTrailheadTool(authedDerived.value, 'snippets');

    const reconcileOk = await authedReconcile.handler(
      {
        description: 'reconciled over stdio',
        forkOf: null,
        id: 'snip_hello',
        ownerId: 'usr_alice',
        version: 1,
        visibility: 'public',
      },
      {}
    );
    expect(reconcileOk.isError ?? false).toBe(false);

    const revokeResult = await authedAccount.handler(
      { input: { id: 'tok_alice' }, trail: 'token.revoke' },
      {}
    );
    expect(revokeResult.isError ?? false).toBe(false);

    const afterRevokeReconcile = await authedReconcile.handler(
      {
        description: 'after revoke',
        forkOf: null,
        id: 'snip_hello',
        ownerId: 'usr_alice',
        version: 2,
        visibility: 'public',
      },
      {}
    );
    expect(afterRevokeReconcile.isError).toBe(true);
    expect(readToolErrorName(afterRevokeReconcile)).toBe('AuthError');

    const afterRevokePublic = await authedSnippets.handler(
      { input: { id: 'snip_hello' }, trail: 'snippet.get' },
      {}
    );
    expect(afterRevokePublic.isError).toBe(true);
    expect(readToolErrorName(afterRevokePublic)).toBe('AuthError');
  });

  test('src/mcp.ts startup rejects empty or invalid STASH_MCP_TOKEN fail-closed', async () => {
    for (const badToken of ['', 'stash_nonexistent_token']) {
      const child = Bun.spawn([process.execPath, 'run', STASH_MCP_ENTRY], {
        cwd: STASH_DIR,
        env: {
          ...process.env,
          [STASH_MCP_TOKEN_ENV]: badToken,
        },
        signal: AbortSignal.timeout(10_000),
        stderr: 'pipe',
        stdin: 'pipe',
        stdout: 'pipe',
      });
      const exitCode = await child.exited;
      const stdoutText = await new Response(child.stdout).text();
      const stderrText = await new Response(child.stderr).text();
      expect(exitCode).toBe(9);
      expect(stdoutText).toBe('');
      expect(stderrText).toContain(STASH_MCP_TOKEN_ENV);
    }
  });

  const buildCleanMcpEnv = (): Record<string, string> => {
    const cleanEnv: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && key !== STASH_MCP_TOKEN_ENV) {
        cleanEnv[key] = value;
      }
    }
    return cleanEnv;
  };

  const spawnStashStdioClient = (envOverrides: Record<string, string>) => {
    const child = Bun.spawn([process.execPath, 'run', STASH_MCP_ENTRY], {
      cwd: STASH_DIR,
      env: {
        ...buildCleanMcpEnv(),
        ...envOverrides,
      },
      signal: AbortSignal.timeout(10_000),
      stderr: 'pipe',
      stdin: 'pipe',
      stdout: 'pipe',
    });
    const reader = child.stdout.getReader();
    const decoder = new TextDecoder();
    let pending = '';

    const send = (message: Record<string, unknown>) => {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    };

    const receive = async (): Promise<Record<string, unknown>> => {
      while (!pending.includes('\n')) {
        const chunk = await reader.read();
        if (chunk.done) {
          throw new Error(
            'stash MCP subprocess exited before sending response'
          );
        }
        pending += decoder.decode(chunk.value, { stream: true });
      }
      const boundary = pending.indexOf('\n');
      const line = pending.slice(0, boundary);
      pending = pending.slice(boundary + 1);
      const parsed: unknown = JSON.parse(line);
      if (!isJsonRecord(parsed)) {
        throw new Error(`Expected JSON-RPC object line, received: ${line}`);
      }
      return parsed;
    };

    const initialize = async () => {
      send({
        id: 1,
        method: 'initialize',
        params: {
          capabilities: {},
          clientInfo: { name: 'stash-stdio-auth-test', version: '1.0.0' },
          protocolVersion: '2026-07-28',
        },
      });
      const initResponse = await receive();
      expect(initResponse['id']).toBe(1);
      send({ method: 'notifications/initialized' });
    };

    return { child, initialize, receive, send };
  };

  test('src/mcp.ts stdio JSON-RPC requires STASH_MCP_TOKEN for permit-gated tools, ignores _meta, and enforces mid-session revocation', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'stash-mcp-auth-'));
    const derivedToolsResult = deriveMcpTools(graph, stashMcpOptions);
    if (derivedToolsResult.isErr()) {
      throw derivedToolsResult.error;
    }
    const snippetsToolName = findTrailheadTool(
      derivedToolsResult.value,
      'snippets'
    ).name;
    const accountToolName = findTrailheadTool(
      derivedToolsResult.value,
      'account'
    ).name;
    const reconcileToolName = deriveToolName(graph.name, 'snippets.reconcile');

    try {
      const anonClient = spawnStashStdioClient({
        STASH_DB_PATH: join(tempDir, 'anon.db'),
      });
      try {
        await anonClient.initialize();

        anonClient.send({
          id: 2,
          method: 'tools/call',
          params: {
            arguments: { input: { id: 'snip_hello' }, trail: 'snippet.get' },
            name: snippetsToolName,
          },
        });
        const anonRead = await anonClient.receive();
        const anonReadResult = anonRead['result'];
        expect(isJsonRecord(anonReadResult)).toBe(true);
        if (isJsonRecord(anonReadResult)) {
          expect(anonReadResult['isError'] ?? false).toBe(false);
        }

        anonClient.send({
          id: 3,
          method: 'tools/call',
          params: {
            _meta: { authorization: `Bearer ${ALICE_TOKEN}` },
            arguments: {
              description: 'spoofed via _meta',
              forkOf: null,
              id: 'snip_hello',
              ownerId: 'usr_alice',
              version: 1,
              visibility: 'public',
            },
            name: reconcileToolName,
          },
        });
        const metaReconcile = await anonClient.receive();
        const metaResult = metaReconcile['result'];
        expect(isJsonRecord(metaResult)).toBe(true);
        if (isJsonRecord(metaResult)) {
          expect(metaResult['isError']).toBe(true);
          expect(readToolErrorName(metaResult)).toBe('PermitError');
        }
      } finally {
        anonClient.child.kill();
        await anonClient.child.exited;
      }

      const authedClient = spawnStashStdioClient({
        STASH_DB_PATH: join(tempDir, 'authed.db'),
        [STASH_MCP_TOKEN_ENV]: ALICE_TOKEN,
      });
      try {
        await authedClient.initialize();

        authedClient.send({
          id: 2,
          method: 'tools/call',
          params: {
            arguments: {
              description: 'reconciled via STASH_MCP_TOKEN',
              forkOf: null,
              id: 'snip_hello',
              ownerId: 'usr_alice',
              version: 1,
              visibility: 'public',
            },
            name: reconcileToolName,
          },
        });
        const authedReconcile = await authedClient.receive();
        const authedResult = authedReconcile['result'];
        expect(isJsonRecord(authedResult)).toBe(true);
        if (isJsonRecord(authedResult)) {
          expect(authedResult['isError'] ?? false).toBe(false);
        }

        authedClient.send({
          id: 3,
          method: 'tools/call',
          params: {
            arguments: { input: { id: 'tok_alice' }, trail: 'token.revoke' },
            name: accountToolName,
          },
        });
        const revokeResp = await authedClient.receive();
        const revokeResult = revokeResp['result'];
        expect(isJsonRecord(revokeResult)).toBe(true);
        if (isJsonRecord(revokeResult)) {
          expect(revokeResult['isError'] ?? false).toBe(false);
        }

        authedClient.send({
          id: 4,
          method: 'tools/call',
          params: {
            arguments: {
              description: 'should fail closed after revoke',
              forkOf: null,
              id: 'snip_hello',
              ownerId: 'usr_alice',
              version: 2,
              visibility: 'public',
            },
            name: reconcileToolName,
          },
        });
        const postRevoke = await authedClient.receive();
        const postRevokeResult = postRevoke['result'];
        expect(isJsonRecord(postRevokeResult)).toBe(true);
        if (isJsonRecord(postRevokeResult)) {
          expect(postRevokeResult['isError']).toBe(true);
          expect(readToolErrorName(postRevokeResult)).toBe('AuthError');
        }
      } finally {
        authedClient.child.kill();
        await authedClient.child.exited;
      }
    } finally {
      rmSync(tempDir, { force: true, recursive: true });
    }
  }, 20_000);

  test('minted STASH_MCP_TOKEN and revocations persist across persistent STASH_DB_PATH restarts', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'stash-mcp-persist-'));
    const persistedDbPath = join(tempDir, 'persisted.db');
    const derivedToolsResult = deriveMcpTools(graph, stashMcpOptions);
    if (derivedToolsResult.isErr()) {
      throw derivedToolsResult.error;
    }
    const snippetsToolName = findTrailheadTool(
      derivedToolsResult.value,
      'snippets'
    ).name;
    const accountToolName = findTrailheadTool(
      derivedToolsResult.value,
      'account'
    ).name;
    const reconcileToolName = deriveToolName(graph.name, 'snippets.reconcile');

    try {
      let mintedSecret = '';
      const firstLaunch = spawnStashStdioClient({
        STASH_DB_PATH: persistedDbPath,
        [STASH_MCP_TOKEN_ENV]: ALICE_TOKEN,
      });
      try {
        await firstLaunch.initialize();

        firstLaunch.send({
          id: 2,
          method: 'tools/call',
          params: {
            arguments: {
              input: { name: 'stdio-restart', scopes: ['snippet:write'] },
              trail: 'token.create',
            },
            name: accountToolName,
          },
        });
        const createResp = await firstLaunch.receive();
        const createResult = createResp['result'];
        expect(isJsonRecord(createResult)).toBe(true);
        if (isJsonRecord(createResult)) {
          expect(createResult['isError'] ?? false).toBe(false);
          const structured = createResult['structuredContent'];
          expect(isJsonRecord(structured)).toBe(true);
          if (isJsonRecord(structured) && isJsonRecord(structured['output'])) {
            const { secret } = structured['output'];
            expect(typeof secret).toBe('string');
            if (typeof secret === 'string') {
              mintedSecret = secret;
            }
          }
        }
        expect(mintedSecret.startsWith('stash_tok_')).toBe(true);

        firstLaunch.send({
          id: 3,
          method: 'tools/call',
          params: {
            arguments: { input: { id: 'tok_alice' }, trail: 'token.revoke' },
            name: accountToolName,
          },
        });
        const revokeResp = await firstLaunch.receive();
        const revokeResult = revokeResp['result'];
        expect(isJsonRecord(revokeResult)).toBe(true);
        if (isJsonRecord(revokeResult)) {
          expect(revokeResult['isError'] ?? false).toBe(false);
        }
      } finally {
        firstLaunch.child.kill();
        await firstLaunch.child.exited;
      }

      const secondLaunch = spawnStashStdioClient({
        STASH_DB_PATH: persistedDbPath,
        [STASH_MCP_TOKEN_ENV]: mintedSecret,
      });
      try {
        await secondLaunch.initialize();

        secondLaunch.send({
          id: 2,
          method: 'tools/call',
          params: {
            arguments: {
              input: {
                description: 'created after stdio restart with minted token',
                files: [
                  {
                    content: 'export const persisted = true;\n',
                    language: 'typescript',
                    name: 'persisted.ts',
                  },
                ],
                visibility: 'public',
              },
              trail: 'snippet.create',
            },
            name: snippetsToolName,
          },
        });
        const createSnippetResp = await secondLaunch.receive();
        const createSnippetResult = createSnippetResp['result'];
        expect(isJsonRecord(createSnippetResult)).toBe(true);
        if (isJsonRecord(createSnippetResult)) {
          expect(createSnippetResult['isError'] ?? false).toBe(false);
        }

        secondLaunch.send({
          id: 3,
          method: 'tools/call',
          params: {
            arguments: {
              description: 'unheld admin scope must still reject after restart',
              forkOf: null,
              id: 'snip_hello',
              ownerId: 'usr_alice',
              version: 1,
              visibility: 'public',
            },
            name: reconcileToolName,
          },
        });
        const reconcileResp = await secondLaunch.receive();
        const reconcileResult = reconcileResp['result'];
        expect(isJsonRecord(reconcileResult)).toBe(true);
        if (isJsonRecord(reconcileResult)) {
          expect(reconcileResult['isError']).toBe(true);
          expect(readToolErrorName(reconcileResult)).toBe('PermitError');
        }
      } finally {
        secondLaunch.child.kill();
        await secondLaunch.child.exited;
      }

      const revokedRestart = Bun.spawn(
        [process.execPath, 'run', STASH_MCP_ENTRY],
        {
          cwd: STASH_DIR,
          env: {
            ...buildCleanMcpEnv(),
            STASH_DB_PATH: persistedDbPath,
            [STASH_MCP_TOKEN_ENV]: ALICE_TOKEN,
          },
          signal: AbortSignal.timeout(10_000),
          stderr: 'pipe',
          stdin: 'pipe',
          stdout: 'pipe',
        }
      );
      const exitCode = await revokedRestart.exited;
      const stdoutText = await new Response(revokedRestart.stdout).text();
      const stderrText = await new Response(revokedRestart.stderr).text();
      expect(exitCode).toBe(9);
      expect(stdoutText).toBe('');
      expect(stderrText).toContain(STASH_MCP_TOKEN_ENV);

      const zeroBytePath = join(tempDir, 'zero.db');
      writeFileSync(zeroBytePath, '');
      const zeroCreated = await db.create({
        config: undefined,
        cwd: STASH_DIR,
        env: { STASH_DB_PATH: zeroBytePath },
        workspaceRoot: STASH_DIR,
      });
      expect(zeroCreated.isOk()).toBe(true);
      if (zeroCreated.isOk()) {
        const seededUsers = await zeroCreated.value.users.list();
        expect(seededUsers.length).toBeGreaterThan(0);
        db.dispose?.(zeroCreated.value);
      }

      const corruptPath = join(tempDir, 'corrupt.db');
      writeFileSync(corruptPath, 'not-a-sqlite-database');
      const corruptCreated = await db.create({
        config: undefined,
        cwd: STASH_DIR,
        env: { STASH_DB_PATH: corruptPath },
        workspaceRoot: STASH_DIR,
      });
      expect(corruptCreated.isErr()).toBe(true);
    } finally {
      rmSync(tempDir, { force: true, recursive: true });
    }
  }, 20_000);
});
