import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'bun:test';
import { topo } from '@ontrails/core';

import { compile } from '../compile.js';
import type { CompileResult } from '../compile.js';
import * as fixtureTrails from './fixtures/method-collision.js';

const fixtureApp = topo('library-fixture', fixtureTrails);

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

const writePlan = async (
  packageRoot: string,
  result: CompileResult
): Promise<void> => {
  for (const file of result.files) {
    const target = join(packageRoot, file.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content);
  }
};

const run = async (
  cmd: readonly string[],
  cwd: string
): Promise<{ readonly stderr: string; readonly stdout: string }> => {
  const proc = Bun.spawn(cmd as string[], {
    cwd,
    env: {
      ...process.env,
      PATH: `${join(repoRoot, 'node_modules', '.bin')}:${process.env.PATH ?? ''}`,
    },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(
      `${cmd.join(' ')} failed with exit ${exitCode}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`
    );
  }
  return { stderr, stdout };
};

/**
 * The compiler and two more processes run here, and take over 20 seconds on a
 * CI runner that is busy with every other suite.
 */
const SMOKE_TIMEOUT_MS = 120_000;

describe('generated library package smoke', () => {
  test(
    'emitted package typechecks, runs, and dry-run packs',
    async () => {
      const tempRoot = await mkdtemp(
        join(tmpdir(), 'trails-life-library-smoke-')
      );
      try {
        const packageRoot = join(tempRoot, 'generated-widget');
        await mkdir(packageRoot, { recursive: true });
        const nodeModules = join(packageRoot, 'node_modules');
        const ontrailsModules = join(packageRoot, 'node_modules', '@ontrails');
        await mkdir(ontrailsModules, { recursive: true });
        await symlink(
          join(repoRoot, 'node_modules', '@types'),
          join(nodeModules, '@types'),
          'dir'
        );
        await symlink(
          join(repoRoot, 'packages/library'),
          join(ontrailsModules, 'library'),
          'dir'
        );
        await symlink(
          join(repoRoot, 'packages/core'),
          join(ontrailsModules, 'core'),
          'dir'
        );
        await symlink(
          join(repoRoot, 'node_modules', 'zod'),
          join(nodeModules, 'zod'),
          'dir'
        );

        const fixtureTrailSource = join(
          repoRoot,
          'packages/library/src/__tests__/fixtures/method-collision.ts'
        );
        await symlink(
          fixtureTrailSource,
          join(packageRoot, 'fixture-trails.ts'),
          'file'
        );
        await symlink(
          join(repoRoot, 'packages/library/src/__tests__/fixtures/trails.ts'),
          join(packageRoot, 'trails.ts'),
          'file'
        );
        await writeFile(
          join(packageRoot, 'fixture-app.ts'),
          [
            "import { topo } from '@ontrails/core';",
            "import * as trails from './fixture-trails.js';",
            '',
            "export const fixtureApp = topo('library-fixture', trails);",
            '',
          ].join('\n')
        );

        const result = compile(fixtureApp, {
          appExportName: 'fixtureApp',
          appImportPath: '../fixture-app',
          packageName: '@fixture/generated-widget',
          trailTypeExports: {
            'parcel.quote': 'quote',
            'widget.get': 'get',
            'widget.ping': 'ping',
          },
          typeImportPath: '../fixture-trails',
          version: '0.0.0-smoke',
        });
        await writePlan(packageRoot, result);

        const manifest = JSON.parse(
          result.files.find((file) => file.path === 'package.json')?.content ??
            '{}'
        ) as { readonly dependencies?: Record<string, string> };
        const tsconfig = JSON.parse(
          result.files.find((file) => file.path === 'tsconfig.json')?.content ??
            '{}'
        ) as {
          readonly compilerOptions?: {
            readonly types?: readonly string[];
            readonly noUncheckedIndexedAccess?: boolean;
          };
        };
        expect(JSON.stringify(manifest)).not.toContain('workspace:');
        expect(JSON.stringify(manifest)).not.toContain('catalog:');
        expect(tsconfig.compilerOptions?.types).toBeUndefined();
        expect(tsconfig.compilerOptions?.noUncheckedIndexedAccess).toBe(true);

        await writeFile(
          join(packageRoot, 'src/consumer.ts'),
          [
            "import assert from 'node:assert/strict';",
            "import { widgetPing, createLibraryFixture, requireMethod, requireMethod_ } from './index.js';",
            "import { call, widgetPing as pingResult, createLibraryFixture as createResult, requireMethod as methodResult } from './result.js';",
            "import type { SurfaceLibraryOptions } from '@ontrails/library';",
            "import { ratesOpened } from '../fixture-trails.js';",
            "import { requireMethod as lookupMethod } from './client.js';",
            '',
            "assert.deepEqual(await widgetPing({ message: 'hi' }), { echo: 'hi' });",
            "assert.equal(await requireMethod({}), 'method');",
            "assert.equal(await requireMethod_({}), 'method alias');",
            "assert.equal((await methodResult({})).unwrap(), 'method');",
            "const ping = await pingResult({ message: 'hi' });",
            'assert(ping.isOk());',
            "assert.deepEqual(ping.value, { echo: 'hi' });",
            'const client = await createLibraryFixture();',
            "assert.deepEqual(await client.widgetGet({ id: '1' }), { id: '1', name: 'Example' });",
            'const resultClient = await createResult();',
            "const widget = await resultClient.widgetGet({ id: '1' });",
            'assert(widget.isOk());',
            "assert.deepEqual(widget.value, { id: '1', name: 'Example' });",
            "assert.throws(() => lookupMethod({}, 'missing'), /missing rendered library method: missing/);",
            '// Named methods keep to the version their types describe.',
            'const wider: SurfaceLibraryOptions = { version: 1 };',
            'for (const create of [createLibraryFixture, createResult]) {',
            '  // @ts-expect-error -- a factory takes no version',
            '  await assert.rejects(create({ version: 1 }), /current version/);',
            '  // @ts-expect-error -- not the current one either',
            '  await assert.rejects(create({ version: 2 }), /current version/);',
            '  // @ts-expect-error -- nor options that may carry one',
            '  await assert.rejects(create(wider), /current version/);',
            '}',
            'assert.equal(ratesOpened.count, 0);',
            'const current = await createLibraryFixture({ version: undefined });',
            'assert.deepEqual(await current.parcelQuote({ grams: 1000 }), { cents: 1000 });',
            "for (const older of [await call('parcel.quote', { kilograms: 1 }, { version: 1 }), await call('parcel.quote@1', { kilograms: 1 })]) {",
            '  assert(older.isOk());',
            '  assert.deepEqual(older.value, { dollars: 10 });',
            '}',
            '',
          ].join('\n')
        );
        await run(['tsc', '-p', 'tsconfig.json', '--noEmit'], packageRoot);
        await run(['bun', 'src/consumer.ts'], packageRoot);

        // A package compiled with a selection keeps it at runtime.
        const selectedRoot = join(packageRoot, 'selected');
        await writePlan(
          selectedRoot,
          compile(fixtureApp, {
            appExportName: 'fixtureApp',
            appImportPath: '../../fixture-app',
            exclude: ['widget.check'],
            include: ['widget.check', 'widget.diagnose', 'widget.ping'],
            packageName: '@fixture/selected-widget',
          })
        );
        await writeFile(
          join(selectedRoot, 'src/consumer.ts'),
          [
            "import assert from 'node:assert/strict';",
            "import { widgetDiagnose, widgetPing } from './index.js';",
            "import { call } from './result.js';",
            "import './schemas.js';",
            '',
            "assert.deepEqual(await widgetPing({ message: 'hi' }), { echo: 'hi' });",
            'await widgetDiagnose({});',
            "assert((await call('widget.diagnose', {})).isOk());",
            "for (const id of ['widget.check', 'require.method']) {",
            '  const refused = await call(id, {});',
            '  assert(refused.isErr());',
            '  assert.match(refused.error.message, /not available on the library surface/);',
            '}',
            "assert((await call('widget.ping', { message: 'hi' }, { exclude: ['widget.ping'] })).isErr());",
            '// An empty include is no choice of its own, so the compiled one still holds.',
            "assert((await call('require.method', {}, { include: [] })).isErr());",
            '',
          ].join('\n')
        );
        // The package ships its sources, so they must pass a stricter consumer too.
        await run(
          [
            'tsc',
            '-p',
            'tsconfig.json',
            '--noEmit',
            '--exactOptionalPropertyTypes',
          ],
          selectedRoot
        );
        await run(['bun', 'src/consumer.ts'], selectedRoot);
        const pack = await run(['bun', 'pm', 'pack', '--dry-run'], packageRoot);
        expect(pack.stdout).toContain(
          'fixture-generated-widget-0.0.0-smoke.tgz'
        );
      } finally {
        await rm(tempRoot, { force: true, recursive: true });
      }
    },
    SMOKE_TIMEOUT_MS
  );
});
