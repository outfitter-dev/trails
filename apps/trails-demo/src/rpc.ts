/**
 * JSON-RPC entry point for trails-demo, one message per line.
 *
 * Usage:
 *   echo '{"jsonrpc":"2.0","id":1,"method":"trails.discover"}' | bun run src/rpc.ts
 *
 * Pass `--token`, `--permit '<json>'` or the development permit flag to call
 * the trails that need a permit.
 */

import { readLaunchCredentials } from '@ontrails/permits';
import { RPC_CLOSE_CODES, surface } from '@ontrails/rpc/stdio';

import { graph } from './app.js';

const launchCredentials = readLaunchCredentials({
  argv: process.argv.slice(2),
}).unwrap();

const connection = await surface(graph, { launchCredentials });
const { code, reason } = await connection.closed;
if (code !== RPC_CLOSE_CODES.normal && code !== RPC_CLOSE_CODES.draining) {
  console.error(`The RPC connection closed with ${code}: ${reason}`);
  process.exitCode = 1;
}
