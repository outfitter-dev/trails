/**
 * MCP entry: viewer/admin tools over stdio.
 *
 * Tools derive from the same graph and carry the same permit requirements
 * as HTTP and CLI. Stdio transports carry no per-request Authorization, so
 * the operator supplies a JWT through `JUNCTION_MCP_TOKEN` when launching
 * the server. The surface verifies that launch token through the same JWT
 * boundary as the other two surfaces and rejects calls while it is invalid.
 */

import { readMcpLaunchCredentials, surface } from '@ontrails/mcp';

import { graph } from './app.js';
import { authConfigValues, resolveMcpPermit } from './permits.js';

const launchCredentials = readMcpLaunchCredentials({
  argv: process.argv.slice(2),
  env: process.env,
  tokenEnv: 'JUNCTION_MCP_TOKEN',
}).unwrap();

// oxlint-disable-next-line require-hook -- MCP entry point, not a test file
await surface(graph, {
  configValues: authConfigValues(),
  launchCredentials,
  resolvePermit: resolveMcpPermit,
});
