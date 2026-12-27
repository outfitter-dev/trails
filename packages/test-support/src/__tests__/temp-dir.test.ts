import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { suiteTempDir, testTempDir } from '../index.js';

const helper = join(import.meta.dir, '../index.ts');

/** Every way a test can end while it still holds a directory. */
const outcomes = `
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { appendFileSync, existsSync } from 'node:fs';
import { suiteTempDir, testTempDir } from ${JSON.stringify(helper)};

const record = (line: string) =>
  appendFileSync(process.env.OUTCOMES!, line + '\\n');

const shared = suiteTempDir('case-suite-');
suiteTempDir('case-unread-');
let each = '';
beforeEach(() => {
  each = testTempDir('case-each-');
});
afterEach(() => {
  record('afterEach sees it: ' + existsSync(each));
});

test('passes', () => {
  testTempDir('case-pass-');
  expect(existsSync(shared.path)).toBe(true);
});
test('fails', () => {
  testTempDir('case-fail-');
  throw new Error('expected failure');
});
test('times out', async () => {
  testTempDir('case-timeout-');
  await new Promise(() => {});
}, 50);
test('cannot seed', () => {
  testTempDir('case-seed-', { files: { a: '', 'a/b': '' } });
});
describe('shared', () => {
  test('stays the same directory', () => {
    record('suite directory stays: ' + existsSync(shared.path));
  });
});
`;

const runOutcomes = (
  args: readonly string[],
  env: Record<string, string> = {}
) => {
  const root = testTempDir('trails-temp-dir-', {
    files: {
      'first.test.ts': outcomes,
      'second.test.ts': outcomes,
      'tmp/.keep': '',
    },
  });
  const result = Bun.spawnSync({
    cmd: [process.execPath, 'test', ...args],
    cwd: root,
    env: {
      ...process.env,
      OUTCOMES: join(root, 'outcomes.log'),
      TMPDIR: join(root, 'tmp'),
      ...env,
    },
    stderr: 'pipe',
    stdout: 'pipe',
  });
  return {
    left: readdirSync(join(root, 'tmp')).filter((name) =>
      name.startsWith('case-')
    ),
    outcomes: readFileSync(join(root, 'outcomes.log'), 'utf8'),
    stderr: result.stderr.toString(),
  };
};

describe('testTempDir', () => {
  test('writes nested files', () => {
    const root = testTempDir('trails-temp-dir-', {
      files: { 'src/app.ts': 'export {};\n' },
    });

    expect(readFileSync(join(root, 'src/app.ts'), 'utf8')).toBe('export {};\n');
  });

  test.each([[[]], [['--isolate']], [['--parallel=2']]])(
    'removes every directory with bun test %p',
    (args) => {
      const run = runOutcomes(args);

      expect(run.stderr).toContain(' 4 pass');
      expect(run.stderr).toContain(' 6 fail');
      expect(run.outcomes).not.toContain('false');
      expect(run.left).toEqual([]);
    }
  );

  test('keeps and names the directories on request', () => {
    const run = runOutcomes(['-t', 'passes'], { TRAILS_KEEP_TEST_DIRS: '1' });

    expect(run.left).toHaveLength(6);
    for (const name of run.left) {
      expect(run.stderr).toContain(name);
    }
  });
});

describe('suiteTempDir', () => {
  const shared = suiteTempDir('trails-suite-dir-', {
    files: { 'package.json': '{}\n' },
  });
  let first = '';

  test('makes the directory when it is first read', () => {
    first = shared.path;
    expect(existsSync(join(first, 'package.json'))).toBe(true);
  });

  test('gives later tests the same directory', () => {
    expect(shared.path).toBe(first);
    expect(existsSync(first)).toBe(true);
  });
});
