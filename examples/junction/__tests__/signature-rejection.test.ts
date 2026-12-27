/**
 * Defensive regressions: events that failed webhook signature verification
 * remain ineligible for replay, relay dispatch, and delivery retry across
 * every surface, emitting zero signals and zero outbound deliveries.
 */

import { describe, expect, test } from 'bun:test';

import { PermitError, Result, ValidationError, run } from '@ontrails/core';
import type { BasePermit, ComposeFn } from '@ontrails/core';
import { createMcpHarness } from '@ontrails/testing/mcp';

import { graph } from '../src/app.js';
import {
  authConfigValues,
  jwtSecret,
  resolveMcpPermit,
} from '../src/permits.js';
import { createMockOutboundClient } from '../src/resources/outbound-http.js';
import { mockEndpoints } from '../src/resources/relay-store.fixtures.js';
import { relayStoreResource } from '../src/resources/relay-store.js';
import { createServerApp } from '../src/server.js';
import { mintToken } from '../src/tokens.js';
import { signPayload } from '../src/verify.js';

const secret = jwtSecret();
const adminToken = mintToken({ role: 'admin', secret });
const viewerToken = mintToken({ role: 'viewer', secret });
const adminPermit: BasePermit = {
  actors: [],
  id: 'test-admin',
  scopes: ['relay:read', 'relay:write'],
};
const githubSecret = mockEndpoints[0].secret;

const setup = () => {
  const client = createMockOutboundClient();
  const store = relayStoreResource.mock?.();
  if (store === undefined || store instanceof Promise) {
    throw new Error('relay store must expose a synchronous mock factory');
  }
  const resources = {
    'junction.http': client,
    'junction.store': store,
  };
  const app = createServerApp({ resources });
  return { app, client, resources, store };
};

describe('signature rejection across stored-event lifecycle', () => {
  describe('event.replay', () => {
    test('rejects replaying an ingress-rejected event over HTTP with zero deliveries', async () => {
      const { app, client, store } = setup();
      const ingest = await app.request('/hooks/ep_github_demo', {
        body: JSON.stringify({ action: 'opened' }),
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': `sha256=${'0'.repeat(64)}`,
        },
        method: 'POST',
      });
      expect(ingest.status).toBe(401);

      const events = await store.event.list({ endpointId: 'ep_github_demo' });
      const rejected = events.find((event) => !event.signatureValid);
      expect(rejected).toBeDefined();
      if (!rejected) {
        return;
      }

      const replayResponse = await app.request('/api/event/replay', {
        body: JSON.stringify({ id: rejected.id }),
        headers: {
          authorization: `Bearer ${adminToken}`,
          'content-type': 'application/json',
        },
        method: 'POST',
      });
      expect(replayResponse.status).toBe(400);

      const errorBody = (await replayResponse.json()) as {
        error: { category: string; code: string };
      };
      expect(errorBody.error.category).toBe('validation');
      expect(errorBody.error.code).toBe('ValidationError');

      const storedAfter = await store.event.get(rejected.id);
      expect(storedAfter?.status).toBe('dead');
      expect(await store.delivery.list({ eventId: rejected.id })).toHaveLength(
        0
      );
      expect(client.calls).toHaveLength(0);
    });

    test('rejects replaying an unverified event over MCP with zero deliveries', async () => {
      const { client, resources, store } = setup();
      const unverified = await store.event.insert({
        endpointId: 'ep_github_demo',
        headers: { 'x-github-event': 'push' },
        payload: { action: 'push' },
        receivedAt: '2026-07-02T00:00:00.000Z',
        signatureValid: false,
        status: 'dead',
      });

      const harness = createMcpHarness({
        configValues: authConfigValues(),
        extra: { authorization: `Bearer ${adminToken}` },
        graph,
        resolvePermit: resolveMcpPermit,
        resources,
      });

      const result = await harness.callTool('junction_event_replay', {
        id: unverified.id,
      });
      expect(result.isError).toBe(true);
      expect(
        await store.delivery.list({ eventId: unverified.id })
      ).toHaveLength(0);
      expect(client.calls).toHaveLength(0);
    });

    test('emits zero signals when replaying an unverified stored event via run()', async () => {
      const { client, resources, store } = setup();
      const unverified = await store.event.insert({
        endpointId: 'ep_github_demo',
        headers: { 'x-github-event': 'push' },
        payload: { action: 'push' },
        receivedAt: '2026-07-02T00:00:00.000Z',
        signatureValid: false,
        status: 'dead',
      });

      const fired: { signal: unknown; payload: unknown }[] = [];
      const result = await run(
        graph,
        'event.replay',
        { id: unverified.id },
        {
          ctx: {
            fire: async (signal, payload) => {
              fired.push({ payload, signal });
            },
            permit: adminPermit,
          },
          resources,
        }
      );

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
      expect(fired).toHaveLength(0);
      expect(
        await store.delivery.list({ eventId: unverified.id })
      ).toHaveLength(0);
      expect(client.calls).toHaveLength(0);
    });

    test('still replays valid events and enforces relay:write permits', async () => {
      const { app, client, resources, store } = setup();

      const viewerAttempt = await app.request('/api/event/replay', {
        body: JSON.stringify({ id: 'evt_seed_push' }),
        headers: {
          authorization: `Bearer ${viewerToken}`,
          'content-type': 'application/json',
        },
        method: 'POST',
      });
      expect(viewerAttempt.status).toBe(403);

      const viewerDenied = await run(
        graph,
        'event.replay',
        { id: 'evt_seed_invalid' },
        {
          ctx: {
            permit: { actors: [], id: 'viewer', scopes: ['relay:read'] },
          },
          resources,
        }
      );
      expect(viewerDenied.isErr()).toBe(true);
      if (viewerDenied.isErr()) {
        expect(viewerDenied.error).toBeInstanceOf(PermitError);
      }

      const rawBody = JSON.stringify({
        action: 'synchronize',
        repository: 'outfitter-dev/trails',
      });
      const ingest = await app.request('/hooks/ep_github_demo', {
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
      expect(ingest.status).toBe(202);
      const { data } = (await ingest.json()) as {
        data: { eventId: string };
      };
      expect(client.calls).toHaveLength(1);

      const replay = await app.request('/api/event/replay', {
        body: JSON.stringify({ id: data.eventId }),
        headers: {
          authorization: `Bearer ${adminToken}`,
          'content-type': 'application/json',
        },
        method: 'POST',
      });
      expect(replay.status).toBe(200);
      expect(client.calls).toHaveLength(2);
      const stored = await store.event.get(data.eventId);
      expect(stored?.status).toBe('relayed');
    });
  });

  describe('relay.dispatch', () => {
    test('refuses to compose delivery.send for an unverified stored event', async () => {
      const { client, resources, store } = setup();
      const unverified = await store.event.insert({
        endpointId: 'ep_github_demo',
        headers: { 'x-github-event': 'push' },
        payload: { action: 'push' },
        receivedAt: '2026-07-02T00:00:00.000Z',
        signatureValid: false,
        status: 'dead',
      });

      const composed: { trail: unknown; input: unknown }[] = [];
      const composeSpy = (async (trailOrCalls: unknown, input?: unknown) => {
        composed.push({ input, trail: trailOrCalls });
        return Array.isArray(trailOrCalls)
          ? []
          : Result.err(new ValidationError('unexpected compose'));
      }) as ComposeFn;
      const result = await run(
        graph,
        'relay.dispatch',
        { endpointId: unverified.endpointId, eventId: unverified.id },
        {
          ctx: {
            compose: composeSpy,
            permit: adminPermit,
          },
          resources,
        }
      );

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
      expect(composed).toHaveLength(0);
      expect(
        await store.delivery.list({ eventId: unverified.id })
      ).toHaveLength(0);
      expect(client.calls).toHaveLength(0);
      const storedAfter = await store.event.get(unverified.id);
      expect(storedAfter?.status).toBe('dead');
    });

    test('still dispatches verified events across matching enabled routes', async () => {
      const { client, resources, store } = setup();
      const verified = await store.event.insert({
        endpointId: 'ep_github_demo',
        headers: { 'x-github-event': 'push' },
        payload: { action: 'push' },
        receivedAt: '2026-07-02T00:00:00.000Z',
        signatureValid: true,
        status: 'received',
      });

      const result = await run(
        graph,
        'relay.dispatch',
        { endpointId: verified.endpointId, eventId: verified.id },
        { ctx: { permit: adminPermit }, resources }
      );

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value).toEqual({
          dispatched: 1,
          eventId: verified.id,
          matched: 1,
        });
      }
      expect(client.calls).toHaveLength(1);
      const storedAfter = await store.event.get(verified.id);
      expect(storedAfter?.status).toBe('relayed');
    });
  });

  describe('delivery.retry', () => {
    test('refuses to re-deliver an event that failed signature verification', async () => {
      const { client, resources, store } = setup();
      const unverified = await store.event.insert({
        endpointId: 'ep_github_demo',
        headers: { 'x-github-event': 'push' },
        payload: { action: 'push' },
        receivedAt: '2026-07-02T00:00:00.000Z',
        signatureValid: false,
        status: 'dead',
      });
      const seededDelivery = await store.delivery.insert({
        attempts: 1,
        eventId: unverified.id,
        id: `${unverified.id}:tgt_logbook`,
        lastError: 'prior failure',
        status: 'failed',
        targetId: 'tgt_logbook',
      });

      const result = await run(
        graph,
        'delivery.retry',
        { id: seededDelivery.id },
        { ctx: { permit: adminPermit }, resources }
      );

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
      expect(client.calls).toHaveLength(0);
    });
  });
});
