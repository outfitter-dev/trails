import { runLockRoundtripSmoke } from './lock-roundtrip-smoke.js';
import { runMcpHttpSmoke } from './mcp-http-smoke.js';
import type { McpHttpSmokeResult } from './mcp-http-smoke.js';
import type { LockRoundtripSmokeResult } from './lock-roundtrip-smoke.js';
import { runPackedArtifactsSmoke } from './packed-artifacts-smoke.js';
import type { PackedArtifactsSmokeResult } from './packed-artifacts-smoke.js';
import { runWayfinderDogfoodSmoke } from './wayfinder-dogfood-smoke.js';
import type { WayfinderDogfoodSmokeResult } from './wayfinder-dogfood-smoke.js';

/** Release smoke checks that can be selected, including `all`. */
export const releaseSmokeCheckValues = [
  'all',
  'lock-roundtrip',
  'mcp-http',
  'packed-artifacts',
  'wayfinder-dogfood',
] as const;
/** Name of a release smoke check, or `all` to run every check. */
export type ReleaseSmokeCheck = (typeof releaseSmokeCheckValues)[number];

/** Summary returned by one passing release smoke check. */
export type ReleaseSmokeCheckResult =
  | LockRoundtripSmokeResult
  | McpHttpSmokeResult
  | PackedArtifactsSmokeResult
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
 * Run one release smoke check, or all of them in order. Rejects on the first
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
    results.push(await runWayfinderDogfoodSmoke());
  }

  return {
    checks: results,
    message: results.map((result) => result.message).join('\n'),
    passed: true,
  };
};
