/**
 * Cloudflare Worker entry point for switchback.
 *
 * The Worker only reads: flags are published to KV from the committed file.
 * It has no sign-in, so it leaves out every trail that changes a flag, and the
 * evaluation log, which would show one caller's subjects to another.
 */

import { createWorkersHandler } from '@ontrails/cloudflare/workers';
import { createFetchHandler } from '@ontrails/mcp/fetch';

import { app } from './app.js';
import { workerHost } from './cloudflare.js';

// MCP answers only on the hostnames listed here. Add your Worker's own.
const allowedHosts = ['localhost', '127.0.0.1', 'switchback.example.com'];

export default createWorkersHandler(app, {
  host: workerHost,
  include: ['flag.evaluate', 'flag.get', 'flag.list'],
  mcp: (context) => createFetchHandler(app, { ...context, allowedHosts }).fetch,
});
