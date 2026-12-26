import { expect, test } from 'bun:test';
import {
  AuthError,
  getWebhookHeader,
  Result,
  topo,
  trail,
  webhook,
} from '@ontrails/core';
import { z } from 'zod';

import { createWorkersHandler } from '../index.js';

const origin = 'https://worker.example.com';

for (const dynamic of [false, true]) {
  test(`Workers webhook renders OAuth admission challenges on ${dynamic ? 'dynamic' : 'exact'} ingress`, async () => {
    let executions = 0;
    let resolutions = 0;
    const input: z.ZodType = dynamic
      ? z.object({ body: z.object({ id: z.string() }), endpoint: z.string() })
      : z.object({ id: z.string() });
    const source = webhook('webhook.worker.received', {
      parse: input,
      path: dynamic ? '/hooks/:endpoint' : '/hooks/event',
      verify: (request) =>
        getWebhookHeader(request, 'x-signature') === 'valid'
          ? Result.ok()
          : Result.err(new AuthError('Signature rejected')),
    });
    const consume = trail('worker.consume', {
      implementation: () => {
        executions += 1;
        return Result.ok({});
      },
      input,
      on: [source],
      output: z.object({}),
      permit: { scopes: ['event:write'] },
    });
    const worker = createWorkersHandler(
      topo('worker-webhook-oauth', { consume }),
      {
        oauth: { issuer: 'https://issuer.example.com', resource: origin },
        resolvePermit: ({ bearerToken }) => {
          resolutions += 1;
          if (bearerToken === 'invalid') {
            return Result.err(new AuthError('Invalid token'));
          }
          return Result.ok(
            bearerToken === undefined
              ? null
              : {
                  actors: [],
                  id: 'client',
                  scopes: bearerToken.split(' '),
                }
          );
        },
      }
    );
    const path = dynamic ? '/hooks/account-42' : '/hooks/event';
    const send = (token?: string, signature = 'valid') =>
      worker.fetch(
        new Request(origin + path, {
          body: '{"id":"evt"}',
          headers: {
            'content-type': 'application/json',
            'x-signature': signature,
            ...(token === undefined
              ? {}
              : { Authorization: `Bearer ${token}` }),
          },
          method: 'POST',
        }),
        {}
      );
    const metadataUrl = `${origin}/.well-known/oauth-protected-resource${path}`;
    for (const [token, status, error] of [
      [undefined, 401, undefined],
      ['invalid', 401, 'invalid_token'],
      ['other:write', 403, 'insufficient_scope'],
    ] as const) {
      const response = await send(token);
      expect(response.status).toBe(status);
      expect(response.headers.get('WWW-Authenticate')).toBe(
        `Bearer resource_metadata="${metadataUrl}"${error === undefined ? '' : `, error="${error}"`}, scope="event:write"`
      );
    }
    expect(executions).toBe(0);
    const metadata = await worker.fetch(new Request(metadataUrl), {});
    expect(await metadata.json()).toMatchObject({
      resource: origin + path,
      scopes_supported: ['event:write'],
    });
    const accepted = await send('event:write');
    expect(accepted.status).toBe(dynamic ? 202 : 200);
    expect(executions).toBe(1);
    const before = resolutions;
    const badSignature = await send('invalid', 'bad');
    expect(badSignature.status).toBe(401);
    expect(badSignature.headers.get('WWW-Authenticate')).toBeNull();
    expect(resolutions).toBe(before);
  });
}
