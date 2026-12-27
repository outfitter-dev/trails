import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { testTempDir } from '@ontrails/test-support';

import { runCommand } from '../fieldwork-profile/run-command.ts';
import { runFieldworkProfileCli } from '../fieldwork-profile.ts';

const LOCK_BEFORE = 'lock before\n';

let trails: string;
let consumer: string;
let cache: string;
let output: string[];
let spies: { mockRestore: () => void }[];

const write = (path: string, content: object | string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    typeof content === 'string'
      ? content
      : `${JSON.stringify(content, null, 2)}\n`
  );
};

const git = (...args: string[]): string =>
  runCommand(
    ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
    trails
  );

const commitAll = (message: string): string => {
  git('add', '-A');
  git('commit', '-qm', message, '--no-verify', '--no-gpg-sign');
  return git('rev-parse', 'HEAD').slice(0, 12);
};

const readRoot = (): Record<string, Record<string, string>> =>
  JSON.parse(readFileSync(join(consumer, 'package.json'), 'utf8'));

/** Stands in for `bun install`, which would need the network. */
const installed = (): void =>
  writeFileSync(join(consumer, 'bun.lock'), 'lock after\n');

const run = (
  profile: string,
  args: readonly string[] = [],
  install = installed
): number =>
  runFieldworkProfileCli(
    [
      profile,
      '--root',
      consumer,
      '--cache',
      cache,
      ...(profile === 'local' ? ['--trails', trails] : []),
      ...args,
    ],
    install
  );

beforeEach(() => {
  const root = realpathSync(testTempDir('fieldwork-profile-'));
  trails = join(root, 'trails');
  consumer = join(root, 'consumer');
  cache = join(root, 'cache');
  output = [];
  const capture = (...values: unknown[]): void => {
    output.push(values.join(' '));
  };
  spies = [
    spyOn(console, 'log').mockImplementation(capture),
    spyOn(console, 'error').mockImplementation(capture),
  ];

  write(join(trails, 'package.json'), {
    name: 'trails-fixture',
    private: true,
    workspaces: ['packages/*'],
  });
  const packages: Record<string, object> = {
    cli: { dependencies: { '@ontrails/core': '^0.9.0' } },
    core: {},
    internal: { private: true },
    kv: { dependencies: { '@ontrails/core': '^0.9.0' } },
    trails: { dependencies: { '@ontrails/warden': '^0.9.0' } },
    warden: { dependencies: { '@ontrails/cli': '^0.9.0' } },
  };
  for (const [name, extra] of Object.entries(packages)) {
    write(join(trails, 'packages', name, 'package.json'), {
      name: `@ontrails/${name}`,
      version: '0.9.0',
      ...extra,
    });
    write(join(trails, 'packages', name, 'index.ts'), 'export {};\n');
  }
  git('init', '-q');
  commitAll('first');

  write(join(consumer, 'package.json'), {
    dependencies: { '@ontrails/core': '^0.8.0', zod: '^4.0.0' },
    name: 'consumer',
    overrides: { zod: '4.0.1' },
    private: true,
    workspaces: ['packages/*'],
  });
  write(join(consumer, 'packages/app/package.json'), {
    devDependencies: { '@ontrails/cli': '~0.8.0' },
    name: '@ontrails/app-of-consumer',
    peerDependencies: { '@ontrails/kv': '>=0.5.0 <1.0.0' },
  });
  write(join(consumer, 'bun.lock'), LOCK_BEFORE);
});

afterEach(() => {
  for (const spy of spies) {
    spy.mockRestore();
  }
});

describe('local profile', () => {
  test('previews by default and changes nothing in the repository', () => {
    const before = readFileSync(join(consumer, 'package.json'), 'utf8');

    expect(run('local')).toBe(0);
    expect(readFileSync(join(consumer, 'package.json'), 'utf8')).toBe(before);
    expect(output.join('\n')).toContain(
      'Previous profile: published (^0.8.0, ~0.8.0)'
    );
    expect(output.join('\n')).toContain('Add --apply');
  });

  test('overrides the closure with tarballs of the commit and keeps the ranges', () => {
    const commit = git('rev-parse', 'HEAD').slice(0, 12);

    expect(run('local', ['--apply'])).toBe(0);
    const tarball = (name: string) =>
      `file:${cache}/packs/${commit}/ontrails-${name}-0.9.0.tgz`;
    const manifest = readRoot();
    expect(manifest['overrides']).toEqual({
      '@ontrails/cli': tarball('cli'),
      '@ontrails/core': tarball('core'),
      // Only a peer of the workspace package. Its range stays as it is.
      '@ontrails/kv': tarball('kv'),
      '@ontrails/trails': tarball('trails'),
      '@ontrails/warden': tarball('warden'),
      zod: '4.0.1',
    });
    expect(manifest['dependencies']?.['@ontrails/core']).toBe('^0.8.0');
    for (const name of ['cli', 'core', 'kv', 'trails', 'warden']) {
      expect(existsSync(tarball(name).slice('file:'.length))).toBe(true);
    }
    expect(output.join('\n')).toContain(
      `Next profile:     local-tarball (${commit})`
    );
    expect(output.join('\n')).toMatch(/Roll back with: .* restore --root /u);
    expect(output.join('\n')).toContain(
      '@ontrails/warden is not a dependency of this repository'
    );
  });

  test('gives uncommitted changes their own packages, unless a ref is named', () => {
    const commit = git('rev-parse', 'HEAD').slice(0, 12);
    write(join(trails, 'packages/core/new.ts'), 'export const a = 1;\n');
    expect(run('local')).toBe(0);
    write(join(trails, 'packages/core/new.ts'), 'export const a = 2;\n');
    expect(run('local')).toBe(0);
    expect(run('local', ['--ref', 'HEAD'])).toBe(0);

    const packs = readdirSync(join(cache, 'packs'));
    expect(packs).toHaveLength(3);
    expect(packs).toContain(commit);
    expect(
      packs.filter((name) => name.startsWith(`${commit}-dirty-`))
    ).toHaveLength(2);
    expect(readdirSync(cache)).toEqual(['packs']);
  });

  test('does not count its own cache as a change to the checkout', () => {
    const commit = git('rev-parse', 'HEAD').slice(0, 12);
    cache = join(trails, 'fieldwork');

    expect(run('local', ['--apply'])).toBe(0);
    expect(run('local')).toBe(0);
    expect(readdirSync(join(cache, 'packs'))).toEqual([commit]);
  });

  test('packs a checkout that holds another repository and a dangling link', () => {
    const nested = join(trails, 'nested');
    mkdirSync(nested);
    runCommand(['git', 'init', '-q'], nested);
    write(join(nested, 'a.txt'), 'a');
    symlinkSync('nowhere', join(trails, 'dangling'));

    expect(run('local')).toBe(0);
  });

  test('refuses a workspace pattern that it cannot follow', () => {
    write(join(consumer, 'package.json'), {
      name: 'consumer',
      workspaces: ['packages/**'],
    });

    expect(run('local')).toBe(1);
    expect(output.join('\n')).toContain('`packages/**` is not supported');
  });

  test('refuses a package that the checkout does not have', () => {
    write(join(consumer, 'package.json'), {
      dependencies: { '@ontrails/internal': '^0.8.0' },
      name: 'consumer',
    });

    expect(run('local')).toBe(1);
    expect(output.join('\n')).toContain(
      'has no public package named @ontrails/internal'
    );
  });

  test.each([
    [{ resolutions: { '@ontrails/core': '0.7.0' } }, 'resolutions'],
    [{ overrides: { zod: { '@ontrails/core': '0.7.0' } } }, 'nested'],
    [{ dependencies: { core: 'npm:@ontrails/core@0.7.0' } }, 'alias'],
  ])('refuses %j, which it cannot override safely', (fields, message) => {
    write(join(consumer, 'package.json'), { name: 'consumer', ...fields });

    expect(run('local', ['--apply'])).toBe(1);
    expect(output.join('\n')).toContain(message);
  });
});

describe('published profile', () => {
  test('removes the local overrides and keeps the others', () => {
    expect(run('local', ['--apply'])).toBe(0);
    expect(run('published', ['--apply'])).toBe(0);

    const manifest = readRoot();
    expect(manifest['overrides']).toEqual({ zod: '4.0.1' });
    expect(manifest['dependencies']?.['@ontrails/core']).toBe('^0.8.0');
  });

  test('brings back the pins that the local profile replaced', () => {
    const pinned = {
      ...readRoot(),
      overrides: { '@ontrails/core': '0.8.1', '@ontrails/store': '0.8.2' },
    };
    write(join(consumer, 'package.json'), pinned);
    expect(run('local', ['--apply'])).toBe(0);
    expect(readRoot()['overrides']?.['@ontrails/store']).toBe('0.8.2');
    write(join(trails, 'packages/core/new.ts'), 'export const a = 1;\n');
    expect(run('local', ['--apply'])).toBe(0);

    expect(run('published', ['--apply'])).toBe(0);
    expect(readRoot()).toEqual(pinned);
  });

  test.each(['^0.9.0', ''])('rejects %j as a version', (version) => {
    expect(run('published', ['--version', version])).toBe(2);
  });
});

describe('restore', () => {
  test('puts back the exact manifests and lockfile, one profile at a time', () => {
    const before = readFileSync(join(consumer, 'package.json'), 'utf8');
    const first = git('rev-parse', 'HEAD').slice(0, 12);
    expect(run('local', ['--apply'])).toBe(0);
    write(join(trails, 'packages/core/new.ts'), 'export const a = 1;\n');
    commitAll('second');
    expect(run('local', ['--apply'])).toBe(0);

    expect(run('restore', ['--apply'])).toBe(0);
    expect(readRoot()['overrides']?.['@ontrails/core']).toContain(first);
    expect(run('restore', ['--apply'])).toBe(0);
    expect(readFileSync(join(consumer, 'package.json'), 'utf8')).toBe(before);
    expect(readFileSync(join(consumer, 'bun.lock'), 'utf8')).toBe(LOCK_BEFORE);
    expect(run('restore')).toBe(1);
  });

  test('leaves no lockfile behind when there was none', () => {
    rmSync(join(consumer, 'bun.lock'));
    expect(run('local', ['--apply'])).toBe(0);
    expect(run('restore', ['--apply'])).toBe(0);
    expect(existsSync(join(consumer, 'bun.lock'))).toBe(false);
  });

  test('works after a failed install', () => {
    const before = readFileSync(join(consumer, 'package.json'), 'utf8');
    expect(
      run('local', ['--apply'], () => {
        throw new Error('install failed');
      })
    ).toBe(1);
    expect(run('restore', ['--apply'])).toBe(0);
    expect(readFileSync(join(consumer, 'package.json'), 'utf8')).toBe(before);
  });

  test('refuses to overwrite later edits', () => {
    expect(run('local', ['--apply'])).toBe(0);
    const edited = { ...readRoot(), description: 'edited' };
    write(join(consumer, 'package.json'), edited);

    expect(run('restore', ['--apply'])).toBe(1);
    expect(output.join('\n')).toContain('package.json');
    expect(readRoot()).toEqual(edited);
  });
});

test.each([
  [['unknown']],
  [['published', '--ref', 'main']],
  [['local', '--nope']],
])('explains how to use it for %j', (args) => {
  expect(runFieldworkProfileCli(args)).toBe(2);
  expect(output.join('\n')).toContain('Usage:');
});
