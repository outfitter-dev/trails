import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { findPackedFirstPartyDependencyMismatches } from '../publish.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

const workspace = ({
  isPrivate = false,
  name = '@ontrails/core',
  version = '1.0.0-beta.18',
}: {
  readonly isPrivate?: boolean;
  readonly name?: string;
  readonly version?: string;
} = {}) => ({
  isPrivate,
  name,
  path: join(repoRoot, 'packages', name.split('/').at(-1) ?? 'core'),
  version,
  workspaceDeps: [],
});

describe('publish manifest checks', () => {
  test('flags stale packed first-party dependency ranges from workspace sources', () => {
    const workspacesByName = new Map([['@ontrails/core', workspace()]]);

    const errors = findPackedFirstPartyDependencyMismatches({
      packageName: '@ontrails/trails',
      packagePath: join(repoRoot, 'apps/trails'),
      packedPackage: {
        dependencies: {
          '@ontrails/core': '^1.0.0-beta.17',
        },
      },
      sourcePackage: {
        dependencies: {
          '@ontrails/core': 'workspace:^',
        },
      },
      workspacesByName,
    });

    expect(errors).toEqual([
      'Packed manifest for @ontrails/trails (apps/trails) contains stale first-party workspace dependency ranges:',
      '  @ontrails/trails packed dependencies @ontrails/core resolved to ^1.0.0-beta.17, expected ^1.0.0-beta.18 from packages/core/package.json',
    ]);
  });

  test('accepts packed first-party dependency ranges matching live workspace versions', () => {
    const workspacesByName = new Map([['@ontrails/core', workspace()]]);

    const errors = findPackedFirstPartyDependencyMismatches({
      packageName: '@ontrails/trails',
      packagePath: join(repoRoot, 'apps/trails'),
      packedPackage: {
        dependencies: {
          '@ontrails/core': '^1.0.0-beta.18',
        },
      },
      sourcePackage: {
        dependencies: {
          '@ontrails/core': 'workspace:^',
        },
      },
      workspacesByName,
    });

    expect(errors).toEqual([]);
  });

  test('checks first-party workspace ranges across dependency fields and protocol forms', () => {
    const workspacesByName = new Map([
      [
        '@ontrails/core',
        workspace({ name: '@ontrails/core', version: '1.0.0-beta.18' }),
      ],
      [
        '@ontrails/testing',
        workspace({ name: '@ontrails/testing', version: '1.0.0-beta.18' }),
      ],
      [
        '@ontrails/private-harness',
        workspace({
          isPrivate: true,
          name: '@ontrails/private-harness',
          version: '1.0.0-beta.18',
        }),
      ],
    ]);

    const errors = findPackedFirstPartyDependencyMismatches({
      packageName: '@ontrails/trails',
      packagePath: join(repoRoot, 'apps/trails'),
      packedPackage: {
        dependencies: {
          '@ontrails/core': '~1.0.0-beta.17',
        },
        optionalDependencies: {
          '@ontrails/private-harness': '1.0.0-beta.17',
        },
        peerDependencies: {
          '@ontrails/testing': '1.0.0-beta.17',
        },
      },
      sourcePackage: {
        dependencies: {
          '@ontrails/core': 'workspace:~',
        },
        optionalDependencies: {
          '@ontrails/private-harness': 'workspace:*',
        },
        peerDependencies: {
          '@ontrails/testing': 'workspace:',
        },
      },
      workspacesByName,
    });

    expect(errors).toEqual([
      'Packed manifest for @ontrails/trails (apps/trails) contains stale first-party workspace dependency ranges:',
      '  @ontrails/trails packed dependencies @ontrails/core resolved to ~1.0.0-beta.17, expected ~1.0.0-beta.18 from packages/core/package.json',
      '  @ontrails/trails packed peerDependencies @ontrails/testing resolved to 1.0.0-beta.17, expected 1.0.0-beta.18 from packages/testing/package.json',
      '  @ontrails/trails packed optionalDependencies @ontrails/private-harness resolved to 1.0.0-beta.17, expected 1.0.0-beta.18 from packages/private-harness/package.json',
    ]);
  });

  test('accepts explicit workspace protocol ranges unchanged', () => {
    const workspacesByName = new Map([['@ontrails/core', workspace()]]);

    const errors = findPackedFirstPartyDependencyMismatches({
      packageName: '@ontrails/trails',
      packagePath: join(repoRoot, 'apps/trails'),
      packedPackage: {
        peerDependencies: {
          '@ontrails/core': '>=1.0.0-beta.18 <2',
        },
      },
      sourcePackage: {
        peerDependencies: {
          '@ontrails/core': 'workspace:>=1.0.0-beta.18 <2',
        },
      },
      workspacesByName,
    });

    expect(errors).toEqual([]);
  });
});

describe('publish --check', () => {
  const writePackage = (
    root: string,
    name: string,
    fields: Record<string, unknown> = {}
  ): void => {
    const directory = `packages/${name}`;
    mkdirSync(join(root, directory), { recursive: true });
    writeFileSync(
      join(root, directory, 'package.json'),
      JSON.stringify({
        name: `@ontrails/${name}`,
        repository: {
          directory,
          type: 'git',
          url: 'git+https://github.com/outfitter-dev/trails.git',
        },
        version: '0.2.0',
        ...fields,
      })
    );
  };

  /** Run the real command in a small workspace, with no registry access. */
  const checkWorkspace = (scripts: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), 'trails-publish-check-'));
    try {
      writeFileSync(
        join(root, 'package.json'),
        JSON.stringify({ name: 'fixture', workspaces: ['packages/*'] })
      );
      writePackage(root, 'core');
      writePackage(root, 'app', {
        dependencies: { '@ontrails/core': 'workspace:^' },
        scripts,
      });
      writeFileSync(
        join(root, 'pin.ts'),
        `const [path = '', from = '', to = ''] = process.argv.slice(2);
const source = await Bun.file(path).text();
await Bun.write(path, source.replace(from, to));
`
      );
      const install = Bun.spawnSync(['bun', 'install', '--offline'], {
        cwd: root,
        stderr: 'pipe',
        stdout: 'pipe',
      });
      expect(install.exitCode).toBe(0);

      const checked = Bun.spawnSync(
        ['bun', join(repoRoot, 'scripts/publish.ts'), '--check'],
        { cwd: root, stderr: 'pipe', stdout: 'pipe' }
      );
      return {
        errors: checked.stderr.toString(),
        exitCode: checked.exitCode,
        output: checked.stdout.toString(),
      };
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  };

  test('passes when the tarball carries the current workspace version', () => {
    const { exitCode, output } = checkWorkspace({});

    expect(output).toContain('@ontrails/app@0.2.0 pack check passed');
    expect(exitCode).toBe(0);
  }, 30_000);

  // Bun once wrote a stale version while the source manifest looked right. The
  // pack scripts put the same mismatch into the tarball.
  test('fails when only the tarball carries a stale first-party range', () => {
    const pin = 'bun ../../pin.ts package.json';
    const { errors, exitCode } = checkWorkspace({
      postpack: `${pin} ^0.1.0 workspace:^`,
      prepack: `${pin} workspace:^ ^0.1.0`,
    });

    expect(errors).toContain(
      '@ontrails/app packed dependencies @ontrails/core resolved to ^0.1.0, expected ^0.2.0 from packages/core/package.json'
    );
    expect(exitCode).toBe(1);
  }, 30_000);
});
