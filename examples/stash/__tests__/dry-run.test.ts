/**
 * A dry run from the CLI resolves its token before the preview starts. That
 * lookup must not create the database either.
 */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const STASH_DIR = resolve(import.meta.dir, '..');

let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'stash-dry-run-'));
});

afterEach(() => {
  rmSync(scratch, { force: true, recursive: true });
});

const star = async (...flags: readonly string[]) => {
  const child = Bun.spawn(
    [
      process.execPath,
      'run',
      join(STASH_DIR, 'bin', 'stash.ts'),
      'snippet',
      'star',
      '--id',
      'snip_hello',
      ...flags,
    ],
    {
      cwd: STASH_DIR,
      env: { ...process.env, STASH_DB_PATH: join(scratch, 'stash.db') },
      stderr: 'pipe',
      stdout: 'pipe',
    }
  );
  const [exitCode, stderr] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stderr };
};

describe('stash CLI dry run', () => {
  test('a dry run with a token leaves a missing database missing', async () => {
    const preview = await star('--token', 'stash_bob_dev_token', '--dry-run');

    expect(preview.stderr).toContain('Dry run: nothing was changed.');
    expect(preview.exitCode).toBe(0);
    expect(existsSync(join(scratch, 'stash.db'))).toBe(false);
  }, 20_000);

  test('the same command without the flag writes the database', async () => {
    const live = await star('--token', 'stash_bob_dev_token');

    expect(live.exitCode).toBe(0);
    expect(existsSync(join(scratch, 'stash.db'))).toBe(true);
  }, 20_000);

  test('a dry run still rejects an unknown token', async () => {
    const preview = await star('--token', 'nope', '--dry-run');

    expect(preview.exitCode).not.toBe(0);
    expect(existsSync(join(scratch, 'stash.db'))).toBe(false);
  }, 20_000);
});
