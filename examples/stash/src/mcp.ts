/**
 * MCP entry point for stash — the hero surface.
 *
 * Usage:
 *   bun run src/mcp.ts
 */

import { surface } from '@ontrails/mcp';

import { graph } from './app.js';
import {
  createStashMcpResolvePermit,
  STASH_MCP_TOKEN_ENV,
  verifyConfiguredStashMcpToken,
} from './mcp-auth.js';
import { stashMcpOptions } from './mcp-options.js';
import { createStashAuthAdapter } from './resources/auth.js';
import { db } from './resources/db.js';
import { openStashDb, prepareStashDb } from './server.js';

const envToken = process.env[STASH_MCP_TOKEN_ENV];
const conn = await openStashDb();
await prepareStashDb(conn);
const adapter = createStashAuthAdapter(conn);

const startupTokenCheck = await verifyConfiguredStashMcpToken(
  adapter,
  envToken
);
if (startupTokenCheck.isErr()) {
  process.stderr.write(
    `${STASH_MCP_TOKEN_ENV} did not resolve to an active permit: ${startupTokenCheck.error.message}\n`
  );
  process.exit(9);
}

await surface(graph, {
  ...stashMcpOptions,
  resolvePermit: createStashMcpResolvePermit(adapter, { envToken }),
  resources: { [db.id]: conn, auth: adapter },
});
