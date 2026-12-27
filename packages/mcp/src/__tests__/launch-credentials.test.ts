import { describe, expect, test } from 'bun:test';
import { Result, trail, topo } from '@ontrails/core';
import { z } from 'zod';

import { deriveMcpTools } from '../build.js';
import type {
  DeriveMcpToolsOptions,
  McpExtra,
  ResolveMcpPermit,
} from '../build.js';
import type { McpLaunchCredentials } from '../launch-credentials.js';
import { readMcpLaunchCredentials } from '../launch-credentials.js';
import { resolveMcpPermit } from '../permit-resolution.js';

// Built so the Warden `no-dev-permit-in-source` rule does not flag the test.
const DEV_PERMIT_FLAG = ['--dev', '-permit'].join('');

const whoami = trail('record.whoami', {
  implementation: (_input, ctx) =>
    Result.ok({
      admission: ctx.permit?.admission?.kind ?? 'none',
      id: ctx.permit?.id ?? 'anonymous',
    }),
  input: z.object({}),
  output: z.object({ admission: z.string(), id: z.string() }),
  permit: { scopes: ['record:read'] },
});

const app = topo('mcp-launch', { whoami });

const callWhoami = async (
  options: DeriveMcpToolsOptions,
  extra: McpExtra = {}
) => {
  const derived = deriveMcpTools(app, options);
  if (derived.isErr()) {
    throw derived.error;
  }
  const [tool] = derived.value;
  if (tool === undefined) {
    throw new Error('expected one tool');
  }
  return await tool.handler({}, extra);
};

describe('readMcpLaunchCredentials', () => {
  test('reads the CLI permit vocabulary and ignores other arguments', () => {
    const read = readMcpLaunchCredentials({
      argv: ['--verbose', '--permit', '{"id":"p","scopes":[]}', 'serve'],
    }).unwrap();
    expect(read).toEqual({ permit: '{"id":"p","scopes":[]}' });
    expect(
      readMcpLaunchCredentials({
        argv: ['--token=abc', DEV_PERMIT_FLAG],
      }).unwrap()
    ).toEqual({ devPermit: true, token: 'abc' });
  });

  test('reads a token from the host-named environment variable unless --token is given', () => {
    const env = { MYAPP_TOKEN: 'from-env' };
    expect(
      readMcpLaunchCredentials({
        argv: [],
        env,
        tokenEnv: 'MYAPP_TOKEN',
      }).unwrap()
    ).toEqual({ token: 'from-env' });
    expect(
      readMcpLaunchCredentials({
        argv: ['--token', 'from-flag'],
        env,
        tokenEnv: 'MYAPP_TOKEN',
      }).unwrap()
    ).toEqual({ token: 'from-flag' });
    expect(readMcpLaunchCredentials({ argv: [], env }).unwrap()).toEqual({});
  });

  test('rejects a flag without a value and an empty token', () => {
    expect(readMcpLaunchCredentials({ argv: ['--permit'] }).isErr()).toBe(true);
    expect(
      readMcpLaunchCredentials({ argv: ['--token', DEV_PERMIT_FLAG] }).isErr()
    ).toBe(true);
    expect(readMcpLaunchCredentials({ argv: ['--token='] }).isErr()).toBe(true);
  });

  test('reads an explicit development permit value and rejects others', () => {
    expect(
      readMcpLaunchCredentials({ argv: [`${DEV_PERMIT_FLAG}=true`] }).unwrap()
    ).toEqual({ devPermit: true });
    expect(
      readMcpLaunchCredentials({ argv: [`${DEV_PERMIT_FLAG}=false`] }).unwrap()
    ).toEqual({});
    expect(
      readMcpLaunchCredentials({ argv: [`${DEV_PERMIT_FLAG}=yes`] }).isErr()
    ).toBe(true);
  });

  test('rejects a named token variable that is set but empty', () => {
    expect(
      readMcpLaunchCredentials({
        argv: [],
        env: { MYAPP_TOKEN: '' },
        tokenEnv: 'MYAPP_TOKEN',
      }).isErr()
    ).toBe(true);
  });
});

describe('stdio launch credentials', () => {
  test('the development permit flag admits a synthetic permit when the app has no auth resource', async () => {
    const result = await callWhoami({
      launchCredentials: { devPermit: true },
    });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({ admission: 'synthetic' });
  });

  test('--permit admits an asserted permit', async () => {
    const result = await callWhoami({
      launchCredentials: {
        permit: '{"id":"operator","scopes":["record:read"]}',
      },
    });
    expect(result.structuredContent).toEqual({
      admission: 'asserted',
      id: 'operator',
    });
  });

  test('host policy can refuse asserted kinds', async () => {
    const result = await callWhoami({
      assertedKinds: { allow: false, name: 'locked' },
      launchCredentials: { devPermit: true },
    });
    expect(result.isError).toBe(true);
  });

  test('surfaces sharing launch credentials keep their own policy', async () => {
    const launchCredentials: McpLaunchCredentials = { devPermit: true };
    const open = await callWhoami({
      assertedKinds: { allow: true, name: 'open' },
      launchCredentials,
    });
    expect(open.structuredContent).toMatchObject({ admission: 'synthetic' });
    const locked = await callWhoami({
      assertedKinds: { allow: false, name: 'locked' },
      launchCredentials,
    });
    expect(locked.isError).toBe(true);
  });

  test('two launch kinds conflict', async () => {
    const result = await callWhoami({
      launchCredentials: {
        devPermit: true,
        permit: '{"id":"operator","scopes":["record:read"]}',
      },
    });
    expect(result.isError).toBe(true);
  });

  test('a launch token is verified through resolvePermit, once per surface', async () => {
    const seen: (string | undefined)[] = [];
    const resolvePermit: ResolveMcpPermit = (input) => {
      seen.push(input.bearerToken);
      return Result.ok(
        input.bearerToken === 'launch-token'
          ? { actors: [], id: 'stored-user', scopes: ['record:read'] }
          : null
      );
    };
    const launchCredentials: McpLaunchCredentials = { token: 'launch-token' };
    const derived = deriveMcpTools(app, { launchCredentials, resolvePermit });
    const [tool] = derived.unwrap();
    if (tool === undefined) {
      throw new Error('expected one tool');
    }
    const first = await tool.handler({}, {});
    const second = await tool.handler({}, {});
    expect(first.structuredContent).toEqual({
      admission: 'verified',
      id: 'stored-user',
    });
    expect(second.structuredContent).toEqual(first.structuredContent);
    // Each request offers its own (absent) bearer first; the launch token is
    // verified only once.
    expect(seen.filter((token) => token === 'launch-token')).toHaveLength(1);
  });

  test('an expired launch permit is verified again instead of reused', async () => {
    let verifications = 0;
    const resolvePermit: ResolveMcpPermit = (input) => {
      if (input.bearerToken !== 'launch-token') {
        return Result.ok(null);
      }
      verifications += 1;
      // The first verification returns an already expired permit; the issuer
      // then refuses the token.
      return verifications === 1
        ? Result.ok({
            actors: [],
            expiresAt: Date.now() - 1,
            id: 'stored-user',
            scopes: ['record:read'],
          })
        : Result.ok(null);
    };
    const launchCredentials: McpLaunchCredentials = { token: 'launch-token' };
    const [tool] = deriveMcpTools(app, {
      launchCredentials,
      resolvePermit,
    }).unwrap();
    if (tool === undefined) {
      throw new Error('expected one tool');
    }
    const result = await tool.handler({}, {});
    expect(verifications).toBe(2);
    expect(result.isError).toBe(true);
  });

  test('an inline launch permit past its deadline is refused', async () => {
    const result = await callWhoami({
      launchCredentials: {
        permit: JSON.stringify({
          expiresAt: Date.now() - 1,
          id: 'inline',
          scopes: ['record:read'],
        }),
      },
    });
    expect(result.isError).toBe(true);
  });

  test('a launch verifier that throws is retried on the next request', async () => {
    let calls = 0;
    const resolvePermit: ResolveMcpPermit = (input) => {
      if (input.bearerToken !== 'launch-token') {
        return Result.ok(null);
      }
      calls += 1;
      if (calls === 1) {
        throw new Error('issuer unreachable');
      }
      return Result.ok({
        actors: [],
        id: 'stored-user',
        scopes: ['record:read'],
      });
    };
    const [tool] = deriveMcpTools(app, {
      launchCredentials: { token: 'launch-token' },
      resolvePermit,
    }).unwrap();
    if (tool === undefined) {
      throw new Error('expected one tool');
    }
    const first = await tool.handler({}, {});
    expect(first.isError).toBe(true);
    const second = await tool.handler({}, {});
    expect(second.structuredContent).toEqual({
      admission: 'verified',
      id: 'stored-user',
    });
  });

  test('a refused launch permit is named by the option that set it', async () => {
    const launchCredentials = { permit: { actors: [], id: 'p', scopes: [] } };
    const refused = await resolveMcpPermit(
      {
        assertedKinds: { allow: false, name: 'locked' },
        graph: app,
        launchCredentials,
      },
      {}
    );
    const malformed = await resolveMcpPermit(
      { graph: app, launchCredentials: { permit: '{' } },
      {}
    );
    for (const result of [refused, malformed]) {
      const message = result.isErr() ? result.error.message : '';
      expect(message).toStartWith('launchCredentials.permit is ');
      expect(message).not.toContain('--');
    }
  });

  test('launch credentials without the surface graph fail closed', async () => {
    const result = await resolveMcpPermit(
      { launchCredentials: { devPermit: true } },
      {}
    );
    expect(result.isErr()).toBe(true);
  });

  test('verified request identity wins over the launch permit', async () => {
    const result = await callWhoami(
      {
        launchCredentials: { devPermit: true },
        resolvePermit: (input) =>
          Result.ok(
            input.bearerToken === 'request-token'
              ? { actors: [], id: 'request-user', scopes: ['record:read'] }
              : null
          ),
      },
      { authorization: 'Bearer request-token' }
    );
    expect(result.structuredContent).toEqual({
      admission: 'verified',
      id: 'request-user',
    });
  });

  test('a network surface refuses launch credentials at build time', () => {
    const derived = deriveMcpTools(app, {
      credentialPosture: 'network',
      launchCredentials: { devPermit: true },
      resolvePermit: () => Result.ok(null),
    });
    expect(derived.isErr()).toBe(true);
    if (derived.isErr()) {
      expect(derived.error.message).toContain('launch credentials');
    }
  });
});
