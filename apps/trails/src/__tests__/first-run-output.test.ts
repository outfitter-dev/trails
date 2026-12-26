/** What the commands a new user runs first print, through the real CLI. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CLI_BIN = resolve(import.meta.dir, '../../bin/trails.ts');
const REPO_ROOT = resolve(import.meta.dir, '../../../..');
const TIMEOUT_MS = 60_000;
const PERMIT = JSON.stringify({
  actors: [],
  id: 'first-run-output',
  scopes: ['project:write'],
});

let root: string;

const trails = async (
  cwd: string,
  argv: readonly string[]
): Promise<{ code: number; err: string; out: string }> => {
  const child = Bun.spawn([process.execPath, CLI_BIN, ...argv], {
    cwd,
    env: {
      ...process.env,
      TRAILS_CACHE_HOME: join(root, '.cache'),
      TRAILS_STATE_HOME: join(root, '.state'),
    },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [code, out, err] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { code, err, out };
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'trails-first-run-'));
  const created = await trails(root, ['create', 'demo', '--permit', PERMIT]);
  expect(created.code, created.err).toBe(0);
  expect(created.out).toContain('Created demo in ');
  expect(created.out).toContain('  src/app.ts');
  expect(created.out).toContain('Install dependencies');
}, TIMEOUT_MS);

afterAll(() => rmSync(root, { force: true, recursive: true }));

describe('first-run output', () => {
  test(
    'create previews without claiming to have written anything',
    async () => {
      const { code, out } = await trails(root, [
        'create',
        'other',
        '--dry-run',
        '--permit',
        PERMIT,
      ]);
      expect(code).toBe(0);
      expect(out).toContain('Would create other in ');
      expect(out).not.toContain('Created');
    },
    TIMEOUT_MS
  );

  test(
    'add surface says to install the package it added',
    async () => {
      const cwd = join(root, 'demo');
      const argv = ['add', 'surface', 'mcp', '--permit', PERMIT];
      const preview = await trails(cwd, [...argv, '--dry-run']);
      expect(preview.out).toContain('Would create bin/mcp.ts.');

      const added = await trails(cwd, argv);
      expect(added.code, added.err).toBe(0);
      expect(added.out).toContain('Created bin/mcp.ts.');
      expect(added.out).toContain('Run `bun install`');

      const json = await trails(cwd, [...argv, '--json']);
      expect(JSON.parse(json.out)).toMatchObject({
        created: null,
        dependency: '@ontrails/mcp',
        guidance: [expect.stringContaining('bun bin/mcp.ts')],
      });
    },
    TIMEOUT_MS
  );

  test(
    'add surface names the directory to work in and a missing manifest',
    async () => {
      const argv = ['add', 'surface', 'http', '--permit', PERMIT, '--dir'];
      const added = await trails(root, [...argv, 'demo']);
      expect(added.code, added.err).toBe(0);
      expect(added.out).toContain('Run `bun install` in `demo`');
      expect(added.out).toContain('from the same directory');

      const cwd = join(root, 'bare');
      mkdirSync(join(cwd, 'src'), { recursive: true });
      writeFileSync(
        join(cwd, 'src/app.ts'),
        "import { topo } from '@ontrails/core';\nexport const app = topo('bare', {});\n"
      );
      const bare = await trails(root, [...argv, 'bare']);
      expect(bare.code, bare.err).toBe(0);
      expect(bare.out).toContain('There is no package.json in `bare`');
      expect(bare.out).toContain('@ontrails/hono and @ontrails/http');
    },
    TIMEOUT_MS
  );

  test(
    'wayfind prints a readable overview and keeps JSON for other views',
    async () => {
      const cwd = join(REPO_ROOT, 'examples/switchback');
      const overview = await trails(cwd, ['wayfind', '--overview']);
      expect(overview.code, overview.err).toBe(0);
      expect(overview.out).toMatch(/^Trails {6}\d+$/mu);
      expect(overview.out).toContain('Source: trails.lock (locked)');

      const json = await trails(cwd, ['wayfind', '--overview', '--json']);
      expect(JSON.parse(json.out)).toMatchObject({ view: 'overview' });

      const included = await trails(cwd, [
        'wayfind',
        '--overview',
        '--include',
        'errors',
      ]);
      expect(JSON.parse(included.out)).toHaveProperty('includes');

      const trail = await trails(cwd, ['wayfind', 'flag.get', '--describe']);
      expect(JSON.parse(trail.out)).toMatchObject({ source: 'locked' });
    },
    TIMEOUT_MS
  );

  test(
    'an app module that opens its CLI on import gets an explanation',
    async () => {
      const cwd = join(root, 'inline');
      mkdirSync(join(cwd, 'src'), { recursive: true });
      writeFileSync(join(cwd, 'package.json'), '{"name":"inline"}');
      writeFileSync(
        join(cwd, 'src/app.ts'),
        [
          "import { topo } from '@ontrails/core';",
          "import { surface } from '@ontrails/commander';",
          "export const app = topo('inline', {});",
          'await surface(app);',
          '',
        ].join('\n')
      );
      const warden = await trails(cwd, ['warden']);
      expect(warden.out).toContain('no-top-level-surface');
      const survey = await trails(cwd, ['survey']);
      expect(survey.code).not.toBe(0);
      expect(survey.err).toContain('opens a CLI surface on line 4');
      expect(warden.err + survey.err).not.toContain('unknown command');
    },
    TIMEOUT_MS
  );
});
