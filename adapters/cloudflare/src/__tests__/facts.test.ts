/**
 * Lock facts overlay tests.
 *
 * The load-bearing guarantees: `cloudflareOverlay.derive` finds every
 * env-bound resource visible on the topo, its output satisfies the
 * overlay's own schema, and derivation is deterministic — the same topo
 * always yields a deeply-equal, identically ordered value.
 */

import { describe, expect, test } from 'bun:test';
import { Result, resource, schedule, queue, topo, trail } from '@ontrails/core';
import { env, secret } from '@ontrails/config';
import { store as defineStore } from '@ontrails/store';
import { z } from 'zod';

import {
  CLOUDFLARE_CRON_REALIZATION,
  cloudflareOverlay,
  createCloudflareOverlay,
} from '../facts.js';
import { cloudflareD1 } from '../d1/index.js';
import { cloudflareEmail } from '../email/index.js';
import { registerEnvBinding } from '../env.js';
import { cloudflareKv } from '../kv/index.js';
import { cloudflareSecretsStoreSecret } from '../secrets/index.js';
import { cloudflareRateLimit } from '../rate-limit/index.js';
import { cloudflareQueue } from '../queues/index.js';
import { cloudflareR2 } from '../r2/index.js';

const flags = cloudflareKv('flags', { binding: 'FLAGS' });
const notesStore = defineStore({
  notes: {
    identity: 'id',
    schema: z.object({ body: z.string(), id: z.string() }),
  },
});

const showFlag = trail('flag.show', {
  implementation: async (input, ctx) => {
    const value = await flags.from(ctx).get(input.key);
    return Result.ok({ value });
  },
  input: z.object({ key: z.string() }),
  intent: 'read',
  output: z.object({ value: z.string().nullable() }),
  resources: [flags],
});

describe('cloudflareOverlay', () => {
  test('owns the cloudflare namespace', () => {
    expect(cloudflareOverlay.namespace).toBe('deploy.cloudflare');
  });

  test('derives env-bound resource bindings from the topo', () => {
    const app = topo('cf-facts', { flags, showFlag });

    expect(cloudflareOverlay.derive(app)).toEqual({
      bindings: [
        {
          binding: 'FLAGS',
          resourceId: 'flags',
          role: 'kv',
          targetLocked: true,
        },
      ],
      host: {},
      queueConsumers: [],
      requiredSecrets: [],
      schedules: [],
    });
  });

  test('derived facts satisfy the overlay schema', () => {
    const app = topo('cf-facts-schema', { flags, showFlag });

    const parsed = cloudflareOverlay.schema.safeParse(
      cloudflareOverlay.derive(app)
    );
    expect(parsed.success).toBe(true);
  });

  test('derives D1 store resources through the shared env binding registry', () => {
    const notes = cloudflareD1(notesStore, {
      binding: 'DB',
      id: 'notes.store',
    });
    const saveNote = trail('note.save', {
      implementation: async (input, ctx) =>
        Result.ok(await notes.from(ctx).notes.upsert(input)),
      input: z.object({ body: z.string(), id: z.string() }),
      intent: 'write',
      output: z.object({ body: z.string(), id: z.string() }),
      resources: [notes],
    });
    const app = topo('cf-facts-d1', { notes, saveNote });

    expect(cloudflareOverlay.derive(app)).toEqual({
      bindings: [
        {
          binding: 'DB',
          resourceId: 'notes.store',
          role: 'store',
          targetLocked: true,
        },
      ],
      host: {},
      queueConsumers: [],
      requiredSecrets: [],
      schedules: [],
    });
  });

  test('derives Queue producer resources through the shared env binding registry', () => {
    const jobs = cloudflareQueue<{ id: string }>('jobs', { binding: 'JOBS' });
    const enqueueJob = trail('job.enqueue', {
      implementation: async (input, ctx) => {
        await jobs.from(ctx).send(input);
        return Result.ok({ queued: true });
      },
      input: z.object({ id: z.string() }),
      intent: 'write',
      output: z.object({ queued: z.boolean() }),
      resources: [jobs],
    });
    const app = topo('cf-facts-queue', { enqueueJob, jobs });

    expect(cloudflareOverlay.derive(app)).toEqual({
      bindings: [
        {
          binding: 'JOBS',
          resourceId: 'jobs',
          role: 'queue',
          targetLocked: true,
        },
      ],
      host: {},
      queueConsumers: [],
      requiredSecrets: [],
      schedules: [],
    });
  });

  test('derives R2 bucket resources through the shared env binding registry', () => {
    const assets = cloudflareR2('assets', { binding: 'ASSETS' });
    const inspectAsset = trail('asset.inspect', {
      implementation: async (input, ctx) => {
        const object = await assets.from(ctx).head(input.key);
        return Result.ok({ size: object?.size ?? null });
      },
      input: z.object({ key: z.string() }),
      intent: 'read',
      output: z.object({ size: z.number().nullable() }),
      resources: [assets],
    });
    const app = topo('cf-facts-r2', { assets, inspectAsset });

    expect(cloudflareOverlay.derive(app)).toEqual({
      bindings: [
        {
          binding: 'ASSETS',
          resourceId: 'assets',
          role: 'blob',
          targetLocked: true,
        },
      ],
      host: {},
      queueConsumers: [],
      requiredSecrets: [],
      schedules: [],
    });
  });

  test('derives a Secrets Store resource with its secret name and no value', () => {
    const signing = cloudflareSecretsStoreSecret('signing', {
      binding: 'SIGNING_KEY',
      secretName: 'shared-signing-key',
    });
    const mail = cloudflareSecretsStoreSecret('mail', { binding: 'MAIL_KEY' });
    const app = topo('cf-facts-secrets-store', { mail, signing });

    expect(cloudflareOverlay.derive(app).bindings).toEqual([
      {
        binding: 'MAIL_KEY',
        resourceId: 'mail',
        secretName: 'MAIL_KEY',
        targetLocked: true,
      },
      {
        binding: 'SIGNING_KEY',
        resourceId: 'signing',
        secretName: 'shared-signing-key',
        targetLocked: true,
      },
    ]);
  });

  test('derives a rate limit, and refuses one Cloudflare cannot apply', () => {
    const factsFor = (limit: number) =>
      cloudflareOverlay.derive(
        topo('cf-facts-rate-limit', {
          searches: cloudflareRateLimit('searches', {
            binding: 'SEARCH_LIMIT',
            limit,
            period: 10,
          }),
        })
      ).bindings;

    expect(factsFor(20)).toEqual([
      {
        binding: 'SEARCH_LIMIT',
        rateLimit: { limit: 20, period: 10 },
        resourceId: 'searches',
        targetLocked: true,
      },
    ]);
    for (const limit of [0, 1.5]) {
      expect(() => factsFor(limit)).toThrow('Rate limit "searches" needs');
    }
  });

  test('derives the addresses an email binding allows', () => {
    const factsFor = (allowedSenderAddresses?: string[]) =>
      cloudflareOverlay.derive(
        topo('cf-facts-email', {
          mail: cloudflareEmail('mail', {
            allowedSenderAddresses,
            binding: 'EMAIL',
          }),
        })
      ).bindings;
    const fact = { binding: 'EMAIL', resourceId: 'mail', targetLocked: true };

    expect(factsFor()).toEqual([{ ...fact, email: {} }]);
    expect(factsFor(['trips@example.com'])).toEqual([
      { ...fact, email: { allowedSenderAddresses: ['trips@example.com'] } },
    ]);
    expect(() => factsFor([])).toThrow('Email resource "mail" has an empty');
  });

  test('derive is deterministic: same topo, deeply-equal and identically ordered facts', () => {
    const sessions = cloudflareKv('sessions', { binding: 'SESSIONS' });
    const app = topo('cf-facts-deterministic', { flags, sessions, showFlag });

    const first = cloudflareOverlay.derive(app);
    const second = cloudflareOverlay.derive(app);

    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(first.bindings.map((entry) => entry.resourceId)).toEqual([
      'flags',
      'sessions',
    ]);
  });

  test('finds trail-declared env-bound resources not exported from the module', () => {
    const app = topo('cf-facts-trail-declared', { showFlag });

    expect(cloudflareOverlay.derive(app)).toEqual({
      bindings: [
        {
          binding: 'FLAGS',
          resourceId: 'flags',
          role: 'kv',
          targetLocked: true,
        },
      ],
      host: {},
      queueConsumers: [],
      requiredSecrets: [],
      schedules: [],
    });
  });

  test('a topo with no env-bound resources yields empty bindings', () => {
    const ping = trail('ping', {
      implementation: () => Result.ok({ pong: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ pong: z.boolean() }),
    });
    const app = topo('cf-facts-empty', { ping });

    expect(cloudflareOverlay.derive(app)).toEqual({
      bindings: [],
      host: {},
      queueConsumers: [],
      requiredSecrets: [],
      schedules: [],
    });
  });

  test('derives schedule() sources with normalized crons and the UTC-only realization', () => {
    const heartbeat = schedule('schedule.heartbeat', {
      cron: '*/5   *  * * *',
    });
    const nightly = schedule('schedule.nightly', {
      cron: '0 3 * * *',
      timezone: 'America/Chicago',
    });
    const beat = trail('heartbeat.record', {
      implementation: () => Result.ok({ beat: true }),
      input: z.object({}),
      on: [heartbeat],
      output: z.object({ beat: z.boolean() }),
    });
    const sweep = trail('sweep.run', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [nightly],
      output: z.object({ ok: z.boolean() }),
    });
    const app = topo('cf-facts-schedules', { beat, sweep });

    expect(cloudflareOverlay.derive(app)).toEqual({
      bindings: [],
      host: {},
      queueConsumers: [],
      requiredSecrets: [],
      schedules: [
        {
          cron: '*/5 * * * *',
          realization: CLOUDFLARE_CRON_REALIZATION,
          sourceId: 'schedule.heartbeat',
          trailId: 'heartbeat.record',
        },
        {
          cron: '0 3 * * *',
          realization: CLOUDFLARE_CRON_REALIZATION,
          sourceId: 'schedule.nightly',
          timezone: 'America/Chicago',
          trailId: 'sweep.run',
        },
      ],
    });
    expect(
      cloudflareOverlay.schema.safeParse(cloudflareOverlay.derive(app)).success
    ).toBe(true);
  });

  test('schedule facts are ordered by trail id, source id, then cron', () => {
    const a = schedule('schedule.a', { cron: '1 * * * *' });
    const b = schedule('schedule.b', { cron: '2 * * * *' });
    const zeta = trail('zeta.run', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [b, a],
      output: z.object({ ok: z.boolean() }),
    });
    const alpha = trail('alpha.run', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [b],
      output: z.object({ ok: z.boolean() }),
    });
    const app = topo('cf-facts-schedule-order', { alpha, zeta });
    const first = cloudflareOverlay.derive(app);
    expect(JSON.stringify(cloudflareOverlay.derive(app))).toBe(
      JSON.stringify(first)
    );
    expect(
      first.schedules.map((entry) => `${entry.trailId}:${entry.sourceId}`)
    ).toEqual([
      'alpha.run:schedule.b',
      'zeta.run:schedule.a',
      'zeta.run:schedule.b',
    ]);
  });
});

test('records deployment roles, queue consumers, host settings and only secret names', () => {
  const token = secret(env(z.string(), 'API_TOKEN'));
  const auth = resource('auth', {
    config: z.object({ token }),
    create: () => Result.ok({}),
    mock: () => ({}),
  });
  const source = queue('queue.job.received', {
    parse: z.object({}),
    queue: 'jobs',
  });
  const jobs = cloudflareQueue('jobs', { binding: 'JOBS' });
  const consume = trail('job.consume', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    on: [source],
    output: z.object({}),
    resources: [auth, jobs],
  });
  const host = { assets: { binding: 'ASSETS' }, mcp: { path: '/mcp' } };
  const overlay = createCloudflareOverlay(host);
  const facts = overlay.derive(topo('deploy-fixture', { consume }));
  expect(facts).toMatchObject({
    bindings: [
      {
        binding: 'JOBS',
        resourceId: 'jobs',
        role: 'queue',
        targetLocked: true,
      },
    ],
    host,
    queueConsumers: [
      { queue: 'jobs', sourceId: 'queue.job.received', trailId: 'job.consume' },
    ],
    requiredSecrets: [{ name: 'API_TOKEN', resourceId: 'auth' }],
  });
  expect(overlay.schema.safeParse(facts).success).toBe(true);
});

test('ignores archived version bindings and secrets while preserving current resource precedence', () => {
  const legacyFlags = cloudflareKv('flags', { binding: 'LEGACY_FLAGS' });
  const retired = resource('retired', {
    config: z.object({ token: secret(env(z.string(), 'RETIRED_TOKEN')) }),
    create: () => Result.ok({}),
    mock: () => ({}),
  });
  const versioned = trail('versioned', {
    implementation: () => Result.ok({}),
    input: z.object({}),
    output: z.object({}),
    resources: [flags],
    version: 3,
    versions: {
      1: {
        implementation: () => Result.ok({}),
        input: z.object({}),
        output: z.object({}),
        resources: [legacyFlags, retired],
        status: { state: 'archived' },
      },
      2: {
        implementation: () => Result.ok({}),
        input: z.object({}),
        output: z.object({}),
        resources: [legacyFlags],
      },
    },
  });
  const facts = cloudflareOverlay.derive(
    topo('versions-facts', { flags, versioned })
  );
  expect(facts.bindings).toEqual([
    { binding: 'FLAGS', resourceId: 'flags', role: 'kv', targetLocked: true },
  ]);
  expect(facts.requiredSecrets).toEqual([]);
});

test("reads a custom binding's role from its field, then its older metadata", () => {
  const outbox = (fields: object) => {
    const definition = {
      ...resource('outbox', {
        create: () => Result.ok({}),
        meta: { 'cloudflare.service': 'queues' },
        mock: () => ({}),
      }),
      ...fields,
    };
    registerEnvBinding(definition, {
      binding: 'OUTBOX',
      fromEnv: () => Result.ok({}),
    });
    return cloudflareOverlay.derive(topo('custom-binding', { definition }))
      .bindings[0]?.role;
  };

  expect(outbox({})).toBe('queue');
  expect(outbox({ role: 'kv' })).toBe('kv');
});
