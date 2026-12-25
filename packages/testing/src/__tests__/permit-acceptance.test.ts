/**
 * The permit acceptance matrix, run against every surface.
 *
 * Each case states what a surface does with one kind of candidate; the drivers
 * below only translate "a caller presented this" into that surface's own
 * input. A surface that answers differently from its peers fails here.
 *
 * @see docs/adr/0056-permits-as-oauth-resource-server.md
 */
import { describe, expect, test } from 'bun:test';

import {
  deriveCliCommands,
  devPermitPreset,
  permitPreset,
  tokenPreset,
} from '@ontrails/cli';
import {
  AuthError,
  createTrailContext,
  isTrailsError,
  resource,
  Result,
  topo,
  trail,
} from '@ontrails/core';
import type { BasePermit, Topo, TrailContextInit } from '@ontrails/core';
import { deriveHttpRoutes } from '@ontrails/http';
import { createFetchHandler as createHttpHandler } from '@ontrails/http/fetch';
import { deriveMcpTools } from '@ontrails/mcp';
import { createFetchHandler as createMcpHandler } from '@ontrails/mcp/fetch';
import { surface as serveRpc } from '@ontrails/rpc/websocket';
import { z } from 'zod';

const SCOPE = 'record:write';
const VALID_TOKEN = 'valid';

const identityOutput = z.object({
  admission: z.string().nullable(),
  id: z.string().nullable(),
  scopes: z.array(z.string()),
});
type Identity = z.infer<typeof identityOutput>;

const identityOf = (permit: BasePermit | undefined): Identity => ({
  admission: permit?.admission?.kind ?? null,
  id: permit?.id ?? null,
  scopes: [...(permit?.scopes ?? [])],
});

const open = trail('open', {
  implementation: (_input, ctx) => Result.ok(identityOf(ctx.permit)),
  input: z.object({}),
  intent: 'read',
  output: identityOutput,
  permit: 'public',
});

const guarded = trail('guarded', {
  implementation: (_input, ctx) => Result.ok(identityOf(ctx.permit)),
  input: z.object({}),
  intent: 'read',
  output: identityOutput,
  permit: { scopes: [SCOPE] },
});

const auth = resource('auth', {
  create: () =>
    Result.ok({ authenticate: () => Promise.resolve(Result.ok(null)) }),
});

const publicApp = () => topo('matrix', { open });
const app = () => topo('matrix', { guarded, open });
const appWithAuth = () => topo('matrix', { auth, guarded, open });

type TrailId = 'guarded' | 'open';

/** What the caller, or the host on its behalf, presents. */
interface Presented {
  readonly devPermit?: boolean;
  readonly permit?: BasePermit;
  readonly token?: string;
}

interface Call {
  readonly assertedKinds?: {
    readonly allow: boolean;
    readonly maxScopes?: readonly string[];
  };
  readonly graph: Topo;
  readonly presented?: Presented;
  readonly seed?: BasePermit;
  readonly trailId: TrailId;
  /** Whether the host configured something that can check a credential. */
  readonly verifier: boolean;
}

/** The identity the trail saw, or the category of the error that stopped it. */
type Outcome = Identity | { readonly refused: string };

const inlinePermit: BasePermit = {
  actors: [],
  id: 'inline',
  scopes: [SCOPE, 'record:read'],
};
const seedPermit: BasePermit = { actors: [], id: 'seeded', scopes: [SCOPE] };

const verifyToken = (token: string | undefined): Result<BasePermit, Error> =>
  token === VALID_TOKEN
    ? Result.ok({ actors: [], id: 'verified-user', scopes: [SCOPE] })
    : Result.err(new AuthError('bad token'));

const contextFactory =
  (call: Call): (() => TrailContextInit) =>
  () =>
    createTrailContext(call.seed === undefined ? {} : { permit: call.seed });

/** The resolver HTTP and MCP hosts configure; absence is anonymous. */
const requestResolver = (call: Call) =>
  call.verifier
    ? {
        resolvePermit: (input: {
          readonly bearerToken?: string | undefined;
        }) =>
          input.bearerToken === undefined
            ? Result.ok(null)
            : verifyToken(input.bearerToken),
      }
    : {};

const refusal = (error: Error): Outcome => ({
  refused: isTrailsError(error) ? error.category : 'unknown',
});

const outcomeOf = (result: Result<unknown, Error> | undefined): Outcome => {
  if (result === undefined) {
    throw new Error('the surface rendered no operation for the trail');
  }
  return result.isErr()
    ? refusal(result.error)
    : identityOutput.parse(result.value);
};

const cliOptions = (call: Call) => ({
  ...(call.assertedKinds === undefined
    ? {}
    : { assertedKinds: call.assertedKinds }),
  createContext: contextFactory(call),
  presets: [permitPreset(), tokenPreset(), devPermitPreset()],
  // Without a verifier the CLI's own default runs and finds no auth adapter.
  ...(call.verifier
    ? {
        resolvePermitFromToken: (input: { readonly token: string }) =>
          verifyToken(input.token),
      }
    : {}),
});

const callCli = async (
  call: Call,
  flags: Record<string, unknown>,
  launchCredentials?: Pick<Presented, 'permit' | 'token'>
): Promise<Outcome> => {
  const commands = deriveCliCommands(call.graph, {
    ...cliOptions(call),
    ...(launchCredentials === undefined ? {} : { launchCredentials }),
  }).unwrap();
  const command = commands.find((entry) => entry.trail.id === call.trailId);
  return outcomeOf(await command?.execute({}, flags));
};

const mcpOutcome = (raw: unknown): Outcome => {
  const result = z
    .object({
      _meta: z.record(z.string(), z.unknown()).optional(),
      isError: z.boolean().optional(),
      structuredContent: z.unknown().optional(),
    })
    .parse(raw);
  if (result.isError !== true) {
    return identityOutput.parse(result.structuredContent);
  }
  const error = z
    .object({ category: z.string() })
    .safeParse(result._meta?.['ontrails/error']);
  return { refused: error.success ? error.data.category : 'unknown' };
};

const mcpTool = (call: Call, options: Parameters<typeof deriveMcpTools>[1]) => {
  const tool = deriveMcpTools(call.graph, options)
    .unwrap()
    .find((entry) => entry.trailId === call.trailId);
  if (tool === undefined) {
    throw new Error('the surface rendered no tool for the trail');
  }
  return tool;
};

const bearer = (call: Call): Record<string, string> =>
  call.presented?.token === undefined
    ? {}
    : { authorization: `Bearer ${call.presented.token}` };

type BunWebSocketConstructor = new (
  url: string,
  options: Bun.WebSocketOptions
) => WebSocket;

/** Bun's client constructor accepts headers; the DOM lib signature does not. */
const isBunWebSocketConstructor = (
  value: unknown
): value is BunWebSocketConstructor => typeof value === 'function';

const POLICY_CLOSE = 1008;

/** One call over a fresh socket: the answer, or the close that refused the upgrade. */
const callWebSocket = async (url: string, call: Call): Promise<Outcome> => {
  if (!isBunWebSocketConstructor(WebSocket)) {
    throw new Error('Bun WebSocket constructor unavailable');
  }
  const settled = Promise.withResolvers<Outcome>();
  const socket = new WebSocket(url, {
    headers: bearer(call),
    protocols: ['trails.v1'],
  });
  socket.addEventListener('open', () => {
    socket.send(
      JSON.stringify({ id: 1, jsonrpc: '2.0', method: call.trailId })
    );
  });
  socket.addEventListener('message', (event) => {
    const message = z
      .object({
        error: z
          .object({ data: z.object({ category: z.string() }).optional() })
          .optional(),
        result: identityOutput.optional(),
      })
      .parse(JSON.parse(String(event.data)));
    settled.resolve(
      message.result ?? { refused: message.error?.data?.category ?? 'unknown' }
    );
  });
  socket.addEventListener('close', (event) => {
    // The connection is admitted before any trail is chosen, so a refused
    // credential closes the socket instead of answering a call.
    settled.resolve({
      refused: event.code === POLICY_CLOSE ? 'auth' : `closed ${event.code}`,
    });
  });
  try {
    return await settled.promise;
  } finally {
    socket.close();
  }
};

interface SurfaceDriver {
  readonly call: (call: Call) => Promise<Outcome>;
  readonly name: string;
}

/** Surfaces that run in the user's own process and may admit asserted kinds. */
const inProcess: readonly SurfaceDriver[] = [
  {
    call: (call) =>
      callCli(call, {
        ...(call.presented?.permit === undefined
          ? {}
          : { permit: JSON.stringify(call.presented.permit) }),
        ...(call.presented?.token === undefined
          ? {}
          : { token: call.presented.token }),
        ...(call.presented?.devPermit === true ? { devPermit: true } : {}),
      }),
    name: 'CLI flags',
  },
  {
    call: async (call) =>
      mcpOutcome(
        await mcpTool(call, {
          ...(call.assertedKinds === undefined
            ? {}
            : { assertedKinds: call.assertedKinds }),
          createContext: contextFactory(call),
          ...(call.presented === undefined
            ? {}
            : { launchCredentials: call.presented }),
          ...requestResolver(call),
        }).handler({}, {})
      ),
    name: 'MCP stdio',
  },
];

/** Surfaces that answer remote callers and admit only verified credentials. */
const network: readonly SurfaceDriver[] = [
  {
    call: async (call) => {
      const handler = createMcpHandler(call.graph, {
        createContext: contextFactory(call),
        ...requestResolver(call),
      });
      try {
        const response = await handler.fetch(
          new Request('http://localhost/mcp', {
            body: JSON.stringify({
              id: 1,
              jsonrpc: '2.0',
              method: 'tools/call',
              params: { arguments: {}, name: `matrix_${call.trailId}` },
            }),
            headers: {
              accept: 'application/json, text/event-stream',
              'content-type': 'application/json',
              ...bearer(call),
            },
            method: 'POST',
          })
        );
        const text = await response.text();
        const data = text
          .split('\n')
          .find((line) => line.startsWith('data: '))
          ?.slice('data: '.length);
        const message = z
          .object({ result: z.unknown() })
          .parse(JSON.parse(data ?? text));
        return mcpOutcome(message.result);
      } finally {
        await handler.close();
      }
    },
    name: 'MCP over HTTP',
  },
  {
    call: async (call) => {
      const handler = createHttpHandler(call.graph, {
        createContext: contextFactory(call),
        ...requestResolver(call),
      });
      const response = await handler(
        new Request(`http://localhost/${call.trailId}`, {
          headers: bearer(call),
        })
      );
      const body = z
        .object({
          data: identityOutput.optional(),
          error: z.object({ category: z.string() }).optional(),
        })
        .parse(await response.json());
      return body.data ?? { refused: body.error?.category ?? 'unknown' };
    },
    name: 'HTTP',
  },
  {
    call: async (call) => {
      const running = await serveRpc(call.graph, {
        createContext: contextFactory(call),
        hostname: '127.0.0.1',
        port: 0,
        ...requestResolver(call),
      });
      try {
        return await callWebSocket(running.url, call);
      } finally {
        await running.close();
      }
    },
    name: 'WebSocket',
  },
];

const anonymous: Identity = { admission: null, id: null, scopes: [] };
const verified: Identity = {
  admission: 'verified',
  id: 'verified-user',
  scopes: [SCOPE],
};

for (const surface of [...inProcess, ...network]) {
  describe(`permit acceptance: ${surface.name}`, () => {
    test('no credential is anonymous and reaches only public trails', async () => {
      const call = { graph: app(), verifier: true };
      expect(await surface.call({ ...call, trailId: 'open' })).toEqual(
        anonymous
      );
      expect(await surface.call({ ...call, trailId: 'guarded' })).toEqual({
        refused: 'permission',
      });
    });

    test('a valid credential is admitted as verified', async () => {
      expect(
        await surface.call({
          graph: app(),
          presented: { token: VALID_TOKEN },
          trailId: 'guarded',
          verifier: true,
        })
      ).toEqual(verified);
    });

    test('an invalid credential is refused, even for a public trail', async () => {
      expect(
        await surface.call({
          graph: app(),
          presented: { token: 'nope' },
          trailId: 'open',
          verifier: true,
        })
      ).toEqual({ refused: 'auth' });
    });

    test('a credential nobody can verify is refused, not treated as absent', async () => {
      expect(
        await surface.call({
          graph: publicApp(),
          presented: { token: VALID_TOKEN },
          trailId: 'open',
          verifier: false,
        })
      ).toEqual({ refused: 'auth' });
    });

    test('a createContext permit is not an identity source', async () => {
      const call = { graph: app(), seed: seedPermit, verifier: true };
      expect(await surface.call({ ...call, trailId: 'open' })).toEqual(
        anonymous
      );
      expect(await surface.call({ ...call, trailId: 'guarded' })).toEqual({
        refused: 'permission',
      });
      expect(
        await surface.call({
          ...call,
          presented: { token: 'nope' },
          trailId: 'guarded',
        })
      ).toEqual({ refused: 'auth' });
    });
  });
}

for (const surface of inProcess) {
  describe(`asserted permits: ${surface.name}`, () => {
    const asserted = { presented: { permit: inlinePermit }, verifier: true };
    const synthetic = { presented: { devPermit: true }, verifier: true };

    test('are admitted and stamped when the app has no auth resource', async () => {
      expect(
        await surface.call({ ...asserted, graph: app(), trailId: 'guarded' })
      ).toEqual({
        admission: 'asserted',
        id: 'inline',
        scopes: [...inlinePermit.scopes],
      });
      expect(
        await surface.call({ ...synthetic, graph: app(), trailId: 'guarded' })
      ).toEqual({ admission: 'synthetic', id: 'dev-permit', scopes: [SCOPE] });
    });

    test('are refused when the app has an auth resource', async () => {
      for (const candidate of [asserted, synthetic]) {
        expect(
          await surface.call({
            ...candidate,
            graph: appWithAuth(),
            trailId: 'open',
          })
        ).toEqual({ refused: 'auth' });
      }
    });

    test('are capped at the maximum grant the host configured', async () => {
      const policy = { allow: true, maxScopes: ['record:read'] };
      expect(
        await surface.call({
          ...asserted,
          assertedKinds: policy,
          graph: appWithAuth(),
          trailId: 'open',
        })
      ).toEqual({
        admission: 'asserted',
        id: 'inline',
        scopes: ['record:read'],
      });
      expect(
        await surface.call({
          ...synthetic,
          assertedKinds: policy,
          graph: appWithAuth(),
          trailId: 'guarded',
        })
      ).toEqual({ refused: 'permission' });
    });

    test('conflict with a credential instead of one winning', async () => {
      expect(
        await surface.call({
          graph: app(),
          presented: { permit: inlinePermit, token: VALID_TOKEN },
          trailId: 'open',
          verifier: true,
        })
      ).toEqual({ refused: 'validation' });
    });
  });
}

describe('CLI launch credentials', () => {
  const call = { graph: app(), verifier: true } as const;

  test('supply the host identity when no permit flag is given', async () => {
    expect(
      await callCli({ ...call, trailId: 'guarded' }, {}, { token: VALID_TOKEN })
    ).toEqual(verified);
    expect(
      await callCli(
        { ...call, trailId: 'guarded' },
        {},
        { permit: inlinePermit }
      )
    ).toMatchObject({ admission: 'asserted', id: 'inline' });
  });

  test('are replaced by a flag, and never rescue a refused one', async () => {
    const launch = { permit: inlinePermit };
    expect(
      await callCli(
        { ...call, trailId: 'guarded' },
        { token: VALID_TOKEN },
        launch
      )
    ).toEqual(verified);
    expect(
      await callCli({ ...call, trailId: 'open' }, { token: 'nope' }, launch)
    ).toEqual({ refused: 'auth' });
  });

  test('conflict with each other', async () => {
    expect(
      await callCli(
        { ...call, trailId: 'open' },
        {},
        { permit: inlinePermit, token: VALID_TOKEN }
      )
    ).toEqual({ refused: 'validation' });
  });
});

describe('network surfaces at construction', () => {
  test('refuse protected trails without a verifier', async () => {
    expect(() => createHttpHandler(app())).toThrow(/guarded/);
    expect(() => createMcpHandler(app())).toThrow(/guarded/);
    await expect(serveRpc(app(), { port: 0 })).rejects.toThrow(/guarded/);
  });

  test('refuse asserted kinds', () => {
    for (const launchCredentials of [
      { permit: inlinePermit },
      { devPermit: true },
    ]) {
      const tools = deriveMcpTools(publicApp(), {
        credentialPosture: 'network',
        launchCredentials,
      });
      expect(tools.isErr() && refusal(tools.error)).toEqual({
        refused: 'validation',
      });
    }
    // HTTP has no launch input at all; only a request credential can arrive.
    expect(
      deriveHttpRoutes(publicApp(), { credentialPosture: 'network' }).isOk()
    ).toBe(true);
  });
});
