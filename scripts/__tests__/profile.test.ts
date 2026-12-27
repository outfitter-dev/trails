import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { testTempDir } from '@ontrails/test-support';

import {
  BUNDLE_EXTERNALS,
  hideLocalPaths,
  packageOf,
  renderBundleSummary,
  runProfileCli,
} from '../profile.ts';

const REPO_ROOT = resolve(import.meta.dir, '../..');

let output: string[];
let spies: { mockRestore: () => void }[];

beforeEach(() => {
  output = [];
  const record = (...values: unknown[]): void => {
    output.push(values.join(' '));
  };
  spies = [
    spyOn(console, 'error').mockImplementation(record),
    spyOn(console, 'log').mockImplementation(record),
  ];
});

afterEach(() => {
  for (const spy of spies) {
    spy.mockRestore();
  }
});

describe('profile', () => {
  test('names the package a bundled module belongs to', () => {
    expect(
      [
        'packages/core/src/errors.ts',
        'node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/core.js',
        'node_modules/.bun/@scope+client@2.4.0+0a1b/node_modules/@scope/client/index.js',
        'node_modules/plain/index.js',
      ].map(packageOf)
    ).toEqual(['packages/core', 'zod@4.6.7', '@scope/client@2.4.0', 'plain']);
  });

  test('orders packages by size and then name, whatever order Bun lists them in', () => {
    const inputs = [
      ['packages/b/one.ts', { bytesInOutput: 1000 }],
      ['packages/a/one.ts', { bytesInOutput: 1000 }],
      ['packages/c/one.ts', { bytesInOutput: 1500 }],
      ['packages/c/two.ts', { bytesInOutput: 500 }],
      ['packages/types/only.ts', { bytesInOutput: 0 }],
    ] as const;
    const render = (
      entries: typeof inputs | ReturnType<typeof inputs.toReversed>
    ) =>
      renderBundleSummary({
        outputs: {
          './out.js': { bytes: 4100, inputs: Object.fromEntries(entries) },
        },
      });
    const summary = render(inputs);
    expect(summary).toContain(
      [
        '| `packages/c` | 2.0 | 2 |',
        '| `packages/a` | 1.0 | 1 |',
        '| `packages/b` | 1.0 | 1 |',
      ].join('\n')
    );
    expect(summary).not.toContain('packages/types');
    expect(render(inputs.toReversed())).toBe(summary);
  });

  test('replaces the checkout and home paths', () => {
    expect(
      hideLocalPaths(
        '/home/me/trails/a.ts /home/me/.bun/b.ts',
        '/home/me/trails',
        '/home/me'
      )
    ).toBe('a.ts ~/.bun/b.ts');
  });

  test('bundles with the same externals as the release build', () => {
    const source = readFileSync(
      join(REPO_ROOT, 'apps/trails/src/release/cli-bundle.ts'),
      'utf8'
    );
    const declared = /BUNDLE_EXTERNALS = \[(?<names>[^\]]*)\]/u.exec(source)
      ?.groups?.['names'];
    expect(declared?.match(/[\w-]+/gu)).toEqual([...BUNDLE_EXTERNALS]);
  });

  test('refuses an unknown kind and shows the usage', () => {
    expect(runProfileCli(['network'])).toBe(2);
    expect(output.join('\n')).toContain('Usage: bun run profile');
  });

  test.each([
    ['cpu', '# CPU Profile'],
    ['heap', '# Bun Heap Profile'],
  ])(
    'writes a %s report without local paths and keeps the exit code',
    async (kind, heading) => {
      const root = await testTempDir('trails-profile-');
      const entry = join(root, 'apps/trails/bin/trails.ts');
      // The CPU profiler needs some work to sample.
      await Bun.write(
        entry,
        'const end = Date.now() + 50;\nlet spins = 0;\nwhile (Date.now() < end) spins += 1;\nprocess.exit(Number(process.argv[2]));\n'
      );
      expect(runProfileCli([kind, '3'], root)).toBe(3);
      const profiles = join(root, '.trails-tmp/profiles');
      const [dir = ''] = readdirSync(profiles);
      const report = readFileSync(join(profiles, dir, 'profile.md'), 'utf8');
      expect(report).toStartWith(heading);
      expect(report).not.toContain(`${root}/`);
      expect(report).not.toContain(homedir());
      expect(output.join('\n')).toContain(join(dir, 'profile.md'));
    }
  );

  test('writes the bundle by package and by module', async () => {
    const root = await testTempDir('trails-profile-');
    symlinkSync(
      join(REPO_ROOT, 'node_modules'),
      join(root, 'node_modules'),
      'dir'
    );
    await Bun.write(
      join(root, 'packages/core/src/index.ts'),
      "export const greeting = 'hello';\n"
    );
    await Bun.write(
      join(root, 'apps/trails/bin/trails.ts'),
      "import { greeting } from '../../../packages/core/src/index.ts';\nconsole.log(greeting);\n"
    );
    expect(runProfileCli(['bundle'], root)).toBe(0);
    const profiles = join(root, '.trails-tmp/profiles');
    const [dir = ''] = readdirSync(profiles);
    expect(readFileSync(join(profiles, dir, 'summary.md'), 'utf8')).toMatch(
      /`apps\/trails` \| 0\.\d \| 1 \|/u
    );
    const modules = readFileSync(join(profiles, dir, 'modules.md'), 'utf8');
    expect(modules).toContain('packages/core/src/index.ts');
    expect(modules).not.toContain(root);
  });
});
