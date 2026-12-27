import type { ValidationError, Result } from '@ontrails/core';
import { readLaunchCredentials } from '@ontrails/permits';
import type {
  LaunchCredentials,
  ReadLaunchCredentialsOptions,
} from '@ontrails/permits';

/**
 * Credentials a stdio MCP host read from its own launch.
 *
 * The same type as `LaunchCredentials` from `@ontrails/permits`, which every
 * in-process host shares.
 */
export type McpLaunchCredentials = LaunchCredentials;

/** Options for {@link readMcpLaunchCredentials}. */
export type ReadMcpLaunchCredentialsOptions = ReadLaunchCredentialsOptions;

/**
 * Read the CLI permit vocabulary from a stdio host's own launch.
 *
 * Calls `readLaunchCredentials` from `@ontrails/permits`, which documents the
 * flags. The result feeds `launchCredentials`; mutual exclusion and policy
 * are checked when the surface reconciles them.
 *
 * @example
 * ```ts
 * import { readMcpLaunchCredentials, surface } from '@ontrails/mcp';
 *
 * const launchCredentials = readMcpLaunchCredentials({
 *   argv: process.argv.slice(2),
 *   env: process.env,
 *   tokenEnv: 'MYAPP_TOKEN',
 * }).unwrap();
 * await surface(app, { launchCredentials });
 * ```
 */
export const readMcpLaunchCredentials = (
  options: ReadMcpLaunchCredentialsOptions
): Result<McpLaunchCredentials, ValidationError> =>
  readLaunchCredentials(options);
