/**
 * lookout on Cloudflare Workers: the same routes as `http.ts`, the store in
 * D1, and a Cron Trigger in place of the `dev.ts` interval.
 *
 * `trails.lock` records the `* * * * *` schedule on `probe.sweep`, the deploy
 * turns it into a Cron Trigger, and this handler runs the sweep each time it
 * fires. The status reads are public. Admin routes need the
 * `LOOKOUT_ADMIN_TOKEN` secret as a bearer token, and refuse every request
 * until it is set.
 *
 * With the `nodejs_compat` flag, Workers puts variables and secrets in
 * `process.env`, so `permits.ts` and `ctx.env` read them the way they do
 * locally.
 */

import { createWorkersHandler } from '@ontrails/cloudflare/workers';

import { graph } from './app.js';
import { resolveHttpPermit } from './permits.js';

export default createWorkersHandler(graph, {
  exclude: ['tracing.*'],
  resolvePermit: resolveHttpPermit,
});
