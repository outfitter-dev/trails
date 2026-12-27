import { expect, test } from 'bun:test';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('runtime root bundles without source parsing dependencies', async () => {
  const entrypoint = fileURLToPath(new URL('../index.ts', import.meta.url));
  const built = await Bun.build({
    entrypoints: [entrypoint],
    format: 'esm',
    metafile: true,
    target: 'bun',
  });

  expect(built.success).toBe(true);
  const inputs = Object.keys(built.metafile.inputs);
  expect(inputs.length).toBeGreaterThan(0);
  for (const forbidden of [
    'packages/source',
    '@ontrails/source',
    'oxc-parser',
    '@oxc-parser/',
  ]) {
    expect(inputs.some((input) => input.includes(forbidden))).toBe(false);
  }
});

test('@ontrails/source is not a runtime dependency', async () => {
  const packagePath = fileURLToPath(
    new URL('../../package.json', import.meta.url)
  );
  const packageJson = JSON.parse(await readFile(packagePath, 'utf8')) as {
    dependencies?: Record<string, string>;
    exports?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  };
  expect(packageJson.dependencies?.['@ontrails/source']).toBeUndefined();
  expect(packageJson.exports?.['./workspace']).toBe('./src/workspace.ts');
  expect(packageJson.peerDependencies?.['@ontrails/source']).toBeDefined();
  expect(packageJson.peerDependenciesMeta?.['@ontrails/source']?.optional).toBe(
    true
  );
});

test('first-party workspace consumers install the source peer', async () => {
  const consumerManifests = [
    new URL('../../../topography/package.json', import.meta.url),
    new URL('../../../warden/package.json', import.meta.url),
    new URL('../../../../apps/trails/package.json', import.meta.url),
  ];

  for (const manifestUrl of consumerManifests) {
    const manifest = JSON.parse(
      await readFile(fileURLToPath(manifestUrl), 'utf8')
    ) as { dependencies?: Record<string, string> };
    expect(manifest.dependencies?.['@ontrails/source']).toBeDefined();
  }
});

// A cold compiler process needs the same budget as the public-subpath fixtures.
test('strict root type consumers do not need the optional source peer', async () => {
  const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
  const consumerRoot = await mkdtemp(join(tmpdir(), 'trails-config-types-'));
  const configTarget = join(
    consumerRoot,
    'node_modules',
    '@ontrails',
    'config'
  );

  try {
    await mkdir(configTarget, { recursive: true });
    await Promise.all([
      cp(join(repoRoot, 'packages/config/src'), join(configTarget, 'src'), {
        recursive: true,
      }),
      cp(
        join(repoRoot, 'packages/config/package.json'),
        join(configTarget, 'package.json')
      ),
    ]);

    const dependencies = [
      ['@ontrails/core', join(repoRoot, 'packages/core')],
      ['yaml', join(repoRoot, 'node_modules/yaml')],
      ['zod', join(repoRoot, 'node_modules/zod')],
    ] as const;
    for (const [name, target] of dependencies) {
      const dependencyPath = join(consumerRoot, 'node_modules', name);
      await mkdir(dirname(dependencyPath), { recursive: true });
      await symlink(target, dependencyPath, 'dir');
    }

    await writeFile(
      join(consumerRoot, 'consumer.ts'),
      `import type {
  ReadTrailsProjectIdentityOptions,
  ReadTrailsProjectIdentityResult,
  ResolvedTrailsWorkspaceApp,
  TrailsWorkspaceAppConfig,
  TrailsWorkspaceConfig,
} from '@ontrails/config';

const options = { boundaryDir: '.' } satisfies ReadTrailsProjectIdentityOptions;
const app = {} as ResolvedTrailsWorkspaceApp;
const authored = {} as TrailsWorkspaceAppConfig;
const workspace = {} as TrailsWorkspaceConfig;
const result = {} as ReadTrailsProjectIdentityResult;
void [options, app, authored, workspace, result];
`
    );
    await writeFile(
      join(consumerRoot, 'tsconfig.json'),
      `${JSON.stringify({
        compilerOptions: {
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          noEmit: true,
          // Match the repo's declaration-file policy. The consumer and
          // @ontrails/config ship .ts, so both are still checked strictly.
          skipLibCheck: true,
          strict: true,
          target: 'ESNext',
          typeRoots: [join(repoRoot, 'node_modules/@types')],
          types: ['bun'],
        },
        files: ['consumer.ts'],
      })}\n`
    );

    expect(
      await Bun.file(
        join(consumerRoot, 'node_modules/@ontrails/source/package.json')
      ).exists()
    ).toBe(false);
    const typecheck = Bun.spawnSync(
      [
        process.execPath,
        join(repoRoot, 'node_modules/typescript/bin/tsc'),
        '-p',
        join(consumerRoot, 'tsconfig.json'),
      ],
      { cwd: consumerRoot, stderr: 'pipe', stdout: 'pipe' }
    );
    expect(`${typecheck.stdout.toString()}${typecheck.stderr.toString()}`).toBe(
      ''
    );
    expect(typecheck.exitCode).toBe(0);
  } finally {
    await rm(consumerRoot, { force: true, recursive: true });
  }
  // One cold type check, slow when other packages' suites share the machine.
}, 90_000);
