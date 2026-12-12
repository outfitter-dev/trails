import { afterEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Result, ValidationError } from '@ontrails/core';

import { addSurface } from '../trails/add-surface.js';
import { createTrail } from '../trails/create.js';
import { ontrailsPackageRange } from '../versions.js';

const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const createdDirectories: string[] = [];

const makeProject = (): string => {
  const root = join(
    tmpdir(),
    `trails-add-tui-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  createdDirectories.push(root);
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    `${JSON.stringify({ name: 'fixture', type: 'module' }, null, 2)}\n`
  );
  writeFileSync(
    join(root, 'src/app.ts'),
    "import { topo } from '@ontrails/core';\n\nexport const app = topo('fixture', {});\n"
  );
  writeFileSync(
    join(root, 'tsconfig.json'),
    `${JSON.stringify(
      {
        compilerOptions: {
          module: 'ESNext',
          moduleResolution: 'bundler',
          noEmit: true,
          strict: true,
          target: 'ESNext',
        },
        include: ['bin', 'src'],
      },
      null,
      2
    )}\n`
  );
  return root;
};

const readJson = (path: string): Record<string, unknown> =>
  JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;

const linkPackage = (
  root: string,
  packageName: string,
  packageRoot: string
): void => {
  const target = join(root, 'node_modules', ...packageName.split('/'));
  mkdirSync(dirname(target), { recursive: true });
  symlinkSync(packageRoot, target, 'dir');
};

const linkTuiTargetOwner = (root: string): void =>
  linkPackage(root, '@ontrails/tui', join(repoRoot, 'packages/tui'));

const writeAdapterManifest = (
  root: string,
  packageName: string,
  target: string,
  runtimeSource?: string,
  scaffold?: string
): void => {
  const packageRoot = join(root, 'node_modules', ...packageName.split('/'));
  mkdirSync(packageRoot, { recursive: true });
  const exports =
    runtimeSource === undefined
      ? { './package.json': './package.json' }
      : { '.': './index.js', './package.json': './package.json' };
  writeFileSync(
    join(packageRoot, 'package.json'),
    `${JSON.stringify(
      {
        exports,
        name: packageName,
        trails: { adapter: { scaffold, target } },
        type: 'module',
        version: '1.2.3',
      },
      null,
      2
    )}\n`
  );
  if (runtimeSource !== undefined) {
    writeFileSync(join(packageRoot, 'index.js'), runtimeSource);
  }
};

const managedAdapterSource = `import { writeFileSync } from 'node:fs';

writeFileSync(new URL('runtime-loaded', import.meta.url), 'loaded');

export const openTerminal = async (app, options) => {
  process.stdout.write(\`CUSTOM_BOOT \${app.name} \${options.overlays?.length ?? 0}\\n\`);
  return process.env.FIXTURE_FAIL === '1'
    ? { error: new Error('custom boot failed'), isErr: () => true }
    : { isErr: () => false };
};
`;

afterEach(() => {
  for (const directory of createdDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

describe('add.surface tui scaffolding', () => {
  test('uses bundled default metadata when the consumer has no TUI packages installed', async () => {
    const root = makeProject();

    const result = await addSurface.implementation(
      { dir: root, surface: 'tui' },
      {} as never
    );

    expect(result.isOk()).toBe(true);
    if (result.isErr()) {
      throw result.error;
    }
    expect(result.value).toEqual({
      created: 'bin/tui.ts',
      dependency: '@ontrails/vercel-tui',
    });
    expect(readFileSync(join(root, 'bin/tui.ts'), 'utf8')).toContain(
      "import { starter as start } from '@ontrails/vercel-tui'"
    );
    expect(readJson(join(root, 'package.json'))['dependencies']).toMatchObject({
      '@ontrails/tui': ontrailsPackageRange,
      '@ontrails/vercel-tui': ontrailsPackageRange,
      tui: '^0.4.1',
    });
  });

  test.each([
    ['implicit', undefined],
    ['explicit', '@ontrails/vercel-tui'],
  ] as const)(
    'uses the registered Vercel adapter for %s selection',
    async (_label, adapter) => {
      const root = makeProject();
      linkTuiTargetOwner(root);
      linkPackage(root, '@ontrails/core', join(repoRoot, 'packages/core'));

      const result = await addSurface.implementation(
        {
          ...(adapter === undefined ? {} : { adapter }),
          dir: root,
          surface: 'tui',
        },
        {} as never
      );

      expect(result.isOk()).toBe(true);
      if (result.isErr()) {
        throw result.error;
      }
      expect(result.value).toEqual({
        created: 'bin/tui.ts',
        dependency: '@ontrails/vercel-tui',
      });
      const source = readFileSync(join(root, 'bin/tui.ts'), 'utf8');
      expect(source).toContain("from '@ontrails/tui'");
      expect(source).toContain("from '@ontrails/vercel-tui'");
      expect(source).toContain(
        "import { starter as start } from '@ontrails/vercel-tui'"
      );
      expect(source).not.toContain("from 'tui'");
      expect(source).toContain(
        "resolveTrailsOverlays(appModule, '../src/app.js')"
      );
      expect(source).toContain('await launch(app, { overlays })');
      expect(source).toContain('const launch: TuiStarter = start;');
      expect(source).toContain('if (result.isErr())');
      expect(source).toContain('process.exitCode = 1');
      expect(source).not.toContain('@ontrails/adapter-kit');
      expect(source).not.toContain('@ontrails/source');
      const dependencies = readJson(join(root, 'package.json'))[
        'dependencies'
      ] as Record<string, string>;
      expect(dependencies).toMatchObject({
        '@ontrails/core': ontrailsPackageRange,
        '@ontrails/tui': ontrailsPackageRange,
        '@ontrails/vercel-tui': ontrailsPackageRange,
        tui: '^0.4.1',
      });
    }
  );

  test('accepts an installed future adapter registered for tui', async () => {
    const root = makeProject();
    linkTuiTargetOwner(root);
    linkPackage(root, '@ontrails/core', join(repoRoot, 'packages/core'));
    writeAdapterManifest(
      root,
      '@fixture/opentui',
      'tui',
      managedAdapterSource,
      'openTerminal'
    );

    const result = await addSurface.implementation(
      { adapter: '@fixture/opentui', dir: root, surface: 'tui' },
      {} as never
    );

    expect(result.isOk()).toBe(true);
    if (result.isErr()) {
      throw result.error;
    }
    expect(result.value.dependency).toBe('@fixture/opentui');
    const source = readFileSync(join(root, 'bin/tui.ts'), 'utf8');
    expect(source).toContain("from '@fixture/opentui'");
    expect(source).toContain('openTerminal as start');
    expect(source).toContain('await launch(app, { overlays })');
    expect(source).not.toContain('view:');
    expect(source).not.toContain('@ontrails/adapter-kit');
    expect(source).not.toContain('@ontrails/source');
    const runtimeMarker = join(
      root,
      'node_modules/@fixture/opentui/runtime-loaded'
    );
    expect(existsSync(runtimeMarker)).toBe(false);
    const dependencies = readJson(join(root, 'package.json'))[
      'dependencies'
    ] as Record<string, string>;
    expect(dependencies['@fixture/opentui']).toBe('1.2.3');

    const booted = Bun.spawnSync({
      cmd: ['bun', 'bin/tui.ts'],
      cwd: root,
      stderr: 'pipe',
      stdout: 'pipe',
    });
    if (booted.exitCode !== 0) {
      throw new Error(booted.stderr.toString());
    }
    expect(booted.exitCode).toBe(0);
    expect(booted.stdout.toString()).toContain('CUSTOM_BOOT fixture 0');
    expect(booted.stderr.toString()).toBe('');
    expect(existsSync(runtimeMarker)).toBe(true);

    const failed = Bun.spawnSync({
      cmd: ['bun', 'bin/tui.ts'],
      cwd: root,
      env: { ...process.env, FIXTURE_FAIL: '1' },
      stderr: 'pipe',
      stdout: 'pipe',
    });
    expect(failed.exitCode).toBe(1);
    expect(failed.stderr.toString()).toContain('custom boot failed');
  });

  test.each(['@fixture/metadata-only', '@ontrails/vercel-tui'])(
    'rejects metadata-only %s without a public runtime in the same installation',
    async (adapter) => {
      const root = makeProject();
      linkTuiTargetOwner(root);
      writeAdapterManifest(root, adapter, 'tui');

      const result = await addSurface.implementation(
        { adapter, dir: root, surface: 'tui' },
        {} as never
      );

      expect(result.isErr()).toBe(true);
      if (result.isOk()) {
        throw new Error('Expected missing runtime rejection');
      }
      expect(result.error.context).toMatchObject({
        adapter,
        reason: 'missing-tui-adapter-runtime',
      });
      expect(existsSync(join(root, 'bin/tui.ts'))).toBe(false);
    }
  );

  test.each([undefined, 'start } from "other"'])(
    'rejects an undeclared or unsafe starter %s without writing an entry',
    async (scaffold) => {
      const root = makeProject();
      linkTuiTargetOwner(root);
      writeAdapterManifest(
        root,
        '@fixture/bare',
        'tui',
        'export const surface = (_app, { requiredView }) => requiredView();',
        scaffold
      );
      const result = await addSurface.implementation(
        { adapter: '@fixture/bare', dir: root, surface: 'tui' },
        {} as never
      );
      expect(result.isErr() && result.error.context).toMatchObject({
        reason: 'invalid-tui-adapter-scaffold',
      });
      expect(existsSync(join(root, 'bin/tui.ts'))).toBe(false);
      expect(
        readJson(join(root, 'package.json'))['dependencies']
      ).toBeUndefined();
    }
  );

  test('rejects a runtime module without the managed surface export', async () => {
    const root = makeProject();
    linkTuiTargetOwner(root);
    writeAdapterManifest(
      root,
      '@fixture/malformed',
      'tui',
      'export const start = () => {};\n',
      'surface'
    );

    const result = await addSurface.implementation(
      { adapter: '@fixture/malformed', dir: root, surface: 'tui' },
      {} as never
    );

    expect(result.isErr()).toBe(true);
    if (result.isOk()) {
      throw new Error('Expected surface export rejection');
    }
    expect(result.error.context).toMatchObject({
      adapter: '@fixture/malformed',
      exportName: 'surface',
      reason: 'missing-tui-adapter-surface-export',
    });
    expect(existsSync(join(root, 'bin/tui.ts'))).toBe(false);
  });

  test('rejects adapters registered for another target before writes', async () => {
    const root = makeProject();
    linkTuiTargetOwner(root);
    writeAdapterManifest(root, '@fixture/http', 'http');
    const manifest = readFileSync(join(root, 'package.json'), 'utf8');

    const result = await addSurface.implementation(
      { adapter: '@fixture/http', dir: root, surface: 'tui' },
      {} as never
    );

    expect(result.isErr()).toBe(true);
    if (result.isOk()) {
      throw new Error('Expected target mismatch');
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.context).toMatchObject({
      actualTarget: 'http',
      expectedTarget: 'tui',
      reason: 'tui-adapter-target-mismatch',
    });
    expect(readFileSync(join(root, 'package.json'), 'utf8')).toBe(manifest);
    expect(existsSync(join(root, 'bin/tui.ts'))).toBe(false);
  });

  test('rejects an adapter option for non-tui surfaces before writes', async () => {
    const root = makeProject();

    const result = await addSurface.implementation(
      { adapter: '@fixture/opentui', dir: root, surface: 'mcp' },
      {} as never
    );

    expect(result.isErr()).toBe(true);
    if (result.isOk()) {
      throw new Error('Expected adapter option rejection');
    }
    expect(result.error.context['reason']).toBe('adapter-option-requires-tui');
    expect(existsSync(join(root, 'bin/mcp.ts'))).toBe(false);
  });

  test('plans a tui entrypoint during create dry-run without writing it', async () => {
    const root = makeProject();
    const scaffoldPlan = {
      appDir: root,
      appRoot: '.',
      created: [],
      dir: root,
      dryRun: true,
      layout: 'standalone' as const,
      name: 'fixture',
      plannedOperations: [{ kind: 'write' as const, path: 'tsconfig.json' }],
    };

    const result = await createTrail.implementation(
      {
        dir: dirname(root),
        name: 'fixture',
        starter: 'empty',
        surfaces: ['tui'],
        verify: false,
        workspace: false,
      },
      {
        compose: () => Promise.resolve(Result.ok(scaffoldPlan)),
        dryRun: true,
      } as never
    );

    expect(result.isOk()).toBe(true);
    if (result.isErr()) {
      throw result.error;
    }
    expect(result.value.dryRun).toBe(true);
    expect(result.value.plannedOperations).toContainEqual({
      kind: 'write',
      path: 'bin/tui.ts',
    });
    expect(existsSync(join(root, 'bin/tui.ts'))).toBe(false);
  });
});
