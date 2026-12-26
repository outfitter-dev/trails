import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkReleaseRules } from '../release/check.js';
import type { WorkspaceInfo } from '../release/check.js';
import type { ReleaseRuleInput } from '../release/config.js';
import type { ContractReleaseFact } from '../release/contract-facts.js';

const workspaces: readonly WorkspaceInfo[] = [
  { isPrivate: false, name: '@ontrails/core', relativePath: 'packages/core' },
];

const contractFact: ContractReleaseFact = {
  aspect: 'input',
  baseHash: 'base-hash',
  changedFiles: ['packages/core/src/user.ts'],
  currentHash: 'current-hash',
  packageName: '@ontrails/core',
  path: 'packages/core/src/user.ts',
  trailId: 'user.create',
  workspacePath: 'packages/core',
};

const rule = (
  facts: ReleaseRuleInput['facts'],
  intent: ReleaseRuleInput['intent']
): ReleaseRuleInput => ({ facts, id: `${facts.join('+')}-rule`, intent });

describe('release rules name the intent that satisfies them', () => {
  let repoRoot: string | undefined;

  afterEach(() => {
    if (repoRoot !== undefined) {
      rmSync(repoRoot, { force: true, recursive: true });
      repoRoot = undefined;
    }
  });

  const check = (
    rules: readonly ReleaseRuleInput[],
    contractFacts: readonly ContractReleaseFact[] = []
  ) => {
    repoRoot = mkdtempSync(join(tmpdir(), 'trails-release-intent-'));
    mkdirSync(join(repoRoot, '.changeset'), { recursive: true });
    return checkReleaseRules({
      changedFiles: ['packages/core/src/index.ts'],
      contractFacts,
      releaseConfig: { rules: [...rules] },
      releaseNone: true,
      repoRoot,
      workspaces,
    });
  };

  test('release:none satisfies a rule that lists the override', () => {
    const result = check([
      rule(['package-content'], ['changeset', 'no-release-override']),
    ]);

    expect(result.errors).toEqual([]);
    expect(result.passed).toBe(true);
  });

  test('release:none does not satisfy a changeset-only package rule', () => {
    const result = check([rule(['package-content'], ['changeset'])]);

    expect(result.passed).toBe(false);
    expect(result.errors).toEqual([
      'Release rules require intent for package content changes: @ontrails/core (`release:none` does not satisfy a rule whose intent lists only `changeset`)',
    ]);
  });

  test('release:none does not satisfy a changeset-only contract rule', () => {
    const result = check(
      [
        rule(['package-content'], ['changeset', 'no-release-override']),
        rule(['public-trail-contract'], ['changeset']),
      ],
      [contractFact]
    );

    expect(result.passed).toBe(false);
    expect(result.errors).toEqual([
      'Release rules require intent for public trail contract changes: user.create input (@ontrails/core) (`release:none` does not satisfy a rule whose intent lists only `changeset`)',
    ]);
  });

  test('every rule for a fact must accept the override', () => {
    const result = check([
      rule(['package-content'], ['changeset', 'no-release-override']),
      { ...rule(['package-content'], ['changeset']), id: 'strict-content' },
    ]);

    expect(result.passed).toBe(false);
  });

  test('a disabled or warning rule does not withhold the override', () => {
    const result = check([
      rule(['package-content'], ['changeset', 'no-release-override']),
      {
        ...rule(['package-content'], ['changeset']),
        enabled: false,
        id: 'off',
      },
      {
        ...rule(['package-content'], ['changeset']),
        id: 'advisory',
        severity: 'warning',
      },
    ]);

    expect(result.passed).toBe(true);
  });
});
