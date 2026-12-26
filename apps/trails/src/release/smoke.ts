import { runLockRoundtripSmoke } from './lock-roundtrip-smoke.js';
import { runMcpHttpSmoke } from './mcp-http-smoke.js';
import type { McpHttpSmokeResult } from './mcp-http-smoke.js';
import type { LockRoundtripSmokeResult } from './lock-roundtrip-smoke.js';
import { runPackedArtifactsSmoke } from './packed-artifacts-smoke.js';
import type { PackedArtifactsSmokeResult } from './packed-artifacts-smoke.js';
import { runPublishedAppSmoke } from './published-app-smoke.js';
import type { PublishedAppSmokeResult } from './published-app-smoke.js';
import { runWayfinderDogfoodSmoke } from './wayfinder-dogfood-smoke.js';
import type { WayfinderDogfoodSmokeResult } from './wayfinder-dogfood-smoke.js';

/**
 * Release smoke checks that can be selected.
 *
 * `all` leaves out `published-app`, which passes only once this checkout's
 * version is on npm.
 */
export const releaseSmokeCheckValues = [
  'all',
  'lock-roundtrip',
  'mcp-http',
  'packed-artifacts',
  'published-app',
  'wayfinder-dogfood',
] as const;
/** Name of a release smoke check, or `all` for every check that needs no published release. */
export type ReleaseSmokeCheck = (typeof releaseSmokeCheckValues)[number];

/** Summary returned by one passing release smoke check. */
export type ReleaseSmokeCheckResult =
  | LockRoundtripSmokeResult
  | McpHttpSmokeResult
  | PackedArtifactsSmokeResult
  | PublishedAppSmokeResult
  | WayfinderDogfoodSmokeResult;

/** Combined result of the release smoke checks that ran. */
export interface ReleaseSmokeResult {
  readonly checks: readonly ReleaseSmokeCheckResult[];
  readonly message: string;
  readonly passed: true;
}

const checksForInput = (
  check: ReleaseSmokeCheck
): readonly Exclude<ReleaseSmokeCheck, 'all'>[] =>
  check === 'all'
    ? ['lock-roundtrip', 'mcp-http', 'packed-artifacts', 'wayfinder-dogfood']
    : [check];

/**
 * Run one release smoke check, or the `all` set in order. Rejects on the first
 * check that fails.
 */
export const runReleaseSmoke = async (
  check: ReleaseSmokeCheck
): Promise<ReleaseSmokeResult> => {
  const results: ReleaseSmokeCheckResult[] = [];

  for (const selectedCheck of checksForInput(check)) {
    if (selectedCheck === 'lock-roundtrip') {
      results.push(await runLockRoundtripSmoke());
      continue;
    }
    if (selectedCheck === 'mcp-http') {
      results.push(await runMcpHttpSmoke());
      continue;
    }
    if (selectedCheck === 'packed-artifacts') {
      results.push(await runPackedArtifactsSmoke());
      continue;
    }
    if (selectedCheck === 'published-app') {
      results.push(await runPublishedAppSmoke());
      continue;
    }
    results.push(await runWayfinderDogfoodSmoke());
  }

  return {
    checks: results,
    message: results.map((result) => result.message).join('\n'),
    passed: true,
  };
};
