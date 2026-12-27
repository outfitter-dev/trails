import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';
/* oxlint-disable-next-line eslint-plugin-jest/no-conditional-expect -- result-shape assertions branch on isOk/isErr */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  AmbiguousError,
  NotFoundError,
  ValidationError,
  executeTrail,
} from '@ontrails/core';
import type { Result } from '@ontrails/core';

import { resolveRunTargetProject, runTrail } from '../trails/run.js';

interface AppSpec {
  readonly name: string;
  readonly trailIds: readonly string[];
}

const writeFixture = (filePath: string, contents: string): void => {
  mkdirSync(join(filePath, '..'), { recursive: true });
  writeFileSync(filePath, contents);
};

const writeWorkspace = (
  workspaceRoot: string,
  apps: readonly AppSpec[]
): void => {
  writeFixture(
    join(workspaceRoot, 'package.json'),
    `${JSON.stringify(
      {
        name: 'run-trail-test-fixture',
        private: true,
        type: 'module',
        workspaces: ['apps/*'],
      },
      null,
      2
    )}\n`
  );
  writeFixture(
    join(workspaceRoot, 'trails.config.json'),
    `${JSON.stringify(
      {
        workspace: {
          apps: Object.fromEntries(
            apps.map((app) => [app.name, { root: `apps/${app.name}` }])
          ),
        },
      },
      null,
      2
    )}\n`
  );

  for (const spec of apps) {
    const appDir = join(workspaceRoot, 'apps', spec.name);
    writeFixture(
      join(appDir, 'package.json'),
      `${JSON.stringify(
        {
          name: spec.name,
          private: true,
          trails: { module: 'src/app.ts' },
          type: 'module',
        },
        null,
        2
      )}\n`
    );
    const trails = spec.trailIds
      .map(
        (id, index) =>
          `const trail${index} = trail(${JSON.stringify(id)}, { implementation: () => Result.ok(null), intent: 'read' });`
      )
      .join('\n');
    writeFixture(
      join(appDir, 'src/app.ts'),
      [
        `import { Result, topo, trail } from '@ontrails/core';`,
        trails,
        `export const app = topo(${JSON.stringify(spec.name)}, [${spec.trailIds.map((_, index) => `trail${index}`).join(', ')}]);`,
        '',
      ].join('\n')
    );
  }
};

const writeExecutableWorkspace = (workspaceRoot: string): void => {
  writeFixture(
    join(workspaceRoot, 'package.json'),
    `${JSON.stringify(
      {
        dependencies: {
          '@ontrails/core': 'workspace:^',
          zod: 'catalog:',
        },
        name: 'run-trail-executable-fixture',
        private: true,
        type: 'module',
        workspaces: ['apps/*'],
      },
      null,
      2
    )}\n`
  );

  const appDir = join(workspaceRoot, 'apps', 'app-a');
  writeFixture(
    join(appDir, 'package.json'),
    `${JSON.stringify(
      {
        name: 'app-a',
        private: true,
        trails: { module: 'src/app.ts' },
        type: 'module',
      },
      null,
      2
    )}\n`
  );
  writeFixture(
    join(appDir, 'src/app.ts'),
    [
      `import { Result, topo, trail, ValidationError } from '@ontrails/core';`,
      `import { z } from 'zod';`,
      ``,
      `const add = trail('entity.add', {`,
      `  implementation: (input) => Result.ok({ name: input.name }),`,
      `  input: z.object({ name: z.string() }),`,
      `  intent: 'write',`,
      `  output: z.object({ name: z.string() }),`,
      `  permit: { scopes: ['entity:write'] },`,
      `});`,
      ``,
      `const currentRoot = trail('context.cwd', {`,
      `  implementation: (_input, ctx) => Result.ok(ctx.cwd),`,
      `  input: z.undefined(),`,
      `  intent: 'read',`,
      `  output: z.string(),`,
      `});`,
      ``,
      `const ping = trail('entity.ping', {`,
      `  implementation: () => Result.ok('pong'),`,
      `  input: z.object({}),`,
      `  intent: 'read',`,
      `  output: z.string(),`,
      `});`,
      ``,
      `const showPeak = trail('peak.show', {`,
      `  implementation: (input) => Result.ok({ id: input.id }),`,
      `  input: z.object({ id: z.string(), units: z.string().optional() }),`,
      `  intent: 'read',`,
      `  output: z.object({ id: z.string() }),`,
      `});`,
      ``,
      `const parseNote = trail('note.parse', {`,
      `  implementation: (input) => Result.ok(input.input),`,
      `  input: z.object({ input: z.string() }),`,
      `  intent: 'read',`,
      `  output: z.string(),`,
      `});`,
      ``,
      `let defaults = 0;`,
      `const greet = trail('entity.greet', {`,
      `  implementation: (input) => Result.ok(input.name),`,
      `  input: z.object({ name: z.string() }).default(() => ({ name: 'default ' + (defaults += 1) })),`,
      `  intent: 'read',`,
      `  output: z.string(),`,
      `});`,
      ``,
      `const checkPeak = trail('peak.check', {`,
      `  implementation: (input) => Result.err(new ValidationError('read ' + input.reads, { context: { issues: [{ message: 'unknown peak', path: ['id'] }] } })),`,
      `  input: z.object({}).transform(() => ({ reads: (globalThis.peakReads = (globalThis.peakReads ?? 0) + 1) })),`,
      `  intent: 'read',`,
      `  output: z.string(),`,
      `});`,
      ``,
      `export const app = topo('app-a', [add, currentRoot, ping, greet, showPeak, parseNote, checkPeak]);`,
      ``,
    ].join('\n')
  );
};

const expectErr = <T, E extends Error>(result: Result<T, E>): E => {
  if (result.isOk()) {
    throw new Error('Expected Result.err but got Result.ok');
  }
  return result.error;
};

const trailsRunPermit = {
  actors: [],
  id: 'test-permit',
  scopes: ['trails:run'],
} as const;

const executeRunTrail = async (
  input: unknown,
  scopes: readonly string[] = trailsRunPermit.scopes
): Promise<Result<unknown, Error>> =>
  await executeTrail(runTrail, input, {
    ctx: { permit: { actors: [], id: trailsRunPermit.id, scopes } },
  });

const workspaceTmpRoot = workspaceFixtureRoot;

let workspaceRoot: string;

beforeEach(() => {
  mkdirSync(workspaceTmpRoot, { recursive: true });
  workspaceRoot = join(
    workspaceTmpRoot,
    `run-trail-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
  mkdirSync(workspaceRoot, { recursive: true });
});

afterEach(() => {
  rmSync(workspaceRoot, { force: true, recursive: true });
});

describe('runTrail collision resolution', () => {
  test('returns AmbiguousError when trail id is exposed by multiple apps and no --app is given', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['shared.id', 'a.only'] },
      { name: 'app-b', trailIds: ['shared.id', 'b.only'] },
    ]);

    const result = await executeRunTrail({
      id: 'shared.id',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(AmbiguousError);
    expect(error.message).toBe(
      "Trail ID 'shared.id' exists in apps: app-a, app-b. Re-run with --app <id>."
    );
    if (error instanceof AmbiguousError) {
      expect(error.context).toEqual({
        candidates: ['app-a', 'app-b'],
        trailId: 'shared.id',
      });
    }
  });

  test('returns NotFoundError when trail id is not present in any workspace app', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);

    const result = await executeRunTrail({
      id: 'never.here',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toContain("Trail 'never.here' was not found");
  });

  test('includes the requested --app when an override cannot find the trail id', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);

    const result = await executeRunTrail({
      app: 'app-a',
      id: 'never.here',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toContain("Trail 'never.here' was not found");
    expect(error.message).toContain("for app 'app-a'");
    if (error instanceof NotFoundError) {
      expect(error.context).toEqual({
        requestedApp: 'app-a',
        rootDir: workspaceRoot,
        trailId: 'never.here',
      });
    }
  });

  test('isolates an explicit app miss from an unavailable unrelated app', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);
    writeFixture(
      join(workspaceRoot, 'apps/app-b/src/app.ts'),
      `throw new Error('BETA_BOOT_SENTINEL');\n`
    );

    const result = await executeRunTrail({
      app: 'app-a',
      id: 'never.here',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).not.toContain('BETA_BOOT_SENTINEL');
    expect(error.message).toContain('Ownership coaching is incomplete');
    if (error instanceof NotFoundError) {
      expect(error.context).toEqual({
        requestedApp: 'app-a',
        rootDir: workspaceRoot,
        trailId: 'never.here',
        unavailableAppIds: ['app-b'],
      });
    }
  });

  test('does not make definitive wrong-owner claims from an incomplete scan', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['target.id'] },
      { name: 'app-c', trailIds: ['c.only'] },
    ]);
    writeFixture(
      join(workspaceRoot, 'apps/app-c/src/app.ts'),
      `throw new Error('CHARLIE_BOOT_SENTINEL');\n`
    );

    const result = await executeRunTrail({
      app: 'app-a',
      id: 'target.id',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toContain('Ownership coaching is incomplete');
    expect(error.message).not.toContain("owned by 'app-b'");
    if (error instanceof NotFoundError) {
      expect(error.context).toMatchObject({
        requestedApp: 'app-a',
        unavailableAppIds: ['app-c'],
      });
    }
  });

  test('keeps workspace ownership discovery fail-closed when an app is unavailable', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);
    writeFixture(
      join(workspaceRoot, 'apps/app-b/src/app.ts'),
      `throw new Error('BETA_BOOT_SENTINEL');\n`
    );

    const result = await executeRunTrail({
      id: 'never.here',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toContain('BETA_BOOT_SENTINEL');
  });

  test('rejects an --app override that does not own the requested trail id with AmbiguousError', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['shared.id'] },
      { name: 'app-b', trailIds: ['shared.id'] },
      { name: 'app-c', trailIds: ['c.only'] },
    ]);

    const result = await executeRunTrail({
      app: 'app-c',
      id: 'shared.id',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(AmbiguousError);
    if (error instanceof AmbiguousError) {
      expect(error.context).toEqual({
        candidates: ['app-a', 'app-b'],
        trailId: 'shared.id',
      });
    }
  });

  test('rejects an --app override that does not own a sole-owner trail id with NotFoundError naming the actual owner', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['unique.id'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);

    const result = await executeRunTrail({
      app: 'app-b',
      id: 'unique.id',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toContain("'unique.id'");
    expect(error.message).toContain("'app-a'");
    expect(error.message).toContain("'app-b'");
    if (error instanceof NotFoundError) {
      expect(error.context).toEqual({
        actualOwner: 'app-a',
        requestedApp: 'app-b',
        trailId: 'unique.id',
      });
    }
  });

  test('coaches a same-app module override that omits a trail from the default entry', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);
    writeFixture(
      join(workspaceRoot, 'apps/app-a/src/alternate.ts'),
      [
        `import { topo } from '@ontrails/core';`,
        `export const app = topo('app-a', []);`,
        '',
      ].join('\n')
    );

    const result = await executeRunTrail({
      app: 'app-a',
      id: 'a.only',
      module: 'src/alternate.ts',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toContain("module 'src/alternate.ts'");
    expect(error.message).toContain("app 'app-a'");
    expect(error.message).toContain('default entry does expose it');
    expect(error.message).not.toContain("owned by 'app-a', not 'app-a'");
    if (error instanceof NotFoundError) {
      expect(error.context).toEqual({
        modulePath: 'src/alternate.ts',
        requestedApp: 'app-a',
        trailId: 'a.only',
      });
    }
  });

  test('keeps same-app module coaching ahead of workspace owner ambiguity', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['shared.id'] },
      { name: 'app-b', trailIds: ['shared.id'] },
    ]);
    writeFixture(
      join(workspaceRoot, 'apps/app-a/src/alternate.ts'),
      [
        `import { topo } from '@ontrails/core';`,
        `export const app = topo('app-a', []);`,
        '',
      ].join('\n')
    );

    const result = await executeRunTrail({
      app: 'app-a',
      id: 'shared.id',
      module: 'src/alternate.ts',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).not.toBeInstanceOf(AmbiguousError);
    expect(error.message).toContain("module 'src/alternate.ts'");
    expect(error.message).toContain("app 'app-a'");
    expect(error.message).toContain('default entry does expose it');
  });

  test('preserves same-app module coaching when an unrelated app is unavailable', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);
    writeFixture(
      join(workspaceRoot, 'apps/app-a/src/alternate.ts'),
      [
        `import { topo } from '@ontrails/core';`,
        `export const app = topo('app-a', []);`,
        '',
      ].join('\n')
    );
    writeFixture(
      join(workspaceRoot, 'apps/app-b/src/app.ts'),
      `throw new Error('BETA_BOOT_SENTINEL');\n`
    );

    const result = await executeRunTrail({
      app: 'app-a',
      id: 'a.only',
      module: 'src/alternate.ts',
      rootDir: workspaceRoot,
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toContain('default entry does expose it');
    expect(error.message).not.toContain('BETA_BOOT_SENTINEL');
  });

  test('resolves a colliding trail id through an owning --app override', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['shared.id'] },
      { name: 'app-b', trailIds: ['shared.id'] },
    ]);

    const result = await resolveRunTargetProject(
      { app: 'app-b', rootDir: workspaceRoot },
      'shared.id',
      { cwd: workspaceRoot }
    );

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value).toMatchObject({
        context: {
          app: { id: 'app-b' },
          selectedExtent: 'configured-app',
        },
        modulePath: 'src/app.ts',
        rootDir: join(workspaceRoot, 'apps', 'app-b'),
      });
    }
  });

  test('resolves a live run target without reading saved app locks', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);
    for (const appId of ['app-a', 'app-b']) {
      mkdirSync(join(workspaceRoot, 'apps', appId, 'trails.lock'));
    }

    const result = await resolveRunTargetProject(
      { app: 'app-a', rootDir: workspaceRoot },
      'a.only',
      { cwd: workspaceRoot }
    );

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value).toMatchObject({
        context: {
          app: { id: 'app-a' },
          selectedExtent: 'configured-app',
        },
        modulePath: 'src/app.ts',
        rootDir: join(workspaceRoot, 'apps', 'app-a'),
      });
    }
  });

  test('preserves the configured app root for target resolution from nested CWD', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);
    const initialized = Bun.spawnSync({
      cmd: ['git', 'init', '--quiet', workspaceRoot],
      stderr: 'pipe',
      stdout: 'pipe',
    });
    if (!initialized.success) {
      throw new Error(Buffer.from(initialized.stderr).toString('utf8'));
    }

    const result = await resolveRunTargetProject({}, 'b.only', {
      cwd: join(workspaceRoot, 'apps', 'app-b', 'src'),
    });

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value).toMatchObject({
        context: {
          app: { id: 'app-b' },
          selectedExtent: 'configured-app',
        },
        modulePath: 'src/app.ts',
        rootDir: join(workspaceRoot, 'apps', 'app-b'),
      });
    }
  });

  test('isolates a nested-CWD app miss from an unavailable sibling app', async () => {
    writeWorkspace(workspaceRoot, [
      { name: 'app-a', trailIds: ['a.only'] },
      { name: 'app-b', trailIds: ['b.only'] },
    ]);
    writeFixture(
      join(workspaceRoot, 'apps/app-b/src/app.ts'),
      `throw new Error('BETA_BOOT_SENTINEL');\n`
    );
    const initialized = Bun.spawnSync({
      cmd: ['git', 'init', '--quiet', workspaceRoot],
      stderr: 'pipe',
      stdout: 'pipe',
    });
    if (!initialized.success) {
      throw new Error(Buffer.from(initialized.stderr).toString('utf8'));
    }

    const result = await resolveRunTargetProject({}, 'never.here', {
      cwd: join(workspaceRoot, 'apps', 'app-a', 'src'),
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).not.toContain('BETA_BOOT_SENTINEL');
    if (error instanceof NotFoundError) {
      expect(error.context).toMatchObject({
        requestedApp: 'app-a',
        unavailableAppIds: ['app-b'],
      });
    }
  });

  test('executes a selected trail with the app root as inner CWD', async () => {
    writeExecutableWorkspace(workspaceRoot);
    writeFixture(
      join(workspaceRoot, 'trails.config.json'),
      `${JSON.stringify({ workspace: { apps: { 'app-a': { root: 'apps/app-a' } } } })}\n`
    );

    const result = await executeTrail(
      runTrail,
      { app: 'app-a', id: 'context.cwd', rootDir: workspaceRoot },
      { ctx: { permit: trailsRunPermit } }
    );

    if (result.isErr()) {
      throw result.error;
    }
    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect((result.value as { value: unknown }).value).toBe(
        join(workspaceRoot, 'apps', 'app-a')
      );
    }
  });

  test.each([
    { expected: 'pong', id: 'entity.ping' },
    { expected: 'default 1', id: 'entity.greet' },
  ])('runs $id without a payload', async ({ expected, id }) => {
    writeExecutableWorkspace(workspaceRoot);
    writeFixture(
      join(workspaceRoot, 'trails.config.json'),
      `${JSON.stringify({ workspace: { apps: { 'app-a': { root: 'apps/app-a' } } } })}\n`
    );

    const result = await executeRunTrail({
      app: 'app-a',
      id,
      rootDir: workspaceRoot,
    });

    expect(result.unwrap()).toMatchObject({ value: expected });
  });

  test('names the missing fields when a trail needs a payload', async () => {
    writeExecutableWorkspace(workspaceRoot);
    writeFixture(
      join(workspaceRoot, 'trails.config.json'),
      `${JSON.stringify({ workspace: { apps: { 'app-a': { root: 'apps/app-a' } } } })}\n`
    );

    const result = await executeRunTrail(
      { app: 'app-a', id: 'entity.add', rootDir: workspaceRoot },
      ['trails:run', 'entity:write']
    );

    expect(expectErr(result).message).toContain('name');
  });

  test('executes a live run without reading the selected saved lock', async () => {
    writeExecutableWorkspace(workspaceRoot);
    writeFixture(
      join(workspaceRoot, 'trails.config.json'),
      `${JSON.stringify({ workspace: { apps: { 'app-a': { root: 'apps/app-a' } } } })}\n`
    );
    mkdirSync(join(workspaceRoot, 'apps', 'app-a', 'trails.lock'));

    const result = await executeTrail(
      runTrail,
      { app: 'app-a', id: 'context.cwd', rootDir: workspaceRoot },
      { ctx: { permit: trailsRunPermit } }
    );

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect((result.value as { value: unknown }).value).toBe(
        join(workspaceRoot, 'apps', 'app-a')
      );
    }
  });

  test('reports the selected configured owner for an unqualified workspace run', async () => {
    writeExecutableWorkspace(workspaceRoot);
    writeFixture(
      join(workspaceRoot, 'trails.config.json'),
      `${JSON.stringify({ workspace: { apps: { 'app-a': { root: 'apps/app-a' } } } })}\n`
    );

    const result = await executeTrail(
      runTrail,
      { id: 'context.cwd', rootDir: workspaceRoot },
      { ctx: { permit: trailsRunPermit } }
    );

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value).toMatchObject({
        project: {
          app: {
            appId: 'app-a',
            appRoot: 'apps/app-a',
            modulePath: 'src/app.ts',
            moduleSource: 'convention',
          },
          selectedExtent: 'configured-app',
        },
      });
    }
  });

  test('discovers a sole nested standalone app for run targets', async () => {
    writeExecutableWorkspace(workspaceRoot);
    const initialized = Bun.spawnSync({
      cmd: ['git', 'init', '--quiet', workspaceRoot],
      stderr: 'pipe',
      stdout: 'pipe',
    });
    if (!initialized.success) {
      throw new Error(Buffer.from(initialized.stderr).toString('utf8'));
    }

    const target = await resolveRunTargetProject({}, 'context.cwd', {
      cwd: workspaceRoot,
    });
    const result = await executeTrail(
      runTrail,
      { id: 'context.cwd', rootDir: workspaceRoot },
      { ctx: { permit: trailsRunPermit } }
    );

    expect(target.isOk()).toBe(true);
    if (target.isOk()) {
      expect(target.value).toMatchObject({
        context: { selectedExtent: 'standalone-app' },
        modulePath: 'apps/app-a/src/app.ts',
        rootDir: workspaceRoot,
      });
    }
    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect((result.value as { value: unknown }).value).toBe(workspaceRoot);
      expect(result.value).toMatchObject({
        project: {
          app: {
            modulePath: 'apps/app-a/src/app.ts',
            moduleSource: 'convention',
          },
          selectedExtent: 'standalone-app',
        },
      });
    }
  });

  test('forwards the wrapper permit when executing the target trail', async () => {
    writeExecutableWorkspace(workspaceRoot);

    const result = await executeRunTrail(
      {
        id: 'entity.add',
        input: { name: 'Alpha' },
        module: 'apps/app-a/src/app.ts',
        rootDir: workspaceRoot,
      },
      ['trails:run', 'entity:write']
    );

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value).toMatchObject({
        executedAppId: 'app-a',
        kind: 'inner-trail-result',
        project: { selectedExtent: 'standalone-app' },
        trailId: 'entity.add',
        value: { name: 'Alpha' },
      });
    }
  });

  test('a dry run reaches the target trail, which refuses it when unsupported', async () => {
    writeExecutableWorkspace(workspaceRoot);

    const result = await executeTrail(
      runTrail,
      {
        id: 'entity.add',
        module: 'apps/app-a/src/app.ts',
        name: 'Alpha',
        rootDir: workspaceRoot,
      },
      {
        ctx: {
          dryRun: true,
          permit: {
            actors: [],
            id: trailsRunPermit.id,
            scopes: ['trails:run', 'entity:write'],
          },
        },
      }
    );

    expect(expectErr(result).message).toContain('entity.add');
    expect(expectErr(result)).toMatchObject({
      context: { code: 'dry_run_unsupported' },
    });
  });

  test('maps direct input fields to the target trail payload', async () => {
    writeExecutableWorkspace(workspaceRoot);

    const result = await executeRunTrail(
      {
        id: 'entity.add',
        module: 'apps/app-a/src/app.ts',
        name: 'Alpha',
        rootDir: workspaceRoot,
      },
      ['trails:run', 'entity:write']
    );

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value).toMatchObject({
        executedAppId: 'app-a',
        kind: 'inner-trail-result',
        project: { selectedExtent: 'standalone-app' },
        trailId: 'entity.add',
        value: { name: 'Alpha' },
      });
    }
  });

  test('rejects mixed direct input fields and explicit input wrapper', async () => {
    writeExecutableWorkspace(workspaceRoot);

    const result = await executeRunTrail(
      {
        id: 'entity.add',
        input: { name: 'Alpha' },
        module: 'apps/app-a/src/app.ts',
        name: 'Bravo',
        rootDir: workspaceRoot,
      },
      ['trails:run', 'entity:write']
    );

    const error = expectErr(result);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toContain('"input" wrapper together with "name"');
    expect(error.message).toContain('{"input":{"name": …}}');
  });

  describe('target fields named like a run field', () => {
    const runTarget = (input: Readonly<Record<string, unknown>>) =>
      executeRunTrail({
        module: 'apps/app-a/src/app.ts',
        rootDir: workspaceRoot,
        ...input,
      });

    beforeEach(() => {
      writeExecutableWorkspace(workspaceRoot);
    });

    test('names the field and the wrapper when the target needs it', async () => {
      const error = expectErr(await runTarget({ id: 'peak.show' }));

      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toContain('trails run reads "id" itself');
      expect(error.message).toContain('"peak.show" did not receive');
      expect(error.message).toContain('{"input":{"id": …}}');
    });

    test('names the field when other fields were passed beside it', async () => {
      const error = expectErr(
        await runTarget({ id: 'peak.show', units: 'metric' })
      );

      expect(error.message).toContain('trails run reads "id" itself');
    });

    test('keeps the problems with the other fields', async () => {
      const error = expectErr(await runTarget({ id: 'peak.show', units: 5 }));

      expect(error.message).toContain('trails run reads "id" itself');
      expect(error.message).toEndWith(
        'Also fix: units: Invalid input: expected string, received number'
      );
      expect((error as ValidationError).context?.['issues']).toMatchObject([
        { path: ['units'] },
      ]);
    });

    test('passes the field through the wrapper', async () => {
      const result = await runTarget({
        id: 'peak.show',
        input: { id: 'rainier' },
      });

      expect(result.unwrap()).toMatchObject({ value: { id: 'rainier' } });
    });

    test('explains how to nest a field named input', async () => {
      const bare = expectErr(
        await runTarget({ id: 'note.parse', input: 'text' })
      );
      const nested = await runTarget({
        id: 'note.parse',
        input: { input: 'text' },
      });

      expect(bare.message).toContain('{"input":{"input": …}}');
      expect(nested.unwrap()).toMatchObject({ value: 'text' });
    });

    test('leaves an error from the implementation alone', async () => {
      const first = expectErr(await runTarget({ id: 'peak.check' }));
      const second = expectErr(await runTarget({ id: 'peak.check' }));

      expect([first.message, second.message]).toEqual(['read 1', 'read 2']);
    });

    test('leaves other target errors alone', async () => {
      const error = expectErr(
        await runTarget({ id: 'peak.show', input: { id: 5 } })
      );

      expect(error.message).toBe(
        'id: Invalid input: expected string, received number'
      );
    });
  });
});
