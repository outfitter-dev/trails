import { afterEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { runFileRenameRegrade } from '../file-renames.js';
import {
  applyPreparedRegradeRun,
  createTermRewriteClass,
  prepareRegradeRun,
  runRegrade,
} from '../report.js';
import { runVocabularyRegrade } from '../vocabulary.js';

const roots: string[] = [];

const createRoot = (
  files: Readonly<Record<string, string | Uint8Array>>
): string => {
  const root = mkdtempSync(join(tmpdir(), 'trails-regrade-encoding-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
};

const latin1 = (text: string): Buffer => Buffer.from(text, 'latin1');

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { force: true, recursive: true });
  }
});

describe('sources that are not valid UTF-8', () => {
  test('vocabulary apply skips the file and rewrites the others', () => {
    const legacy = latin1('caf\u00E9 widget na\u00EFve\n');
    const root = createRoot({
      'docs/current.md': '\uFEFFcaf\u00E9 widget\r\n',
      'docs/legacy.md': legacy,
    });

    const report = runVocabularyRegrade({
      apply: true,
      plan: { from: 'widget', kind: 'vocabulary', to: 'gadget' },
      root,
    }).unwrap();

    expect(readFileSync(join(root, 'docs/legacy.md'))).toEqual(legacy);
    expect(readFileSync(join(root, 'docs/current.md'), 'utf8')).toBe(
      '\uFEFFcaf\u00E9 gadget\r\n'
    );
    expect(report?.skipsByReason['not-utf8']).toBe(1);
  });

  test('class apply skips the file and keeps prepared runs fresh', () => {
    const legacy = latin1('// caf\u00E9\nexport const oldName = 1;\n');
    const files = {
      'src/current.ts': 'export const oldName = 1;\n',
      'src/legacy.ts': legacy,
    };
    const classes = [createTermRewriteClass({ from: 'oldName', to: '$$new' })];
    const root = createRoot(files);

    const report = runRegrade({ apply: true, classes, root }).unwrap();

    expect(readFileSync(join(root, 'src/legacy.ts'))).toEqual(legacy);
    expect(readFileSync(join(root, 'src/current.ts'), 'utf8')).toBe(
      'export const $$new = 1;\n'
    );
    expect(report?.skipsByReason['not-utf8']).toBe(1);

    const identity = {
      lockStateHash: 'lock',
      planContentHash: 'plan',
      policyHash: 'policy',
      scopeHash: 'scope',
      toolVersion: '1.0.0',
    };
    const prepared = prepareRegradeRun({
      classes,
      identity,
      root: createRoot(files),
    }).unwrap();
    if (prepared === null) {
      throw new Error('Expected a prepared run');
    }
    expect(applyPreparedRegradeRun(prepared, identity).isOk()).toBe(true);
  });

  test('file moves keep the bytes and skip the file as a reference', () => {
    const guide = latin1('caf\u00E9 see src/old.ts\n');
    const moved = latin1('// caf\u00E9\nexport const v = 1;\n');
    const root = createRoot({ 'docs/guide.md': guide, 'src/old.ts': moved });

    const run = runFileRenameRegrade({
      apply: true,
      renames: [{ from: 'src/old.ts', to: 'src/new.ts' }],
      root,
    }).unwrap();

    expect(readFileSync(join(root, 'docs/guide.md'))).toEqual(guide);
    expect(existsSync(join(root, 'src/old.ts'))).toBe(false);
    expect(readFileSync(join(root, 'src/new.ts'))).toEqual(moved);
    expect(run.report.skipsByReason['not-utf8']).toBe(2);
  });
});
