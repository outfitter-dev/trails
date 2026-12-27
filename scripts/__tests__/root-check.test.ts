import { describe, expect, test } from 'bun:test';
import { join, resolve } from 'node:path';

const repoRoot = resolve(import.meta.dir, '../..');

const REQUIRED_CHECKS = [
  'deps:check',
  'docs:links',
  'docs:pages',
  'docs:snippets',
  'docs:wrap-check',
  'error-taxonomy:check',
  'lint',
  'lint:ast-grep',
  'lock:roundtrip',
  'plugin:metadata:check',
  'reference:check',
  'regrade:audit',
  'ropes:check',
  'scaffold-versions:check',
  'skillset:check',
  'skillset:ownership',
  'skillset:parity',
  'trails:check',
  'type-cost:trail-input',
  'warden:agents:check',
  'warden:skills:check',
];

const PARALLEL_CHECK = 'bun run --parallel --no-exit-on-error ';

const readScripts = async (): Promise<Record<string, string>> => {
  const manifest = (await Bun.file(join(repoRoot, 'package.json')).json()) as {
    scripts: Record<string, string>;
  };
  return manifest.scripts;
};

/** The checks a group runs, or the group itself when it is one check. */
const checksIn = (
  scripts: Readonly<Record<string, string>>,
  group: string
): readonly string[] =>
  group.startsWith('check:')
    ? (scripts[group] ?? '')
        .split(' && ')
        .map((command) => command.replace(/^bun run /u, ''))
    : [group];

describe('root check', () => {
  test('runs its groups at once and lets each one finish', async () => {
    const scripts = await readScripts();

    expect(scripts['check']).toStartWith(PARALLEL_CHECK);
  });

  test('runs every required check exactly once', async () => {
    const scripts = await readScripts();
    const groups = (scripts['check'] ?? '')
      .slice(PARALLEL_CHECK.length)
      .split(' ');
    const checks = groups.flatMap((group) => checksIn(scripts, group));

    expect(checks.toSorted()).toEqual(REQUIRED_CHECKS);
    for (const check of checks) {
      expect(scripts).toHaveProperty([check]);
    }
  });

  test('keeps checks that share files in one group', async () => {
    const scripts = await readScripts();
    const code = checksIn(scripts, 'check:code');
    const contracts = checksIn(scripts, 'check:contracts');

    // Both build and load the repo's Oxlint plugin.
    expect(code).toEqual(expect.arrayContaining(['lint', 'ropes:check']));
    // The first three write inside the checkout, and the audit reads it all.
    expect(contracts).toEqual(
      expect.arrayContaining([
        'type-cost:trail-input',
        'docs:snippets',
        'skillset:check',
        'regrade:audit',
      ])
    );
  });
});
