import { expect, test } from 'bun:test';
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addSurface } from '../trails/add-surface.js';
import { runTrail } from './run-trail.fixture.js';

const project = () => {
  const root = mkdtempSync(join(tmpdir(), 'trails-surface-'));
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'mount', type: 'module' })
  );
  mkdirSync(join(root, 'src'));
  writeFileSync(
    join(root, 'src/app.ts'),
    "import { topo } from '@ontrails/core'; export const app = topo('mount', {});\n"
  );
  return root;
};

test('the compiled add surface route and its hyphenated alias accept a positional renderer', async () => {
  const root = project();
  try {
    for (const route of [['add', 'surface'], ['add-surface']]) {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, '../../bin/trails.ts'),
          ...route,
          'tui',
          '--json',
          '--permit',
          JSON.stringify({
            actors: [],
            id: 'local',
            scopes: ['project:write'],
          }),
        ],
        {
          cwd: root,
          env: { ...process.env, TRAILS_STATE_HOME: join(root, '.state') },
          stderr: 'pipe',
          stdout: 'pipe',
        }
      );
      const [code, out, err] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      expect(code, err).toBe(0);
      expect(JSON.parse(out)).toEqual({
        created: route.length === 2 ? 'bin/tui.ts' : null,
        dependency: '@ontrails/vercel-tui',
        guidance: [expect.stringContaining('bun bin/tui.ts')],
      });
    }
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}, 20_000);

test.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
  'a failed dependency update leaves no new entrypoint and preserves an existing one',
  async () => {
    const root = project();
    const manifest = join(root, 'package.json');
    const entry = join(root, 'bin/tui.ts');
    try {
      chmodSync(manifest, 0o400);
      const input = { dir: root, surface: 'tui' as const };
      const failed = await runTrail(addSurface, input, {});
      expect(failed.isErr()).toBe(true);
      expect(existsSync(entry)).toBe(false);
      mkdirSync(join(root, 'bin'), { recursive: true });
      writeFileSync(entry, '// local surface\n');
      const preserved = await runTrail(addSurface, input, {});
      expect(preserved.isErr()).toBe(true);
      expect(readFileSync(entry, 'utf8')).toBe('// local surface\n');
    } finally {
      chmodSync(manifest, 0o600);
      rmSync(root, { force: true, recursive: true });
    }
  }
);
