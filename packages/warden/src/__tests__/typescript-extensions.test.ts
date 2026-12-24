import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runWarden } from '../cli.js';

const THROWS = `trail('note.show', {
  implementation: async () => {
    throw new Error('no');
  },
});
`;

let root = '';

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'warden-extensions-')));
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

const rulesReported = async (fileName: string, source: string) => {
  writeFileSync(join(root, fileName), source);
  const report = await runWarden({ lock: 'skip', rootDir: root });
  return report.diagnostics
    .filter((diagnostic) => diagnostic.filePath === join(root, fileName))
    .map((diagnostic) => diagnostic.rule);
};

describe('TypeScript file extensions', () => {
  test.each(['note.ts', 'note.tsx', 'note.mts', 'note.cts'])(
    '%s is checked',
    async (fileName) => {
      expect(await rulesReported(fileName, THROWS)).toContain(
        'no-throw-in-implementation'
      );
    }
  );

  test.each(['note.d.ts', 'note.d.mts', 'note.d.cts', 'note.test.tsx'])(
    '%s is not checked as source',
    async (fileName) => {
      expect(await rulesReported(fileName, THROWS)).toEqual([]);
    }
  );

  test.each(['tsx', 'mts', 'cts'])(
    'a .%s test file is scanned for development permits',
    async (extension) => {
      const flag = ['--dev', 'permit'].join('-');
      expect(
        await rulesReported(`note.test.${extension}`, `run('${flag}');\n`)
      ).toContain('no-dev-permit-in-source');
    }
  );

  test.each([
    ['mts', 'mjs'],
    ['cts', 'cjs'],
  ])('a Result helper imported from .%s is recognized', async (ts, js) => {
    writeFileSync(
      join(root, `load.${ts}`),
      'export const load = (): Result<string, Error> => Result.ok("a");\n'
    );
    const source = `import { load } from './load.${js}';
trail('note.show', { implementation: async () => load() });
`;
    expect(await rulesReported(`note.${ts}`, source)).not.toContain(
      'implementation-returns-result'
    );
  });
});
