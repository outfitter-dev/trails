import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { OverlayEnvelopeLike, Result } from '@ontrails/core';
import { PermitError, surfaceOverlay, topo } from '@ontrails/core';
import { authLogin } from '@ontrails/permits';
import type { AuthResourceConfig } from '@ontrails/permits';
import { createCredentialsMock } from '@ontrails/permits/credentials';
import type { CliLoginOptions } from '@ontrails/cli';

import { createProgram } from '../surface.js';
import { overrideExit } from './override-exit.js';

const servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.stop(true);
  }
});
const interactive = {
  canListenOnLoopback: true,
  canOpenBrowser: true,
  interactive: true,
};

const issuerFixture = (complete = true) => {
  let approved = false;
  let tokenRequests = 0;
  const server = Bun.serve({
    fetch: async (request): Promise<Response> => {
      const issuer = server.url.origin;
      const path = new URL(request.url).pathname;
      if (
        path === '/.well-known/oauth-authorization-server' ||
        path === '/.well-known/openid-configuration'
      ) {
        return Response.json({
          authorization_endpoint: `${issuer}/authorize`,
          authorization_response_iss_parameter_supported: true,
          code_challenge_methods_supported: ['S256'],
          device_authorization_endpoint: `${issuer}/device`,
          grant_types_supported: [
            'authorization_code',
            'urn:ietf:params:oauth:grant-type:device_code',
          ],
          issuer,
          response_types_supported: ['code'],
          token_endpoint: `${issuer}/token`,
          token_endpoint_auth_methods_supported: ['none'],
        });
      }
      if (path === '/device') {
        return Response.json({
          device_code: 'fixture-private-device-code',
          expires_in: 60,
          interval: 1,
          user_code: 'ABCD-1234',
          verification_uri: `${issuer}/verify`,
          ...(complete
            ? {
                verification_uri_complete: `${issuer}/verify?user_code=ABCD-1234`,
              }
            : {}),
        });
      }
      if (path === '/token') {
        tokenRequests += 1;
        const form = new URLSearchParams(await request.text());
        if (
          form.get('grant_type') ===
            'urn:ietf:params:oauth:grant-type:device_code' &&
          !approved
        ) {
          return Response.json(
            { error: 'authorization_pending' },
            { status: 400 }
          );
        }
        if (
          form.get('client_id') !== 'cli-fixture' ||
          form.get('resource') !== 'https://api.example'
        ) {
          return Response.json({ error: 'invalid_request' }, { status: 400 });
        }
        return Response.json({
          access_token: 'fixture-private-access-token',
          expires_in: 60,
          refresh_token: 'fixture-private-refresh-token',
          scope: 'read',
          token_type: 'Bearer',
        });
      }
      return new Response('Not found', { status: 404 });
    },
    hostname: '127.0.0.1',
    port: 0,
  });
  servers.push(server);
  return {
    approve: () => {
      approved = true;
    },
    issuer: server.url.origin,
    get tokenRequests() {
      return tokenRequests;
    },
  };
};

const configuration = (issuer: string): AuthResourceConfig => ({
  adapter: 'jwt',
  audience: 'https://api.example',
  issuer,
  login: {
    clientId: 'cli-fixture',
    grantTypes: [
      'authorization_code',
      'urn:ietf:params:oauth:grant-type:device_code',
    ],
    redirectUris: ['http://127.0.0.1:0/callback'],
    resource: 'https://api.example',
    scopes: ['read'],
  },
});

const createFixtureProgram = (
  auth: AuthResourceConfig,
  login: CliLoginOptions,
  extra?: {
    readonly cliShortcuts?: boolean;
    readonly overlays?: readonly OverlayEnvelopeLike[];
  }
) => {
  const receipts: Result<unknown, Error>[] = [];
  const graph = topo('login-fixture', authLogin(auth));
  const program = createProgram(graph, {
    ...(extra?.cliShortcuts === undefined
      ? {}
      : { cliShortcuts: extra.cliShortcuts }),
    login,
    onResult: (context) => {
      receipts.push(context.result);
      return Promise.resolve();
    },
    ...(extra?.overlays === undefined ? {} : { overlays: extra.overlays }),
  });
  return { graph, program, receipts };
};

const completeBrowser = async (authorization: URL): Promise<void> => {
  const redirect = authorization.searchParams.get('redirect_uri');
  if (!redirect) {
    throw new Error('Expected a loopback redirect');
  }
  const callback = new URL(redirect);
  callback.searchParams.set('code', 'fixture-code');
  callback.searchParams.set('iss', authorization.origin);
  callback.searchParams.set(
    'state',
    authorization.searchParams.get('state') ?? ''
  );
  const response = await fetch(callback);
  expect(response.status).toBe(200);
};

const credentialKey = (issuer: string) => ({
  audience: 'https://api.example',
  clientId: 'cli-fixture',
  issuer,
});

describe('generated app auth login', () => {
  test('canonical help declares --device without invoking local host capabilities', () => {
    const app = createFixtureProgram(configuration('https://issuer.example'), {
      openBrowser: () => {
        throw new Error('Derivation must not open a browser');
      },
      write: () => {
        throw new Error('Derivation must not print login instructions');
      },
    });
    const group = app.program.commands.find(
      (command) => command.name() === 'auth'
    );
    const command = group?.commands.find((entry) => entry.name() === 'login');
    expect(command?.helpInformation()).toContain('--device');
    expect(app.graph.trails.has('auth.login')).toBe(true);
  });

  test.each([false, true])(
    'normal browser invocation persists a credential with safe cleanup reporting (%s)',
    async (cleanupWarning) => {
      const fixture = issuerFixture();
      const memory = createCredentialsMock();
      const store = cleanupWarning
        ? {
            ...memory,
            cleanupError: new PermitError('fixture-private-cleanup-error'),
          }
        : memory;
      const progress: string[] = [];
      const app = createFixtureProgram(configuration(fixture.issuer), {
        credentials: store,
        openBrowser: completeBrowser,
        terminal: interactive,
        write: (message) => {
          progress.push(message);
        },
      });
      const listeners = process.listenerCount('SIGINT');
      await app.program.parseAsync(['node', 'app', 'auth', 'login']);
      expect(app.receipts[0]?.isOk()).toBe(true);
      const saved = await store.get(credentialKey(fixture.issuer));
      expect(saved?.accessToken).toBe('fixture-private-access-token');
      expect(saved?.refreshToken).toBe('fixture-private-refresh-token');
      expect(fixture.tokenRequests).toBe(1);
      expect(progress.join('')).toContain('Signed in successfully');
      expect(
        progress.join('').includes('older file credential could not be cleared')
      ).toBe(cleanupWarning);
      expect(JSON.stringify(app.receipts)).not.toContain('fixture-private');
      expect(progress.join('')).not.toContain('fixture-private');
      expect(process.listenerCount('SIGINT')).toBe(listeners);
    }
  );

  test('the default CLI host materializes the configured credentials resource', async () => {
    const fixture = issuerFixture();
    const directory = await mkdtemp(join(tmpdir(), 'trails-cli-store-'));
    const original = Bun.secrets;
    const writes: { service: string; value: string }[] = [];
    Object.defineProperty(Bun, 'secrets', {
      value: {
        delete: () => Promise.resolve(false),
        get: () => Promise.resolve(null),
        set: (options: { service: string; value: string }) => {
          writes.push(options);
          return Promise.resolve();
        },
      },
    });
    try {
      const receipts: Result<unknown, Error>[] = [];
      const program = createProgram(
        topo('default-store', authLogin(configuration(fixture.issuer))),
        {
          configValues: {
            credentials: { directory, service: 'dev.ontrails.cli-fixture' },
          },
          login: {
            openBrowser: completeBrowser,
            terminal: interactive,
            write: () => {},
          },
          onResult: (context) => {
            receipts.push(context.result);
            return Promise.resolve();
          },
        }
      );
      await program.parseAsync(['node', 'app', 'auth', 'login']);
      expect(receipts[0]?.isOk()).toBe(true);
      expect(writes).toHaveLength(1);
      expect(writes[0]?.service).toBe('dev.ontrails.cli-fixture');
      expect(JSON.parse(writes[0]?.value ?? '{}').accessToken).toBe(
        'fixture-private-access-token'
      );
    } finally {
      Object.defineProperty(Bun, 'secrets', { value: original });
      await rm(directory, { force: true, recursive: true });
    }
  });

  test.each([true, false])(
    'device invocation renders safe complete/manual instructions (%s)',
    async (complete) => {
      const fixture = issuerFixture(complete);
      const store = createCredentialsMock();
      const progress: string[] = [];
      const app = createFixtureProgram(configuration(fixture.issuer), {
        credentials: store,
        onAuthorization: () => {
          fixture.approve();
        },
        openBrowser: () => {
          throw new Error('Device login must not open the loopback browser');
        },
        terminal: interactive,
        write: (message) => {
          progress.push(message);
        },
      });
      await app.program.parseAsync([
        'node',
        'app',
        'auth',
        'login',
        '--device',
      ]);
      expect(app.receipts[0]?.isOk()).toBe(true);
      expect(progress.join('')).toContain(`${fixture.issuer}/verify`);
      expect(progress.join('')).toContain('ABCD-1234');
      expect(progress.join('').includes('user_code=ABCD-1234')).toBe(complete);
      expect(progress.join('')).toContain('Waiting for approval');
      expect(progress.join('')).toContain('Signed in successfully');
      expect(progress.join('')).not.toContain('fixture-private');
      expect(JSON.stringify(app.receipts)).not.toContain('fixture-private');
      const saved = await store.get(credentialKey(fixture.issuer));
      expect(saved?.accessToken).toBe('fixture-private-access-token');
    }
  );

  test('unattended invocation refuses login without issuer or browser interaction', async () => {
    const store = createCredentialsMock();
    const app = createFixtureProgram(configuration('https://issuer.example'), {
      credentials: store,
      fetch: Object.assign(
        () => {
          throw new Error('Unattended login must not call an issuer');
        },
        { preconnect: () => {} }
      ),
      terminal: {
        canListenOnLoopback: false,
        canOpenBrowser: false,
        interactive: false,
      },
      write: () => {
        throw new Error('Unattended login must not prompt');
      },
    });
    await app.program.parseAsync(['node', 'app', 'auth', 'login', '--device']);
    expect(app.receipts[0]?.isErr()).toBe(true);
    expect(JSON.stringify(app.receipts)).toContain(
      'interactive_login_required'
    );
    expect(await store.get(credentialKey('https://issuer.example'))).toBeNull();
  });

  test('has no --dry-run, and touches nothing when given one', async () => {
    const store = createCredentialsMock();
    const app = createFixtureProgram(configuration('https://issuer.example'), {
      credentials: store,
      fetch: Object.assign(
        () => {
          throw new Error('Dry-run must not call an issuer');
        },
        { preconnect: () => {} }
      ),
      openBrowser: () => {
        throw new Error('Dry-run must not open a browser');
      },
      terminal: interactive,
      write: () => {},
    });
    overrideExit(app.program);

    await expect(
      app.program.parseAsync(['node', 'app', 'auth', 'login', '--dry-run'])
    ).rejects.toThrow("unknown option '--dry-run'");

    expect(app.receipts).toEqual([]);
    expect(await store.get(credentialKey('https://issuer.example'))).toBeNull();
  });

  test('top-level login shortcut executes auth.login and respects shortcut opt-out and static eligibility', async () => {
    const fixture = issuerFixture();
    const store = createCredentialsMock();
    const app = createFixtureProgram(configuration(fixture.issuer), {
      credentials: store,
      openBrowser: completeBrowser,
      terminal: interactive,
      write: () => {},
    });

    await app.program.parseAsync(['node', 'app', 'login']);
    const receipt = app.receipts[0]?.unwrap() as { issuer?: string };
    expect(receipt.issuer).toBe(fixture.issuer);
    const saved = await store.get(credentialKey(fixture.issuer));
    expect(saved?.accessToken).toBe('fixture-private-access-token');

    const optedOut = createFixtureProgram(
      configuration(fixture.issuer),
      {
        credentials: createCredentialsMock(),
        write: () => {},
      },
      { overlays: [surfaceOverlay({ cliShortcuts: false })] }
    );
    optedOut.program.exitOverride();
    await expect(
      optedOut.program.parseAsync(['node', 'app', 'login'])
    ).rejects.toThrow();

    const optedOutOption = createFixtureProgram(
      configuration(fixture.issuer),
      {
        credentials: createCredentialsMock(),
        openBrowser: completeBrowser,
        terminal: interactive,
        write: () => {},
      },
      { cliShortcuts: false }
    );
    optedOutOption.program.exitOverride();
    await expect(
      optedOutOption.program.parseAsync(['node', 'app', 'login'])
    ).rejects.toThrow();
    await optedOutOption.program.parseAsync(['node', 'app', 'auth', 'login']);
    expect(optedOutOption.receipts[0]?.isOk()).toBe(true);

    const ineligible = createFixtureProgram(
      { adapter: 'none' },
      { credentials: createCredentialsMock(), write: () => {} }
    );
    expect(
      ineligible.program.commands.map((command) => command.name())
    ).not.toContain('login');
  });

  test('preserves existing explicit login surface alias without colliding with derived shortcut', async () => {
    const fixture = issuerFixture();
    const store = createCredentialsMock();
    const app = createFixtureProgram(
      configuration(fixture.issuer),
      {
        credentials: store,
        openBrowser: completeBrowser,
        terminal: interactive,
        write: () => {},
      },
      {
        overlays: [surfaceOverlay({ cli: { login: 'auth.login' } })],
      }
    );

    await app.program.parseAsync(['node', 'app', 'login']);
    const receipt = app.receipts[0]?.unwrap() as { issuer?: string };
    expect(receipt.issuer).toBe(fixture.issuer);
    const saved = await store.get(credentialKey(fixture.issuer));
    expect(saved?.accessToken).toBe('fixture-private-access-token');
  });
});
