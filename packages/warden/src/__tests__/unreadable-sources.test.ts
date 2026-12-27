import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runWarden } from '../cli.js';

const VALID = `trail('note.delete', {
  implementation: async () => {
    throw new Error('no');
  },
});
`;

let root = '';

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'warden-parse-')));
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

const parseFindings = async (
  options: Partial<Parameters<typeof runWarden>[0]> = {}
) => {
  const report = await runWarden({ lock: 'skip', rootDir: root, ...options });
  return {
    findings: report.diagnostics.filter((d) => d.rule === 'source-parse'),
    passed: report.passed,
  };
};

describe('files Warden cannot check', () => {
  test('a syntax error is reported once, at its line', async () => {
    writeFileSync(
      join(root, 'note.ts'),
      `const first = 1;\n<<<<<<< HEAD\n${VALID}=======\n>>>>>>> other\n`
    );
    const { findings, passed } = await parseFindings();
    expect(passed).toBe(false);
    expect(findings).toEqual([
      expect.objectContaining({
        filePath: join(root, 'note.ts'),
        line: 2,
        message: expect.stringMatching(
          /^Syntax error: .*[^.]\. Warden cannot/u
        ),
        severity: 'error',
      }),
    ]);
  });

  test('a file that parses is not reported', async () => {
    writeFileSync(join(root, 'note.ts'), VALID);
    const { findings } = await parseFindings();
    expect(findings).toEqual([]);
  });

  test('an excluded file is not reported', async () => {
    writeFileSync(join(root, 'note.ts'), 'const = ;\n');
    const { findings } = await parseFindings({
      scope: { exclude: ['note.ts'] },
    });
    expect(findings).toEqual([]);
  });

  test('a file that cannot be read is reported', async () => {
    const target = join(root, 'note.ts');
    writeFileSync(target, VALID);
    const readFile = Bun.file.bind(Bun);
    const spy = spyOn(Bun, 'file').mockImplementation(((path: string) => {
      const file = readFile(path);
      if (path === target) {
        file.text = () => Promise.reject(new Error('permission denied'));
      }
      return file;
    }) as typeof Bun.file);
    try {
      const { findings, passed } = await parseFindings();
      expect(passed).toBe(false);
      expect(findings).toEqual([
        expect.objectContaining({
          filePath: target,
          message:
            'Warden could not read this file, so no rule checked it: permission denied',
        }),
      ]);
    } finally {
      spy.mockRestore();
    }
  });
});
