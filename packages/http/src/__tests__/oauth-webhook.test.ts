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

import { deriveHttpRoutes } from '../build.js';
import { createFetchHandler } from '../fetch.js';

const origin = 'https://api.example.com';
const oauth = { issuer: 'https://issuer.example.com', resource: origin };
const resolvePermit = ({
  bearerToken,
}: {
  bearerToken?: string | undefined;
}) => {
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
};
const request = (
  path: string,
  token?: string,
  body = '{"id":"evt"}',
  signature = 'valid'
) =>
  new Request(origin + path, {
    body,
    headers: {
      'content-type': 'application/json',
      'x-signature': signature,
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
    method: 'POST',
  });

for (const dynamic of [false, true]) {
  test(`webhook OAuth admission preserves signature and parse ordering on ${dynamic ? 'dynamic' : 'exact'} routes`, async () => {
    let executions = 0;
    let resolutions = 0;
    const input: z.ZodType = dynamic
      ? z.object({ body: z.object({ id: z.string() }), endpoint: z.string() })
      : z.object({ id: z.string() });
    const source = webhook('webhook.event.received', {
      parse: input,
      path: dynamic ? '/hooks/:endpoint' : '/hooks/event',
      verify: (incoming) =>
        getWebhookHeader(incoming, 'x-signature') === 'valid'
          ? Result.ok()
          : Result.err(new AuthError('Signature rejected')),
    });
    const consume = trail('event.consume', {
      implementation: () => {
        executions += 1;
        return Result.ok({ accepted: true });
      },
      input,
      on: [source],
      output: z.object({ accepted: z.boolean() }),
      permit: { scopes: ['event:write'] },
    });
    const graph = topo('webhook-oauth', { consume });
    const app = createFetchHandler(graph, {
      oauth,
      resolvePermit: (candidate) => {
        resolutions += 1;
        return resolvePermit(candidate);
      },
    });
    const path = dynamic ? '/hooks/account-42' : '/hooks/event';
    const expectedMetadata = `${origin}/.well-known/oauth-protected-resource${path}`;
    for (const [token, status, error] of [
      [undefined, 401, undefined],
      ['invalid', 401, 'invalid_token'],
      ['other:write', 403, 'insufficient_scope'],
    ] as const) {
      const response = await app(request(path, token));
      expect(response.status).toBe(status);
      expect(response.headers.get('WWW-Authenticate')).toBe(
        `Bearer resource_metadata="${expectedMetadata}"${error === undefined ? '' : `, error="${error}"`}, scope="event:write"`
      );
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    }
    expect(executions).toBe(0);
    const metadata = await app(new Request(expectedMetadata));
    expect(await metadata.json()).toMatchObject({
      resource: origin + path,
      scopes_supported: ['event:write'],
    });
    const accepted = await app(request(path, 'event:write'));
    expect(accepted.status).toBe(dynamic ? 202 : 200);
    expect(accepted.headers.get('Cache-Control')).toBe('private, no-store');
    expect(executions).toBe(1);
    const before = resolutions;
    const badSignature = await app(
      request(path, 'invalid', '{"id":"evt"}', 'bad')
    );
    expect(badSignature.status).toBe(401);
    expect(badSignature.headers.get('WWW-Authenticate')).toBeNull();
    const badPayload = await app(request(path, 'invalid', '{"wrong":"shape"}'));
    expect(badPayload.status).toBe(400);
    expect(badPayload.headers.get('WWW-Authenticate')).toBeNull();
    expect(resolutions).toBe(before);

    const legacy = createFetchHandler(graph, { resolvePermit });
    const absent = await legacy(request(path));
    expect(absent.status).toBe(403);
    expect(absent.headers.get('WWW-Authenticate')).toBeNull();
  });
}

test('webhook fan-out preserves consumer scopes, attempts and the first-error challenge', async () => {
  const input = z.object({ id: z.string() });
  const source = webhook('webhook.fanout.received', {
    parse: input,
    path: '/hooks/fanout',
  });
  const calls: string[] = [];
  const first = trail('a.first', {
    implementation: () => {
      calls.push('first');
      return Result.err(new AuthError('Application error'));
    },
    input,
    on: [source],
    output: z.object({}),
    permit: { scopes: ['first:write'] },
  });
  const second = trail('b.second', {
    implementation: () => {
      calls.push('second');
      return Result.ok({});
    },
    input,
    on: [source],
    output: z.object({}),
    permit: { scopes: ['second:write'] },
  });
  const graph = topo('fanout-oauth', { first, second });
  const [webhookRoute] = deriveHttpRoutes(graph, { resolvePermit }).unwrap();
  expect(webhookRoute?.webhookTrails?.map((entry) => entry.id)).toEqual([
    'a.first',
    'b.second',
  ]);
  const app = createFetchHandler(graph, { oauth, resolvePermit });
  const metadata = await app(
    new Request(`${origin}/.well-known/oauth-protected-resource/hooks/fanout`)
  );
  expect(await metadata.json()).toMatchObject({
    scopes_supported: ['first:write', 'second:write'],
  });

  const absent = await app(request('/hooks/fanout'));
  expect(absent.status).toBe(401);
  expect(absent.headers.get('WWW-Authenticate')).toContain(
    'scope="first:write"'
  );
  expect(calls).toEqual([]);

  const firstDenied = await app(request('/hooks/fanout', 'second:write'));
  expect(firstDenied.status).toBe(403);
  expect(firstDenied.headers.get('WWW-Authenticate')).toContain(
    'scope="first:write"'
  );
  expect(calls).toEqual(['second']);

  calls.length = 0;
  const laterDenied = await app(request('/hooks/fanout', 'first:write'));
  expect(laterDenied.status).toBe(401);
  expect(laterDenied.headers.get('WWW-Authenticate')).toBeNull();
  expect(calls).toEqual(['first']);
  expect(laterDenied.headers.get('Cache-Control')).toBe('private, no-store');
  calls.length = 0;
  const allAdmitted = await app(
    request('/hooks/fanout', 'first:write second:write')
  );
  expect(allAdmitted.status).toBe(401);
  expect(allAdmitted.headers.get('WWW-Authenticate')).toBeNull();
  expect(calls).toEqual(['first', 'second']);
});
