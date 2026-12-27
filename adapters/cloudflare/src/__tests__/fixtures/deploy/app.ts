import { createCloudflareOverlay } from '../../../facts.js';
import {
  cloudflareKv,
  cloudflareR2,
  cloudflareQueue,
  cloudflareD1,
} from '../../../index.js';
import { env, secret } from '@ontrails/config';
import { createDeployOverlay } from '@ontrails/deploy';
import { kv } from '@ontrails/kv';
import { store } from '@ontrails/store';
import { resource, queue, Result, schedule, trail, topo } from '@ontrails/core';
import { z } from 'zod';
const flags = cloudflareKv('flags', { binding: 'FLAGS' });
const sessions = kv('sessions');
const files = cloudflareR2('files', { binding: 'FILES' });
const jobs = cloudflareQueue('jobs', { binding: 'JOBS' });
const db = cloudflareD1(
  store({ notes: { identity: 'id', schema: z.object({ id: z.string() }) } }),
  { binding: 'DB', id: 'notes' }
);
const sharedDb = cloudflareD1(
  store({ items: { identity: 'id', schema: z.object({ id: z.string() }) } }),
  { binding: 'DB', id: 'items' }
);
const auth = resource('auth', {
  config: z.object({ token: secret(env(z.string(), 'API_TOKEN')) }),
  create: () => Result.ok({}),
  mock: () => ({}),
});
const consume = trail('job.consume', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  on: [
    queue('queue.jobs.received', { parse: z.object({}), queue: 'jobs' }),
    schedule('schedule.tick', { cron: '*/5 * * * *' }),
  ],
  output: z.object({}),
  resources: [flags, files, jobs, db, sharedDb, auth, sessions],
});
export const app = topo('typed-deploy-fixture', {
  auth,
  consume,
  db,
  files,
  flags,
  jobs,
  sessions,
  sharedDb,
});
const host = { assets: { binding: 'ASSETS' }, mcp: { path: '/mcp' } };
export const trailsOverlays = [
  createDeployOverlay(host),
  createCloudflareOverlay(host, { bindings: { sessions: 'SESSIONS' } }),
];
