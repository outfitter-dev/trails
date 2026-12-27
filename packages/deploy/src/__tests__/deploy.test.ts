import { describe, expect, test } from 'bun:test';
import { blob } from '@ontrails/blob';
import { env, secret } from '@ontrails/config';
import {
  queue,
  resource,
  Result,
  schedule,
  topo,
  trail,
  ValidationError,
  webhook,
} from '@ontrails/core';
import { kv } from '@ontrails/kv';
import { queueProducer } from '@ontrails/queue';
import { store } from '@ontrails/store';
import { jsonFile } from '@ontrails/store/jsonfile';
import { z } from 'zod';

import {
  createDeployOverlay,
  deployFactsSchema,
  deployOverlay,
  deriveDeployProviderNamespace,
} from '../index.js';

const flags = kv('flags');
const files = blob('files');
const jobs = queueProducer('jobs');
const notes = jsonFile(
  store({ notes: { identity: 'id', schema: z.object({ id: z.string() }) } }),
  { dir: './unused', id: 'notes' }
);
const api = resource('api', {
  config: z.object({
    region: env(z.string(), 'API_REGION'),
    token: secret(env(z.string(), 'API_TOKEN')),
  }),
  create: () => Result.ok({}),
  mock: () => ({}),
});

const sync = trail('job.sync', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  on: [
    schedule('schedule.nightly', {
      cron: ' 0  3 * * * ',
      timezone: 'Europe/Paris',
    }),
    queue('queue.jobs.received', { parse: z.object({}), queue: 'jobs' }),
    webhook('webhook.inbound', { parse: z.object({}), path: '/hooks/inbound' }),
  ],
  output: z.object({}),
  // `api` is declared only here, so the topo does not register it itself.
  resources: [api, flags],
});

const app = topo('deploy-facts', { files, flags, jobs, notes, sync });

describe('deployOverlay', () => {
  test('derives every neutral fact from the topo', () => {
    const facts = deployOverlay.derive(app);

    expect(facts).toEqual({
      endpoints: {},
      host: { assets: false, shape: 'fetch' },
      resources: [
        { resourceId: 'files', role: 'blob' },
        { resourceId: 'flags', role: 'kv' },
        { resourceId: 'jobs', role: 'queue' },
        { resourceId: 'notes', role: 'store' },
      ],
      secrets: [{ name: 'API_TOKEN', resourceId: 'api' }],
      triggers: {
        queues: [
          {
            queue: 'jobs',
            sourceId: 'queue.jobs.received',
            trailId: 'job.sync',
          },
        ],
        schedules: [
          {
            cron: '0 3 * * *',
            sourceId: 'schedule.nightly',
            timezone: 'Europe/Paris',
            trailId: 'job.sync',
          },
        ],
        webhooks: [
          {
            method: 'POST',
            path: '/hooks/inbound',
            sourceId: 'webhook.inbound',
            trailId: 'job.sync',
          },
        ],
      },
    });
    expect(deployFactsSchema.safeParse(facts).success).toBe(true);
  });

  test('includes the resources only a webhook verifier reads', () => {
    const signing = resource('signing', {
      config: z.object({ key: secret(env(z.string(), 'HOOK_KEY')) }),
      create: () => Result.ok({}),
      mock: () => ({}),
    });
    const seen = kv('hooks.seen');
    const receive = trail('hook.receive', {
      implementation: () => Result.ok({}),
      input: z.object({}),
      on: [
        webhook('webhook.hook.in', {
          parse: z.object({}),
          path: '/hooks/in',
          resources: [seen, signing],
          verify: () => Result.ok(),
        }),
      ],
      output: z.object({}),
    });
    const facts = deployOverlay.derive(topo('hooks', { receive }));

    expect(facts.resources).toEqual([{ resourceId: 'hooks.seen', role: 'kv' }]);
    expect(facts.secrets).toEqual([
      { name: 'HOOK_KEY', resourceId: 'signing' },
    ]);
  });

  test('includes what a declared resource depends on', () => {
    const signing = resource('signing', {
      config: z.object({ key: secret(env(z.string(), 'HOOK_KEY')) }),
      create: () => Result.ok({}),
      mock: () => ({}),
    });
    const verifier = resource('verifier', {
      create: () => Result.ok({}),
      mock: () => ({}),
      resources: { seen: kv('hooks.seen'), signing },
    });
    const receive = trail('hook.receive', {
      implementation: () => Result.ok({}),
      input: z.object({}),
      on: [
        webhook('webhook.hook.in', {
          parse: z.object({}),
          path: '/hooks/in',
          resources: [verifier],
          verify: () => Result.ok(),
        }),
      ],
      output: z.object({}),
    });
    const facts = deployOverlay.derive(topo('hooks', { receive }));

    expect(facts.resources).toEqual([{ resourceId: 'hooks.seen', role: 'kv' }]);
    expect(facts.secrets).toEqual([
      { name: 'HOOK_KEY', resourceId: 'signing' },
    ]);
  });

  test('gives the same facts whatever order the module exports', () => {
    const members = { files, flags, jobs, notes, sync };
    const reordered = topo(
      'deploy-facts',
      Object.fromEntries(Object.entries(members).toReversed())
    );

    expect(JSON.stringify(deployOverlay.derive(reordered))).toBe(
      JSON.stringify(deployOverlay.derive(app))
    );
  });

  test('names the provider of a target-locked resource', () => {
    const native = {
      ...kv('native'),
      targetLocked: 'acme',
    };

    expect(deployOverlay.derive(topo('locked', { native })).resources).toEqual([
      { resourceId: 'native', role: 'kv', targetLocked: { provider: 'acme' } },
    ]);
  });

  describe('with a config schema it cannot read', () => {
    const auth = resource('auth', {
      config: z.discriminatedUnion('adapter', [
        z.object({ adapter: z.literal('none') }),
        z.object({
          adapter: z.literal('jwt'),
          key: secret(env(z.string(), 'JWT_KEY')),
        }),
      ]),
      create: () => Result.ok({}),
      mock: () => ({}),
    });
    const opaque = topo('opaque', { auth });

    test('refuses to record a partial secret list', () => {
      expect(() => deployOverlay.derive(opaque)).toThrow(
        'Cannot derive secret names for resource "auth"'
      );
    });

    test('records the names the app states', () => {
      const secretsOf = (names: readonly string[]) =>
        createDeployOverlay({}, { secrets: { auth: names } }).derive(opaque)
          .secrets;

      expect(secretsOf(['JWT_KEY'])).toEqual([
        { name: 'JWT_KEY', resourceId: 'auth' },
      ]);
      expect(secretsOf([])).toEqual([]);
    });

    test('rejects a secret value without repeating it', () => {
      const overlay = createDeployOverlay(
        {},
        { secrets: { auth: ['s3cr3t-value'] } }
      );

      expect(() => overlay.derive(opaque)).toThrow(
        'must be environment variable names'
      );
      expect(() => overlay.derive(opaque)).not.toThrow('s3cr3t-value');
    });

    test('rejects names for a resource the app does not have', () => {
      const overlay = createDeployOverlay({}, { secrets: { atuh: ['KEY'] } });

      expect(() => overlay.derive(opaque)).toThrow('atuh');
    });
  });
});

describe('createDeployOverlay', () => {
  test('accepts the value a provider host takes and keeps only neutral facts', () => {
    const facts = createDeployOverlay({
      assets: { binding: 'ASSETS' },
      mcp: { path: '/mcp' },
    }).derive(app);

    expect(facts.host).toEqual({ assets: true, shape: 'fetch' });
    expect(facts.endpoints).toEqual({ mcp: { path: '/mcp' } });
  });

  test('records a long-running process host without assets', () => {
    const facts = createDeployOverlay({
      assets: false,
      shape: 'process',
    }).derive(app);

    expect(facts.host).toEqual({ assets: false, shape: 'process' });
  });

  test('rejects an MCP path that is not absolute', () => {
    expect(() => createDeployOverlay({ mcp: { path: 'mcp' } })).toThrow(
      ValidationError
    );
  });
});

describe('deriveDeployProviderNamespace', () => {
  test('nests a provider under deploy', () => {
    const namespace: 'deploy.cloudflare' =
      deriveDeployProviderNamespace('cloudflare');

    expect(namespace).toBe('deploy.cloudflare');
  });

  test.each(['', 'Fly', 'fly.io', '-fly'])('rejects %p', (provider) => {
    expect(() => deriveDeployProviderNamespace(provider)).toThrow(
      ValidationError
    );
  });
});
