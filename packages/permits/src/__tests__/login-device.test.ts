import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  setSystemTime,
  spyOn,
  test,
} from 'bun:test';
import * as timers from 'node:timers/promises';

import { authResourceConfigSchema } from '../auth-resource.js';
import { login, loginWithDevice } from '../login.js';
import type {
  DeviceAuthorizationPrompt,
  LoginCredentialWriter,
} from '../login.js';

const terminal = {
  canListenOnLoopback: false,
  canOpenBrowser: false,
  interactive: true,
};
const deviceGrant = 'urn:ietf:params:oauth:grant-type:device_code';
let waits: number[] = [];

beforeEach(() => {
  waits = [];
  setSystemTime(new Date('2026-12-09T12:00:00Z'));
  spyOn(timers, 'setTimeout').mockImplementation(
    async (milliseconds, value) => {
      waits.push(Number(milliseconds));
      setSystemTime(Date.now() + Number(milliseconds));
      return value;
    }
  );
});
afterEach(() => {
  mock.restore();
  setSystemTime();
});

interface PollResponse {
  readonly body: unknown;
  readonly status: number;
}
const success = {
  body: {
    access_token: 'private-access-token',
    expires_in: 300,
    refresh_token: 'private-refresh-token',
    scope: 'items:read',
    token_type: 'Bearer',
  },
  status: 200,
};
const fixture = (
  responses: readonly PollResponse[],
  start: Record<string, unknown> = {}
) => {
  const prompts: DeviceAuthorizationPrompt[] = [];
  const writes: Parameters<LoginCredentialWriter['set']>[] = [];
  const requests: string[] = [];
  let issuer = '';
  let poll = 0;
  const server = Bun.serve({
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      requests.push(path);
      if (path.endsWith('/.well-known/openid-configuration')) {
        return Response.json({
          authorization_endpoint: `${issuer}/authorize`,
          code_challenge_methods_supported: ['S256'],
          device_authorization_endpoint: `${issuer}/device`,
          grant_types_supported: ['authorization_code', deviceGrant],
          issuer,
          token_endpoint: `${issuer}/token`,
          token_endpoint_auth_methods_supported: ['none'],
        });
      }
      const body = new URLSearchParams(await request.text());
      expect(body.get('client_id')).toBe('native-client');
      expect(body.get('resource')).toBe('https://resource.example/mcp');
      expect(body.get('client_secret')).toBeNull();
      if (path === '/device') {
        return Response.json({
          device_code: 'private-device-code',
          expires_in: 120,
          interval: 1,
          user_code: 'PUBLIC-CODE',
          verification_uri: `${issuer}/verify`,
          verification_uri_complete: `${issuer}/verify?user_code=PUBLIC-CODE`,
          ...start,
        });
      }
      expect(body.get('grant_type')).toBe(deviceGrant);
      expect(body.get('device_code')).toBe('private-device-code');
      const response = responses[poll] ?? success;
      poll += 1;
      return Response.json(response.body, { status: response.status });
    },
    hostname: '127.0.0.1',
    port: 0,
  });
  issuer = server.url.origin;
  const auth = authResourceConfigSchema.parse({
    adapter: 'jwt',
    audience: 'opaque-audience',
    issuer,
    login: {
      clientId: 'native-client',
      grantTypes: ['authorization_code', deviceGrant, 'refresh_token'],
      redirectUris: ['http://127.0.0.1/callback'],
      resource: 'https://resource.example/mcp',
      scopes: ['items:read', 'offline_access'],
    },
  });
  const credentials: LoginCredentialWriter = {
    set: async (...args) => {
      writes.push(args);
    },
    storage: 'mock',
  };
  return {
    auth,
    credentials,
    issuer,
    onAuthorization: (prompt: DeviceAuthorizationPrompt) => {
      prompts.push(prompt);
    },
    prompts,
    requests,
    stop: () => server.stop(true),
    writes,
  };
};

describe('device login', () => {
  test('shows one public approval and polls pending until a credential can be stored', async () => {
    const app = fixture([
      { body: { error: 'authorization_pending' }, status: 400 },
      success,
    ]);
    try {
      const result = await loginWithDevice({ ...app, terminal });
      expect(result.isOk()).toBe(true);
      expect(app.prompts).toHaveLength(1);
      expect(app.prompts[0]).toMatchObject({
        userCode: 'PUBLIC-CODE',
        verificationUri: `${app.issuer}/verify`,
        verificationUriComplete: `${app.issuer}/verify?user_code=PUBLIC-CODE`,
      });
      expect(JSON.stringify(app.prompts)).not.toContain('private-');
      expect(JSON.stringify(result)).not.toContain('private-');
      expect(waits).toEqual([1000, 1000]);
      expect(app.writes).toHaveLength(1);
      expect(app.writes[0]?.[0]).toEqual({
        audience: 'opaque-audience',
        clientId: 'native-client',
        issuer: app.issuer,
      });
    } finally {
      app.stop();
    }
  });

  test('slow_down increases the current and every later interval by five seconds', async () => {
    const app = fixture([
      { body: { error: 'slow_down' }, status: 400 },
      { body: { error: 'authorization_pending' }, status: 400 },
      success,
    ]);
    try {
      const result = await loginWithDevice({ ...app, terminal });
      expect(result.isOk()).toBe(true);
      expect(waits).toEqual([1000, 6000, 6000]);
      expect(app.requests.filter((path) => path === '/device')).toHaveLength(1);
      expect(app.prompts).toHaveLength(1);
    } finally {
      app.stop();
    }
  });

  test('high-level explicit device login never launches the stock browser', async () => {
    const app = fixture([success]);
    let opened = false;
    try {
      const result = await login({
        ...app,
        device: true,
        openBrowser: async () => {
          opened = true;
        },
        terminal: {
          ...terminal,
          canListenOnLoopback: true,
          canOpenBrowser: true,
        },
      });
      expect(result.isOk()).toBe(true);
      expect(opened).toBe(false);
      expect(app.prompts).toHaveLength(1);
    } finally {
      app.stop();
    }
  });
  test('manual-only verification preserves the short code and one presentation', async () => {
    const app = fixture([success], { verification_uri_complete: undefined });
    try {
      const result = await loginWithDevice({ ...app, terminal });
      expect(result.isOk()).toBe(true);
      expect(app.prompts).toHaveLength(1);
      expect(app.prompts[0]?.verificationUriComplete).toBeUndefined();
      expect(app.prompts[0]?.userCode).toBe('PUBLIC-CODE');
    } finally {
      app.stop();
    }
  });

  test('an omitted interval waits the RFC default five seconds', async () => {
    const app = fixture([success], { interval: undefined });
    try {
      const result = await loginWithDevice({ ...app, terminal });
      expect(result.isOk()).toBe(true);
      expect(waits).toEqual([5000]);
    } finally {
      app.stop();
    }
  });

  test('expiry stops before the next poll and never starts another approval', async () => {
    const app = fixture([success], { expires_in: 3, interval: 5 });
    try {
      const result = await loginWithDevice({ ...app, terminal });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe('device_code_expired');
      }
      expect(waits).toEqual([3000]);
      expect(app.requests.filter((path) => path === '/device')).toHaveLength(1);
      expect(app.requests).not.toContain('/token');
      expect(app.prompts).toHaveLength(1);
      expect(app.writes).toHaveLength(0);
    } finally {
      app.stop();
    }
  });

  test.each([
    ['access_denied', 'authorization_denied'],
    ['expired_token', 'device_code_expired'],
    ['invalid_client', 'device_poll_failed'],
  ])(
    'a terminal %s response stops polling with a safe error',
    async (oauthError, code) => {
      const app = fixture([
        {
          body: {
            error: oauthError,
            error_description: 'private-device-code private-access-token',
          },
          status: 400,
        },
        success,
      ]);
      try {
        const result = await loginWithDevice({ ...app, terminal });
        expect(result.isErr()).toBe(true);
        if (result.isErr()) {
          expect(result.error.context?.['code']).toBe(code);
        }
        expect(JSON.stringify(result)).not.toContain('private-');
        expect(app.requests.filter((path) => path === '/token')).toHaveLength(
          1
        );
        expect(app.prompts).toHaveLength(1);
        expect(app.writes).toHaveLength(0);
      } finally {
        app.stop();
      }
    }
  );

  test('connection timeouts double the interval without requesting a second device code', async () => {
    const app = fixture([success]);
    let timedOut = false;
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const uri = input instanceof Request ? input.url : String(input);
      if (uri.endsWith('/token') && !timedOut) {
        timedOut = true;
        throw new DOMException('private-device-code', 'TimeoutError');
      }
      return await fetch(input, init);
    }) as typeof fetch;
    try {
      const result = await loginWithDevice({
        ...app,
        fetch: fetcher,
        terminal,
      });
      expect(result.isOk()).toBe(true);
      expect(waits).toEqual([1000, 2000]);
      expect(app.requests.filter((path) => path === '/device')).toHaveLength(1);
      expect(app.prompts).toHaveLength(1);
    } finally {
      app.stop();
    }
  });

  test.each([
    Object.assign(new Error('private-device-code'), { code: 'ETIMEDOUT' }),
    new TypeError('private-device-code', {
      cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
    }),
  ])(
    'native connection timeouts retain bounded polling backoff',
    async (failure) => {
      const app = fixture([success]);
      let calls = 0;
      const fetcher = (async (input, init) => {
        if (String(input).endsWith('/token')) {
          calls += 1;
          if (calls === 1) {
            throw failure;
          }
        }
        return await fetch(input, init);
      }) as typeof fetch;
      try {
        const result = await loginWithDevice({
          ...app,
          fetch: fetcher,
          terminal,
        });
        expect(result.isOk()).toBe(true);
        expect(waits).toEqual([1000, 2000]);
        expect(app.prompts).toHaveLength(1);
        expect(app.writes).toHaveLength(1);
      } finally {
        app.stop();
      }
    }
  );

  test.each([false, true])(
    'a post-header body timeout backs off while retaining the issuer deadline (expires=%s)',
    async (expires) => {
      const app = fixture([success], expires ? { expires_in: 3 } : {});
      let calls = 0;
      const fetcher = (async (input, init) => {
        if (String(input).endsWith('/token')) {
          calls += 1;
        }
        if (String(input).endsWith('/token') && calls === 1) {
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.error(
                  new DOMException('private-device-code', 'TimeoutError')
                );
              },
            })
          );
        }
        return await fetch(input, init);
      }) as typeof fetch;
      try {
        const result = await loginWithDevice({
          ...app,
          fetch: fetcher,
          terminal,
        });
        expect(waits).toEqual([1000, 2000]);
        expect(app.prompts).toHaveLength(1);
        expect(app.requests.filter((path) => path === '/device')).toHaveLength(
          1
        );
        expect(JSON.stringify(result)).not.toContain('private-');
        if (expires) {
          expect(result.isErr()).toBe(true);
          if (result.isErr()) {
            expect(result.error.context?.['code']).toBe('device_code_expired');
          }
          expect(calls).toBe(1);
          expect(app.writes).toHaveLength(0);
        } else {
          expect(result.isOk()).toBe(true);
          expect(calls).toBe(2);
          expect(app.writes).toHaveLength(1);
        }
      } finally {
        app.stop();
      }
    }
  );

  test('the issuer deadline aborts a body stalled after response headers', async () => {
    mock.restore();
    setSystemTime();
    const app = fixture([success], { expires_in: 2 });
    let calls = 0;
    const fetcher = (async (input, init) => {
      if (String(input).endsWith('/token')) {
        calls += 1;
        return new Response(
          new ReadableStream({
            start(controller) {
              init?.signal?.addEventListener(
                'abort',
                () => {
                  controller.error(init.signal?.reason);
                },
                { once: true }
              );
            },
          })
        );
      }
      return await fetch(input, init);
    }) as typeof fetch;
    try {
      const result = await loginWithDevice({
        ...app,
        fetch: fetcher,
        terminal,
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe('device_code_expired');
      }
      expect(calls).toBe(1);
      expect(app.prompts).toHaveLength(1);
      expect(app.writes).toHaveLength(0);
    } finally {
      app.stop();
    }
  });

  test.each([
    { user_code: 'CODE\u001B[31m' },
    { verification_uri: 'https://issuer.example/verify\n' },
    // oxlint-disable-next-line eslint/no-script-url -- issuer navigation schemes must be rejected
    { verification_uri: 'javascript:alert(1)' },
    { verification_uri: 'http://untrusted.example/verify' },
    {
      verification_uri_complete:
        'https://issuer.example/verify?code=CODE\u001B',
    },
  ])(
    'unsafe presentation data is rejected before reaching the terminal',
    async (start) => {
      const app = fixture([success], start);
      try {
        const result = await loginWithDevice({ ...app, terminal });
        expect(result.isErr()).toBe(true);
        expect(app.prompts).toHaveLength(0);
        expect(app.requests).not.toContain('/token');
        expect(app.writes).toHaveLength(0);
      } finally {
        app.stop();
      }
    }
  );

  test('an unattended terminal fails before any issuer request', async () => {
    const app = fixture([success]);
    try {
      const result = await loginWithDevice({
        ...app,
        terminal: { ...terminal, interactive: false },
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe(
          'interactive_login_required'
        );
      }
      expect(app.requests).toHaveLength(0);
      expect(app.prompts).toHaveLength(0);
    } finally {
      app.stop();
    }
  });

  test('the client registration must permit the device grant', async () => {
    const app = fixture([success]);
    if (app.auth.adapter !== 'jwt' || !app.auth.login) {
      throw new Error('test config');
    }
    try {
      const result = await loginWithDevice({
        ...app,
        auth: {
          ...app.auth,
          login: { ...app.auth.login, grantTypes: ['authorization_code'] },
        },
        terminal,
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe('client_grant_unavailable');
      }
      expect(app.requests).not.toContain('/device');
      expect(app.prompts).toHaveLength(0);
    } finally {
      app.stop();
    }
  });

  test('cancelled presentation cannot leave polling or storage behind', async () => {
    const app = fixture([success]);
    const abort = new AbortController();
    try {
      const result = await loginWithDevice({
        ...app,
        abortSignal: abort.signal,
        onAuthorization: (prompt) => {
          app.onAuthorization(prompt);
          abort.abort();
          return Promise.withResolvers<never>().promise;
        },
        terminal,
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe('login_cancelled');
      }
      expect(app.requests).not.toContain('/token');
      expect(app.writes).toHaveLength(0);
    } finally {
      app.stop();
    }
  });

  test('presentation errors are redacted and stop before polling', async () => {
    const app = fixture([success]);
    try {
      const result = await loginWithDevice({
        ...app,
        onAuthorization: () => {
          throw new Error('private-device-code');
        },
        terminal,
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe('device_display_failed');
      }
      expect(JSON.stringify(result)).not.toContain('private-');
      expect(app.requests).not.toContain('/token');
    } finally {
      app.stop();
    }
  });

  test('a usable browser never silently switches to device when PKCE is unavailable', async () => {
    const app = fixture([success]);
    let opened = false;
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const uri = input instanceof Request ? input.url : String(input);
      if (uri.endsWith('/.well-known/openid-configuration')) {
        return Response.json({
          device_authorization_endpoint: `${app.issuer}/device`,
          grant_types_supported: [deviceGrant],
          issuer: app.issuer,
          token_endpoint: `${app.issuer}/token`,
          token_endpoint_auth_methods_supported: ['none'],
        });
      }
      return await fetch(input, init);
    }) as typeof fetch;
    try {
      const result = await login({
        ...app,
        fetch: fetcher,
        openBrowser: async () => {
          opened = true;
        },
        terminal: {
          canListenOnLoopback: true,
          canOpenBrowser: true,
          interactive: true,
        },
      });
      expect(result.isErr()).toBe(true);
      expect(opened).toBe(false);
      expect(app.prompts).toHaveLength(0);
      expect(app.requests).not.toContain('/device');
    } finally {
      app.stop();
    }
  });
  test('cancellation interrupts a real polling wait', async () => {
    mock.restore();
    setSystemTime();
    const app = fixture([success]);
    const abort = new AbortController();
    try {
      const result = await loginWithDevice({
        ...app,
        abortSignal: abort.signal,
        onAuthorization: (prompt) => {
          app.onAuthorization(prompt);
          setTimeout(() => abort.abort(), 10);
        },
        terminal,
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe('login_cancelled');
      }
      expect(app.requests).not.toContain('/token');
      expect(app.writes).toHaveLength(0);
    } finally {
      app.stop();
    }
  });

  test('the issuer deadline also expires a presentation callback that never settles', async () => {
    mock.restore();
    setSystemTime();
    const app = fixture([success], { expires_in: 1 });
    try {
      const result = await loginWithDevice({
        ...app,
        onAuthorization: (prompt) => {
          app.onAuthorization(prompt);
          return Promise.withResolvers<never>().promise;
        },
        terminal,
      });
      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.context?.['code']).toBe('device_code_expired');
      }
      expect(app.requests).not.toContain('/token');
      expect(app.writes).toHaveLength(0);
    } finally {
      app.stop();
    }
  });
});
