import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expectErr, expectOk } from '@ontrails/testing';

import {
  compileNeedsAppError,
  resolveOperatorAppModuleContext,
  resolveOperatorProjectContext,
} from '../trails/project-context.js';
import {
  operatorProjectContextOutput,
  operatorProjectContextOutputSchema,
} from '../trails/project-context-output.js';
import { expectTrailsError } from './trail-results.fixture.js';

const initGit = (root: string): void => {
  const result = Bun.spawnSync({
    cmd: ['git', 'init', '--quiet', root],
    stderr: 'pipe',
    stdout: 'pipe',
  });
  if (!result.success) {
    throw new Error(Buffer.from(result.stderr).toString('utf8'));
  }
};

/** Read a resolved context as the variant that the test set up. */
const expectContext = <T extends object>(
  result: Awaited<ReturnType<typeof resolveOperatorProjectContext>>
): T => expectOk(result) as T;

const runGit = (cwd: string, args: readonly string[]): void => {
  const result = Bun.spawnSync({
    cmd: ['git', '-C', cwd, ...args],
    stderr: 'pipe',
    stdout: 'pipe',
  });
  if (!result.success) {
    throw new Error(Buffer.from(result.stderr).toString('utf8'));
  }
};

const writeWorkspace = (root: string): void => {
  mkdirSync(join(root, 'apps', 'alpha', 'src'), { recursive: true });
  mkdirSync(join(root, 'apps', 'beta', 'src'), { recursive: true });
  mkdirSync(join(root, 'shared'), { recursive: true });
  writeFileSync(join(root, 'apps', 'alpha', 'src', '.gitkeep'), '');
  writeFileSync(join(root, 'apps', 'beta', 'src', '.gitkeep'), '');
  writeFileSync(
    join(root, 'trails.config.ts'),
    `export default {
  workspace: {
    apps: {
      alpha: { root: 'apps/alpha' },
      beta: { entry: 'custom/topo.ts', root: 'apps/beta' },
    },
  },
};
`
  );
};

const writeWorkspaceConfigAt = (
  workspaceRoot: string,
  apps: Readonly<Record<string, string>>
): void => {
  const entries = Object.entries(apps);
  for (const [, appRoot] of entries) {
    mkdirSync(join(workspaceRoot, appRoot, 'src'), { recursive: true });
    writeFileSync(join(workspaceRoot, appRoot, 'src', '.gitkeep'), '');
  }
  const authoredApps = entries
    .map(([id, appRoot]) => `      ${id}: { root: '${appRoot}' },`)
    .join('\n');
  writeFileSync(
    join(workspaceRoot, 'trails.config.ts'),
    `export default {
  workspace: {
    apps: {
${authoredApps}
    },
  },
};
`
  );
};

const withUnavailableGit = async <T>(
  fixtureRoot: string,
  operation: () => Promise<T>
): Promise<T> => {
  const binDir = join(fixtureRoot, '.test-bin');
  mkdirSync(binDir, { recursive: true });
  const gitStub = join(binDir, 'git');
  writeFileSync(gitStub, '#!/bin/sh\nexit 127\n');
  chmodSync(gitStub, 0o755);
  const originalPath = process.env['PATH'];
  process.env['PATH'] = binDir;
  try {
    return await operation();
  } finally {
    if (originalPath === undefined) {
      delete process.env['PATH'];
    } else {
      process.env['PATH'] = originalPath;
    }
  }
};

/** Exercise the fallback boundary walk with no Git binary and no .git marker. */
const withGitlessFixture = async (
  operation: (fixtureRoot: string) => Promise<void>
): Promise<void> => {
  const fixtureRoot = realpathSync(
    mkdtempSync(join(tmpdir(), 'trails-project-context-gitless-'))
  );
  try {
    await withUnavailableGit(fixtureRoot, () => operation(fixtureRoot));
  } finally {
    rmSync(fixtureRoot, { force: true, recursive: true });
  }
};

let root: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'trails-project-context-')));
  initGit(root);
  writeWorkspace(root);
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

describe('resolveOperatorProjectContext', () => {
  test.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    'selects an explicit descendant workspace from its parent (root=%s, absolute=%s)',
    async (explicitRoot, absolute) => {
      rmSync(join(root, 'trails.config.ts'));
      const workspaceRoot = join(root, 'custom');
      writeWorkspaceConfigAt(workspaceRoot, {
        alpha: 'apps/alpha',
        beta: 'apps/beta',
      });
      const configPath = absolute
        ? join(workspaceRoot, 'trails.config.ts')
        : 'custom/trails.config.ts';
      const input = { configPath, rootDir: explicitRoot ? root : undefined };
      const workspace = await resolveOperatorProjectContext(input, {
        cwd: root,
      });
      expect(workspace.isOk()).toBe(true);
      if (workspace.isErr()) {
        throw workspace.error;
      }
      expect(workspace.value).toMatchObject({
        boundaryDir: root,
        identity: {
          configPath: join(workspaceRoot, 'trails.config.ts'),
          rootDir: workspaceRoot,
        },
        projectRoot: workspaceRoot,
        selectedExtent: 'workspace',
        selectionProvenance: 'config-path',
      });
      const output = operatorProjectContextOutput(workspace.value);
      expect(operatorProjectContextOutputSchema.safeParse(output).success).toBe(
        true
      );
      expect(output).toMatchObject({
        configuredAppIds: ['alpha', 'beta'],
        selectionProvenance: 'config-path',
      });
      expect(
        compileNeedsAppError(workspace.value as never).context
      ).toMatchObject({ reason: 'compile-needs-app' });

      const app = await resolveOperatorProjectContext(
        { ...input, app: 'beta', module: 'custom/topo.ts' },
        { cwd: root }
      );
      const appValue = expectOk(app);
      expect(appValue).toMatchObject({
        app: { configured: true, id: 'beta', modulePath: 'custom/topo.ts' },
        projectRoot: workspaceRoot,
        selectionProvenance: 'app',
      });
      const unknown = await resolveOperatorProjectContext(
        { ...input, app: 'ghost' },
        { cwd: root }
      );
      const unknownError = expectTrailsError(unknown);
      expect(unknownError.context).toMatchObject({
        configuredAppIds: ['alpha', 'beta'],
        reason: 'unknown-app',
      });
      const module = await resolveOperatorProjectContext(
        { ...input, module: 'apps/alpha/src/app.ts' },
        { cwd: root }
      );
      const moduleError = expectTrailsError(module);
      expect(moduleError.context).toMatchObject({
        reason: 'invalid-binding',
      });
    }
  );

  test.each([
    [false, false, undefined],
    [false, false, 'alpha'],
    [false, true, undefined],
    [false, true, 'alpha'],
    [true, false, undefined],
    [true, false, 'alpha'],
    [true, true, undefined],
    [true, true, 'alpha'],
  ])(
    'rejects explicit sibling selection before app selection (standalone=%s, absolute=%s, app=%s)',
    async (standalone, absolute, app) => {
      rmSync(join(root, 'trails.config.ts'));
      const workspaceRoot = join(root, 'custom');
      writeWorkspaceConfigAt(workspaceRoot, { alpha: 'apps/alpha' });
      const cwd = join(root, standalone ? 'other' : 'shared');
      if (standalone) {
        mkdirSync(join(cwd, 'src'), { recursive: true });
        writeFileSync(join(cwd, 'src', 'app.ts'), 'export const app = {};\n');
      }
      const result = await resolveOperatorProjectContext(
        {
          app,
          configPath: absolute
            ? join(workspaceRoot, 'trails.config.ts')
            : '../custom/trails.config.ts',
        },
        { cwd }
      );
      const error = expectTrailsError(result);
      expect(error.context).toMatchObject({
        reason: 'outside-project',
      });
    }
  );

  test.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    'preserves explicit-root app overrides from a sibling (parentRoot=%s, absolute=%s)',
    async (parentRoot, absolute) => {
      rmSync(join(root, 'trails.config.ts'));
      const workspaceRoot = join(root, 'custom');
      writeWorkspaceConfigAt(workspaceRoot, {
        alpha: 'apps/alpha',
        beta: 'apps/beta',
      });
      const relativeConfigPath = parentRoot
        ? 'custom/trails.config.ts'
        : 'trails.config.ts';
      const input = {
        app: 'beta',
        configPath: absolute
          ? join(workspaceRoot, 'trails.config.ts')
          : relativeConfigPath,
        rootDir: parentRoot ? root : workspaceRoot,
      };
      const context = await resolveOperatorProjectContext(input, {
        cwd: join(root, 'shared'),
      });
      const contextValue = expectOk(context);
      expect(contextValue).toMatchObject({
        app: { id: 'beta' },
        projectRoot: workspaceRoot,
        selectionProvenance: 'app',
      });
      const nested = await resolveOperatorProjectContext(
        { ...input, configPath: 'trails.config.ts', rootDir: undefined },
        { cwd: join(workspaceRoot, 'apps', 'alpha', 'src') }
      );
      const nestedValue = expectOk(nested);
      expect(nestedValue).toMatchObject({
        app: { id: 'beta' },
        projectRoot: workspaceRoot,
        selectionProvenance: 'app',
      });
    }
  );

  test.each(['custom.config.ts', 'absolute'])(
    'selects workspace identity from an explicit %s config path',
    async (pathKind) => {
      const configPath = join(root, 'custom.config.ts');
      renameSync(join(root, 'trails.config.ts'), configPath);
      const input = {
        configPath: pathKind === 'absolute' ? configPath : 'custom.config.ts',
      };

      const workspace = await resolveOperatorProjectContext(input, {
        cwd: root,
      });
      const workspaceValue = expectOk(workspace);
      expect(workspaceValue).toMatchObject({
        identity: { apps: [{ id: 'alpha' }, { id: 'beta' }], configPath },
        projectRoot: root,
        selectedExtent: 'workspace',
        selectionProvenance: 'cwd',
      });

      const app = await resolveOperatorProjectContext(
        { ...input, app: 'beta' },
        { cwd: root }
      );
      const appValue = expectOk(app);
      expect(appValue).toMatchObject({
        app: { id: 'beta', modulePath: 'custom/topo.ts' },
        selectedExtent: 'configured-app',
        selectionProvenance: 'app',
      });

      const withoutSelection = await resolveOperatorProjectContext(
        {},
        { cwd: root }
      );
      const withoutSelectionValue = expectOk(withoutSelection);
      expect(withoutSelectionValue).toMatchObject({
        identity: { apps: [] },
        selectedExtent: 'standalone-app',
      });
    }
  );

  test.each(['relative', 'absolute'] as const)(
    'bases a %s config path at the owning workspace from nested CWD',
    async (pathKind) => {
      const configPath = join(root, 'trails.config.ts');
      const input = {
        configPath: pathKind === 'absolute' ? configPath : 'trails.config.ts',
      };
      const runtime = { cwd: join(root, 'apps', 'alpha', 'src') };
      const context = await resolveOperatorProjectContext(input, runtime);
      if (context.isErr()) {
        throw context.error;
      }
      expect(context.value).toMatchObject({
        app: { id: 'alpha' },
        identity: { configPath },
        projectRoot: root,
        selectedExtent: 'configured-app',
        selectionProvenance: 'cwd',
      });
      const explicitApp = await resolveOperatorProjectContext(
        { ...input, app: 'beta' },
        runtime
      );
      const explicitAppValue = expectOk(explicitApp);
      expect(explicitAppValue).toMatchObject({
        app: { id: 'beta', modulePath: 'custom/topo.ts' },
        projectRoot: root,
        selectedExtent: 'configured-app',
        selectionProvenance: 'app',
      });
    }
  );

  test.each(['relative', 'absolute', 'symlink'] as const)(
    'rejects a %s explicit config outside a nested Git collection',
    async (pathKind) => {
      const nestedRoot = join(root, 'apps', 'alpha');
      initGit(nestedRoot);
      const outerConfig = join(root, 'trails.config.ts');
      const configPath = {
        absolute: outerConfig,
        relative: '../../trails.config.ts',
        symlink: 'selected.config.ts',
      }[pathKind];
      if (pathKind === 'symlink') {
        symlinkSync(outerConfig, join(nestedRoot, configPath));
      }
      const result = await resolveOperatorProjectContext(
        { configPath },
        { cwd: nestedRoot }
      );
      const error = expectErr(result);
      expect(error.message).toContain('outside discovery boundary');
    }
  );

  test('keeps explicit config selection subject to overlapping workspace validation', async () => {
    writeWorkspaceConfigAt(join(root, 'apps', 'alpha'), {
      inner: 'apps/inner',
    });
    const result = await resolveOperatorProjectContext(
      { configPath: 'trails.config.ts' },
      { cwd: join(root, 'apps', 'alpha') }
    );
    const error = expectErr(result);
    expect(error.message).toContain(
      'Nested Trails workspaces are not supported'
    );
  });

  test('selects an explicit configured app from the workspace root', async () => {
    const context = expectContext<{
      readonly app: {
        readonly id: string;
        readonly modulePath: string;
        readonly moduleSource: string;
        readonly root: string;
      };
      readonly selectedExtent: string;
      readonly selectionProvenance: string;
    }>(await resolveOperatorProjectContext({ app: 'beta' }, { cwd: root }));

    expect(context).toMatchObject({
      app: {
        id: 'beta',
        modulePath: 'custom/topo.ts',
        moduleSource: 'config',
        root: 'apps/beta',
      },
      selectedExtent: 'configured-app',
      selectionProvenance: 'app',
    });
  });

  test('selects one app from nested CWD and keeps module overrides app-local', async () => {
    const context = expectContext<{
      readonly app: {
        readonly id: string;
        readonly modulePath: string;
        readonly moduleSource: string;
      };
      readonly selectedExtent: string;
      readonly selectionProvenance: string;
    }>(
      await resolveOperatorProjectContext(
        { module: 'src/alternate.ts' },
        { cwd: join(root, 'apps', 'alpha', 'src') }
      )
    );

    expect(context).toMatchObject({
      app: {
        id: 'alpha',
        modulePath: 'src/alternate.ts',
        moduleSource: 'module',
      },
      selectedExtent: 'configured-app',
      selectionProvenance: 'cwd',
    });
  });

  const writeNestedPackage = (
    files: Readonly<Record<string, string>>
  ): string => {
    const nested = join(root, 'apps', 'alpha', 'examples', 'starter');
    mkdirSync(join(nested, 'src', 'trails'), { recursive: true });
    for (const [path, content] of Object.entries(files)) {
      writeFileSync(join(nested, path), content);
    }
    return nested;
  };
  const trailsManifest = JSON.stringify({
    dependencies: { '@ontrails/core': '^0.9.0' },
    name: 'starter',
  });

  test.each([
    ['app entry', { 'package.json': trailsManifest, 'src/app.ts': '' }],
    ['compiled lock', { 'package.json': trailsManifest, 'trails.lock': '{}' }],
  ])(
    'selects a standalone project with its own %s inside a configured app',
    async (_marker, files) => {
      const nested = writeNestedPackage(files);

      for (const cwd of [nested, join(nested, 'src', 'trails')]) {
        expect(
          expectOk(await resolveOperatorProjectContext({}, { cwd }))
        ).toMatchObject({
          app: { configured: false, lockPath: join(nested, 'trails.lock') },
          projectRoot: nested,
          selectedExtent: 'standalone-app',
          selectionProvenance: 'cwd',
        });
      }
    }
  );

  test('lets --app reach the surrounding app from a nested standalone project', async () => {
    const nested = writeNestedPackage({
      'package.json': trailsManifest,
      'src/app.ts': '',
    });

    expect(
      expectOk(
        await resolveOperatorProjectContext({ app: 'alpha' }, { cwd: nested })
      )
    ).toMatchObject({
      app: { id: 'alpha' },
      selectedExtent: 'configured-app',
      selectionProvenance: 'app',
    });
  });

  test.each([
    ['plain source folder', { 'src/app.ts': '' }],
    [
      'package that does not use Trails',
      { 'package.json': '{"name":"web"}', 'src/app.ts': '' },
    ],
    [
      'Trails helper package without an app',
      { 'package.json': trailsManifest },
    ],
    ['unreadable manifest', { 'package.json': '{', 'src/app.ts': '' }],
  ])('keeps a nested %s with the surrounding app', async (_kind, files) => {
    const nested = writeNestedPackage(files);

    expect(
      expectOk(await resolveOperatorProjectContext({}, { cwd: nested }))
    ).toMatchObject({
      app: { id: 'alpha' },
      selectedExtent: 'configured-app',
    });
  });

  test('keeps configured workspace identity from nested CWD without Git metadata', async () => {
    rmSync(join(root, '.git'), { force: true, recursive: true });
    writeFileSync(join(root, 'apps', 'alpha', 'trails.lock'), '{}\n');

    const context = expectContext<{
      readonly app: { readonly configured: boolean; readonly id: string };
      readonly projectRoot: string;
      readonly selectedExtent: string;
      readonly selectionProvenance: string;
    }>(
      await resolveOperatorProjectContext(
        {},
        { cwd: join(root, 'apps', 'alpha', 'src') }
      )
    );

    expect(context).toMatchObject({
      app: { configured: true, id: 'alpha' },
      projectRoot: realpathSync(root),
      selectedExtent: 'configured-app',
      selectionProvenance: 'cwd',
    });
  });

  test('falls back to configured discovery when git is unavailable', async () => {
    await withUnavailableGit(root, async () => {
      const context = expectContext<{
        readonly app: { readonly id: string };
        readonly selectedExtent: string;
      }>(
        await resolveOperatorProjectContext(
          {},
          { cwd: join(root, 'apps', 'alpha', 'src') }
        )
      );

      expect(context).toMatchObject({
        app: { id: 'alpha' },
        selectedExtent: 'configured-app',
      });
    });
  });

  test.each(['directory', 'file'] as const)(
    'does not cross a nested Git %s marker when Git is unavailable',
    async (markerKind) => {
      const nestedRoot = join(root, 'nested-repository');
      const nestedCwd = join(nestedRoot, 'src');
      mkdirSync(nestedCwd, { recursive: true });
      writeFileSync(
        join(nestedRoot, 'trails.config.ts'),
        'export default {};\n'
      );
      if (markerKind === 'directory') {
        mkdirSync(join(nestedRoot, '.git'));
      } else {
        writeFileSync(join(nestedRoot, '.git'), 'gitdir: ../fixture.git\n');
      }

      await withUnavailableGit(nestedRoot, async () => {
        const context = expectContext<{
          readonly projectRoot: string;
          readonly selectedExtent: string;
        }>(await resolveOperatorProjectContext({}, { cwd: nestedCwd }));

        expect(context).toMatchObject({
          projectRoot: realpathSync(nestedRoot),
          selectedExtent: 'standalone-app',
        });
      });
    }
  );

  test('fails closed on nested workspaces without a Git marker', async () => {
    await withGitlessFixture(async (fixtureRoot) => {
      writeWorkspaceConfigAt(fixtureRoot, { outer: 'apps/outer' });
      const innerRoot = join(fixtureRoot, 'projects', 'inner');
      mkdirSync(innerRoot, { recursive: true });
      writeWorkspaceConfigAt(innerRoot, { alpha: 'apps/alpha' });

      const result = await resolveOperatorProjectContext(
        {},
        { cwd: join(innerRoot, 'apps', 'alpha', 'src') }
      );

      const error = expectErr(result);
      expect(error.message).toContain(
        'Nested Trails workspaces are not supported'
      );
      expect(error.message).toContain(`${fixtureRoot}, ${innerRoot}`);
    });
  });

  test('keeps one workspace selectable without a Git marker', async () => {
    await withGitlessFixture(async (fixtureRoot) => {
      writeWorkspaceConfigAt(fixtureRoot, { alpha: 'apps/alpha' });

      const context = expectContext<{
        readonly app: { readonly configured: boolean; readonly id: string };
        readonly boundaryDir: string;
        readonly projectRoot: string;
        readonly selectedExtent: string;
      }>(
        await resolveOperatorProjectContext(
          {},
          { cwd: join(fixtureRoot, 'apps', 'alpha', 'src') }
        )
      );

      expect(context).toMatchObject({
        app: { configured: true, id: 'alpha' },
        boundaryDir: fixtureRoot,
        projectRoot: fixtureRoot,
        selectedExtent: 'configured-app',
      });
    });
  });

  test('keeps a standalone source owner without a Git marker', async () => {
    await withGitlessFixture(async (fixtureRoot) => {
      writeFileSync(
        join(fixtureRoot, 'trails.config.ts'),
        'export default {};\n'
      );
      mkdirSync(join(fixtureRoot, 'src', 'trails'), { recursive: true });
      writeFileSync(join(fixtureRoot, 'src', 'app.ts'), 'export default {};\n');

      const context = expectContext<{
        readonly app: {
          readonly configured: boolean;
          readonly modulePath: string;
          readonly rootDir: string;
        };
        readonly projectRoot: string;
        readonly selectedExtent: string;
      }>(
        await resolveOperatorProjectContext(
          {},
          { cwd: join(fixtureRoot, 'src') }
        )
      );

      expect(context).toMatchObject({
        app: {
          configured: false,
          modulePath: 'src/app.ts',
          rootDir: fixtureRoot,
        },
        projectRoot: fixtureRoot,
        selectedExtent: 'standalone-app',
      });
    });
  });

  test.each(['trails.config.ts', 'selected.config.ts'] as const)(
    'bases %s at the standalone source owner from nested CWD',
    async (configPath) => {
      rmSync(join(root, 'trails.config.ts'));
      writeFileSync(join(root, configPath), 'export default {};\n');
      mkdirSync(join(root, 'src', 'trails'), { recursive: true });
      writeFileSync(join(root, 'src', 'app.ts'), 'export default {};\n');

      const context = await resolveOperatorProjectContext(
        { configPath },
        { cwd: join(root, 'src', 'trails') }
      );
      const contextValue = expectOk(context);
      expect(contextValue).toMatchObject({
        app: { configured: false, modulePath: 'src/app.ts', rootDir: root },
        identity: { configPath: join(root, configPath) },
        projectRoot: root,
        selectedExtent: 'standalone-app',
      });
    }
  );

  test('keeps a nested app root ahead of an ancestor non-workspace config', async () => {
    writeFileSync(
      join(root, 'trails.config.ts'),
      'export default { warden: { format: "human" } };\n'
    );
    const appRoot = join(root, 'apps', 'standalone');
    mkdirSync(join(appRoot, 'src', 'trails'), { recursive: true });
    writeFileSync(join(appRoot, 'src', 'app.ts'), 'export default {};\n');
    const canonicalAppRoot = realpathSync(appRoot);

    const context = expectContext<{
      readonly app: {
        readonly modulePath: string;
        readonly rootDir: string;
      };
      readonly projectRoot: string;
      readonly selectedExtent: string;
    }>(
      await resolveOperatorProjectContext(
        { module: './src/app.ts' },
        { cwd: appRoot }
      )
    );

    expect(context).toMatchObject({
      app: { modulePath: './src/app.ts', rootDir: canonicalAppRoot },
      projectRoot: canonicalAppRoot,
      selectedExtent: 'standalone-app',
    });
  });

  test.each(['lock', 'source'] as const)(
    'keeps a nested app root ahead of an ancestor %s marker',
    async (markerKind) => {
      rmSync(join(root, 'trails.config.ts'));
      if (markerKind === 'lock') {
        writeFileSync(join(root, 'trails.lock'), '{}\n');
      } else {
        mkdirSync(join(root, 'src', 'trails'), { recursive: true });
      }
      const appRoot = join(root, 'apps', 'standalone');
      mkdirSync(join(appRoot, 'src'), { recursive: true });
      writeFileSync(join(appRoot, 'src', 'app.ts'), 'export default {};\n');
      const canonicalAppRoot = realpathSync(appRoot);

      const context = expectContext<{
        readonly app: { readonly rootDir: string };
        readonly projectRoot: string;
        readonly selectedExtent: string;
      }>(await resolveOperatorProjectContext({}, { cwd: appRoot }));

      expect(context).toMatchObject({
        app: { rootDir: canonicalAppRoot },
        projectRoot: canonicalAppRoot,
        selectedExtent: 'standalone-app',
      });
    }
  );

  test('discovers the sole nested app module in a standalone project', async () => {
    rmSync(join(root, 'trails.config.ts'));
    writeFileSync(
      join(root, 'apps', 'alpha', 'src', 'app.ts'),
      'export default {};\n'
    );

    const context = expectOk(
      await resolveOperatorProjectContext({}, { cwd: root })
    );
    const discovered = expectContext<{
      readonly app: {
        readonly modulePath: string;
        readonly moduleSource: string;
      };
      readonly selectedExtent: string;
    }>(resolveOperatorAppModuleContext(context as never));

    expect(discovered).toMatchObject({
      app: {
        modulePath: 'apps/alpha/src/app.ts',
        moduleSource: 'convention',
      },
      selectedExtent: 'standalone-app',
    });
  });

  test.each(['src', 'src/trails'])(
    'keeps the owner of a standalone source marker from nested %s CWD',
    async (cwd) => {
      rmSync(join(root, 'trails.config.ts'));
      rmSync(join(root, 'apps'), { force: true, recursive: true });
      mkdirSync(join(root, 'src', 'trails'), { recursive: true });
      writeFileSync(join(root, 'src', 'app.ts'), 'export default {};\n');
      const canonicalRoot = realpathSync(root);

      const context = expectContext<{
        readonly app: {
          readonly modulePath: string;
          readonly rootDir: string;
        };
        readonly projectRoot: string;
      }>(await resolveOperatorProjectContext({}, { cwd: join(root, cwd) }));

      expect(context).toMatchObject({
        app: { modulePath: 'src/app.ts', rootDir: canonicalRoot },
        projectRoot: canonicalRoot,
      });
    }
  );

  test('preserves standalone ambiguity across nested app modules', async () => {
    rmSync(join(root, 'trails.config.ts'));
    writeFileSync(
      join(root, 'apps', 'alpha', 'src', 'app.ts'),
      'export default {};\n'
    );
    writeFileSync(
      join(root, 'apps', 'beta', 'src', 'app.ts'),
      'export default {};\n'
    );

    const context = expectOk(
      await resolveOperatorProjectContext({}, { cwd: root })
    );
    const result = resolveOperatorAppModuleContext(context as never);

    const error = expectErr(result);
    expect(error.message).toContain('apps/alpha/src/app.ts');
    expect(error.message).toContain('apps/beta/src/app.ts');
    expect(error.message).toContain('--module');
  });

  test('selects workspace extent only at the configured root', async () => {
    const context = expectContext<{
      readonly apps: readonly { readonly id: string }[];
      readonly selectedExtent: string;
      readonly selectionProvenance: string;
    }>(await resolveOperatorProjectContext({}, { cwd: root }));

    expect(context.selectedExtent).toBe('workspace');
    expect(context.selectionProvenance).toBe('cwd');
    expect(context.apps.map((app) => app.id)).toEqual(['alpha', 'beta']);
    expect(compileNeedsAppError(context as never).context).toMatchObject({
      configuredAppIds: ['alpha', 'beta'],
      reason: 'compile-needs-app',
    });
  });

  test('returns typed choices for an unknown app', async () => {
    const result = await resolveOperatorProjectContext(
      { app: 'ghost' },
      { cwd: root }
    );

    const error = expectTrailsError(result);
    expect(error.context).toMatchObject({
      configuredAppIds: ['alpha', 'beta'],
      reason: 'unknown-app',
      requestedAppId: 'ghost',
    });
  });

  test('does not let module selection downgrade workspace extent', async () => {
    const result = await resolveOperatorProjectContext(
      { module: 'apps/alpha/src/app.ts' },
      { cwd: root }
    );

    const error = expectTrailsError(result);
    expect(error.context).toMatchObject({ reason: 'invalid-binding' });
  });

  test('fails outside configured app roots instead of guessing', async () => {
    const result = await resolveOperatorProjectContext(
      {},
      { cwd: join(root, 'shared') }
    );

    const error = expectTrailsError(result);
    expect(error.context).toMatchObject({ reason: 'outside-project' });
  });

  test('an explicit nested root does not adopt config above its boundary', async () => {
    const appRoot = realpathSync(join(root, 'apps', 'alpha'));
    const context = expectContext<{
      readonly app: { readonly configured: boolean; readonly rootDir: string };
      readonly projectRoot: string;
      readonly selectedExtent: string;
      readonly selectionProvenance: string;
    }>(
      await resolveOperatorProjectContext({ rootDir: appRoot }, { cwd: root })
    );

    expect(context).toMatchObject({
      app: { configured: false, rootDir: appRoot },
      projectRoot: appRoot,
      selectedExtent: 'standalone-app',
      selectionProvenance: 'root-dir',
    });
  });

  test('resolves a relative explicit root against the runtime CWD', async () => {
    const appRoot = realpathSync(join(root, 'apps', 'alpha'));
    const context = expectContext<{
      readonly app: { readonly configured: boolean; readonly rootDir: string };
      readonly projectRoot: string;
      readonly selectionProvenance: string;
    }>(
      await resolveOperatorProjectContext(
        { rootDir: '..' },
        { cwd: join(appRoot, 'src') }
      )
    );

    expect(context).toMatchObject({
      app: { configured: false, rootDir: appRoot },
      projectRoot: appRoot,
      selectionProvenance: 'root-dir',
    });
  });

  test('an explicit workspace boundary still lets nested CWD select its configured app', async () => {
    const context = expectContext<{
      readonly app: { readonly id: string };
      readonly selectedExtent: string;
      readonly selectionProvenance: string;
    }>(
      await resolveOperatorProjectContext(
        { rootDir: root },
        { cwd: join(root, 'apps', 'alpha', 'src') }
      )
    );

    expect(context).toMatchObject({
      app: { id: 'alpha' },
      selectedExtent: 'configured-app',
      selectionProvenance: 'cwd',
    });
  });

  test('matches a symlinked nested CWD to a canonical explicit workspace boundary', async () => {
    const alias = `${root}-alias`;
    symlinkSync(root, alias, 'dir');

    try {
      const context = expectContext<{
        readonly app: { readonly id: string };
        readonly selectedExtent: string;
        readonly selectionProvenance: string;
      }>(
        await resolveOperatorProjectContext(
          { rootDir: realpathSync(root) },
          { cwd: join(alias, 'apps', 'alpha', 'src') }
        )
      );

      expect(context).toMatchObject({
        app: { id: 'alpha' },
        selectedExtent: 'configured-app',
        selectionProvenance: 'cwd',
      });
    } finally {
      rmSync(alias, { force: true });
    }
  });

  test('matches a canonical nested CWD to a symlinked explicit workspace boundary', async () => {
    const alias = `${root}-alias`;
    symlinkSync(root, alias, 'dir');

    try {
      const context = expectContext<{
        readonly app: { readonly id: string };
        readonly selectedExtent: string;
        readonly selectionProvenance: string;
      }>(
        await resolveOperatorProjectContext(
          { rootDir: alias },
          { cwd: join(realpathSync(root), 'apps', 'alpha', 'src') }
        )
      );

      expect(context).toMatchObject({
        app: { id: 'alpha' },
        selectedExtent: 'configured-app',
        selectionProvenance: 'cwd',
      });
    } finally {
      rmSync(alias, { force: true });
    }
  });

  test('uses the linked worktree as the project boundary', async () => {
    const linkedRoot = `${root}-linked`;
    runGit(root, ['add', '.']);
    runGit(root, [
      '-c',
      'user.name=Trails',
      '-c',
      'user.email=trails@example.invalid',
      'commit',
      '--quiet',
      '-m',
      'fixture',
    ]);
    runGit(root, [
      'worktree',
      'add',
      '--quiet',
      '-b',
      'fixture-linked',
      linkedRoot,
    ]);

    try {
      const context = expectContext<{
        readonly app: { readonly id: string; readonly rootDir: string };
        readonly boundaryDir: string;
        readonly projectRoot: string;
        readonly selectionProvenance: string;
      }>(
        await resolveOperatorProjectContext(
          {},
          { cwd: join(linkedRoot, 'apps', 'alpha', 'src') }
        )
      );
      const canonicalLinkedRoot = realpathSync(linkedRoot);

      expect(context).toMatchObject({
        app: {
          id: 'alpha',
          rootDir: join(canonicalLinkedRoot, 'apps', 'alpha'),
        },
        boundaryDir: canonicalLinkedRoot,
        projectRoot: canonicalLinkedRoot,
        selectionProvenance: 'cwd',
      });
    } finally {
      runGit(root, ['worktree', 'remove', '--force', linkedRoot]);
      rmSync(linkedRoot, { force: true, recursive: true });
    }
  });
});
