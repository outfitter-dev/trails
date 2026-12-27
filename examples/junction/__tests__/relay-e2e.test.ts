/**
 * End-to-end relay: a signed webhook arrives over HTTP through the
 * `webhook.inbound` activation source (`POST /hooks/:endpointId`),
 * verification passes against the endpoint's stored secret, the event is
 * recorded, `event.received` fires, `relay.dispatch` matches the enabled
 * route, and `delivery.send` POSTs the payload to the target — all
 * offline against the mocked store and outbound client.
 */

import { describe, expect, test } from 'bun:test';

import { NetworkError, run } from '@ontrails/core';

import { graph } from '../src/app.js';
import { authConfigValues } from '../src/permits.js';
import { createMockOutboundClient } from '../src/resources/outbound-http.js';
import { relayQueueResource } from '../src/resources/relay-queue.js';
import { mockEndpoints } from '../src/resources/relay-store.fixtures.js';
import { relayStoreResource } from '../src/resources/relay-store.js';
import { createServerApp } from '../src/server.js';
import { signPayload } from '../src/verify.js';

const githubSecret = mockEndpoints[0].secret;

const setup = () => {
  const client = createMockOutboundClient();
  const store = relayStoreResource.mock?.();
  if (store === undefined || store instanceof Promise) {
    throw new Error('relay store must expose a synchronous mock factory');
  }
  const app = createServerApp({
    resources: { 'junction.http': client, 'junction.store': store },
  });
  return { app, client, store };
};

describe('receive → route → delivery', () => {
  test('a validly signed webhook is stored, relayed, and delivered', async () => {
    const { app, client, store } = setup();
    const rawBody = JSON.stringify({
      action: 'opened',
      repository: 'outfitter-dev/trails',
    });
    const response = await app.request('/hooks/ep_github_demo', {
      body: rawBody,
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'pull_request',
        'x-hub-signature-256': signPayload('github', {
          rawBody,
          secret: githubSecret,
        }),
      },
      method: 'POST',
    });

    expect(response.status).toBe(202);
    const { data } = (await response.json()) as {
      data: { eventId: string; signatureValid: boolean };
    };
    expect(data.signatureValid).toBe(true);

    const event = await store.event.get(data.eventId);
    expect(event?.status).toBe('relayed');
    expect(event?.payload).toEqual({
      action: 'opened',
      repository: 'outfitter-dev/trails',
    });

    const deliveries = await store.delivery.list({ eventId: data.eventId });
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]?.status).toBe('delivered');
    expect(deliveries[0]?.targetId).toBe('tgt_logbook');

    const call = client.calls.find((entry) => entry.url.endsWith('/logbook'));
    expect(call?.body).toBe(rawBody);
  });

  test('a tampered signature returns 401 and records the dead event', async () => {
    const { app, client, store } = setup();
    const rawBody = JSON.stringify({ action: 'opened' });
    const response = await app.request('/hooks/ep_github_demo', {
      body: rawBody,
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': `sha256=${'0'.repeat(64)}`,
      },
      method: 'POST',
    });

    expect(response.status).toBe(401);
    const events = await store.event.list({ endpointId: 'ep_github_demo' });
    const dead = events.find((event) => !event.signatureValid);
    expect(dead?.status).toBe('dead');
    expect(client.calls).toHaveLength(0);
  });

  test('an unknown endpoint returns 404', async () => {
    const { app } = setup();
    const response = await app.request('/hooks/ep_missing', {
      body: '{}',
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    });
    expect(response.status).toBe(404);
  });

  test('a filtered route only relays matching payloads', async () => {
    const { app, client } = setup();
    const rawBody = JSON.stringify({
      id: 'evt_1',
      type: 'payment_intent.failed',
    });
    const response = await app.request('/hooks/ep_stripe_demo', {
      body: rawBody,
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signPayload('stripe', {
          rawBody,
          secret: 'whsec_test_junction_secret',
          timestamp: 1_751_500_000,
        }),
      },
      method: 'POST',
    });
    expect(response.status).toBe(202);
    expect(client.calls).toHaveLength(0);
  });
});

describe('overlap and failure', () => {
  test('two dispatches of one event share a delivery and its ID', async () => {
    const { client, store } = setup();
    const event = await store.event.insert({
      endpointId: 'ep_github_demo',
      headers: { 'x-github-event': 'push' },
      payload: { action: 'push' },
      receivedAt: '2026-07-02T00:00:00.000Z',
      signatureValid: true,
      status: 'received',
    });
    const relayEvent = () =>
      run(
        graph,
        'relay.dispatch',
        { endpointId: event.endpointId, eventId: event.id },
        { resources: { 'junction.http': client, 'junction.store': store } }
      );

    const results = await Promise.all([relayEvent(), relayEvent()]);

    expect(results.map((result) => result.isOk())).toEqual([true, true]);
    const deliveries = await store.delivery.list({ eventId: event.id });
    expect(deliveries).toHaveLength(1);
    expect(client.calls).toHaveLength(2);
    expect(
      new Set(client.calls.map(({ headers }) => headers['x-junction-delivery']))
    ).toEqual(new Set([deliveries[0]?.id]));
  });

  test('a store failure during a delivery leaves the event to be repeated', async () => {
    const { client, store } = setup();
    const event = await store.event.insert({
      endpointId: 'ep_github_demo',
      headers: { 'x-github-event': 'push' },
      payload: { action: 'push' },
      receivedAt: '2026-07-02T00:00:00.000Z',
      signatureValid: true,
      status: 'received',
    });
    const lost = new NetworkError('Database connection lost');
    let failures = 1;
    const flakyStore = {
      ...store,
      delivery: {
        ...store.delivery,
        insert: async (input: Parameters<typeof store.delivery.insert>[0]) => {
          if (failures > 0) {
            failures -= 1;
            throw lost;
          }
          return await store.delivery.insert(input);
        },
      },
    };
    const relayEvent = () =>
      run(
        graph,
        'relay.dispatch',
        { endpointId: event.endpointId, eventId: event.id },
        { resources: { 'junction.http': client, 'junction.store': flakyStore } }
      );

    const first = await relayEvent();
    expect(first.isErr() && first.error.cause).toBe(lost);
    const waiting = await store.event.get(event.id);
    expect(waiting?.status).toBe('received');
    expect(client.calls).toHaveLength(0);

    const second = await relayEvent();
    expect(second.isOk()).toBe(true);
    const relayed = await store.event.get(event.id);
    expect(relayed?.status).toBe('relayed');
    expect(client.calls).toHaveLength(1);
  });

  test('a target that cannot be reached does not fail the dispatch', async () => {
    const { client, store } = setup();
    const unreachable = await store.target.get('tgt_unreachable');
    await store.target.update('tgt_logbook', { url: unreachable?.url ?? '' });

    const result = await run(
      graph,
      'relay.dispatch',
      { endpointId: 'ep_github_demo', eventId: 'evt_seed_push' },
      { resources: { 'junction.http': client, 'junction.store': store } }
    );

    expect(result.isOk() && result.value).toMatchObject({
      dispatched: 0,
      matched: 1,
    });
    const event = await store.event.get('evt_seed_push');
    expect(event?.status).toBe('relayed');
  });

  test('a delivery with an older ID keeps it when it is retried', async () => {
    const { client, store } = setup();
    const seeded = await store.delivery.get('dlv_seed_failed');
    await store.target.update(seeded?.targetId ?? '', {
      url: 'http://localhost:9999/relay',
    });

    const result = await run(
      graph,
      'delivery.retry',
      { id: 'dlv_seed_failed' },
      {
        permit: { actors: [], id: 'ops', scopes: ['relay:write'] },
        resources: { 'junction.http': client, 'junction.store': store },
      }
    );

    expect(result.isOk() && result.value).toMatchObject({
      attempts: (seeded?.attempts ?? 0) + 1,
      id: 'dlv_seed_failed',
      status: 'delivered',
    });
  });

  test('a queue that refuses an event reports its own error', async () => {
    const refusal = new NetworkError('Queue unavailable');
    const result = await run(
      graph,
      'relay.enqueue',
      { endpointId: 'ep_github_demo', eventId: 'evt_seed_push' },
      {
        resources: {
          [relayQueueResource.id]: {
            send: () => {
              throw refusal;
            },
          },
        },
      }
    );
    expect(result.isErr() && result.error).toBe(refusal);
  });

  test('an empty secret is refused instead of replaced by the local one', () => {
    const before = process.env['JUNCTION_JWT_SECRET'];
    process.env['JUNCTION_JWT_SECRET'] = '';
    try {
      expect(authConfigValues).toThrow('JUNCTION_JWT_SECRET');
    } finally {
      if (before === undefined) {
        delete process.env['JUNCTION_JWT_SECRET'];
      } else {
        process.env['JUNCTION_JWT_SECRET'] = before;
      }
    }
  });
});
