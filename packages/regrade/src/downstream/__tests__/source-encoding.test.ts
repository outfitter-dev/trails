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
  test('vocabulary apply sends the file to review and rewrites the others', () => {
    const legacy = latin1('caf\u00E9 widget na\u00EFve\n');
    const root = createRoot({
      'docs/current.md': '\uFEFFcaf\u00E9 widget\r\n',
      'docs/legacy.md': legacy,
      'docs/unrelated.md': latin1('caf\u00E9\n'),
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
    expect(report?.entries.map((entry) => entry.path)).toEqual([
      'docs/legacy.md',
    ]);
    expect(report?.review).toBe(1);
    expect(report?.run?.report.gate.status).toBe('open');
    expect(report?.run?.report.open).toBe(1);
    expect(
      report?.run?.ledger.occurrences.find(
        (occurrence) => occurrence.path === 'docs/legacy.md'
      )
    ).toMatchObject({
      form: 'widget',
      reason: 'not-utf8',
      verdict: 'deferred',
    });
    expect(report?.scannedPaths).toEqual(['docs/current.md', 'docs/legacy.md']);
    expect(report?.skipsByReason['not-utf8']).toBe(1);
  });

  test('vocabulary preserve rules still settle a match in the file', () => {
    const root = createRoot({ 'docs/legacy.md': latin1('caf\u00E9 widget\n') });

    const report = runVocabularyRegrade({
      apply: true,
      plan: {
        from: 'widget',
        kind: 'vocabulary',
        preserve: [{ paths: ['docs/legacy.md'], pattern: 'widget' }],
        to: 'gadget',
      },
      root,
    }).unwrap();

    expect(report?.review).toBe(0);
    expect(report?.run?.report.gate.status).toBe('green');
  });

  test('class apply sends the file to review and keeps prepared runs fresh', () => {
    const legacy = latin1('// caf\u00E9\nexport const oldName = 1;\n');
    const files = {
      'src/current.ts': 'export const oldName = 1;\n',
      'src/legacy.ts': legacy,
      'src/unrelated.ts': latin1('// caf\u00E9\n'),
    };
    const classes = [createTermRewriteClass({ from: 'oldName', to: '$$new' })];
    const root = createRoot(files);

    const report = runRegrade({ apply: true, classes, root }).unwrap();

    expect(readFileSync(join(root, 'src/legacy.ts'))).toEqual(legacy);
    expect(readFileSync(join(root, 'src/current.ts'), 'utf8')).toBe(
      'export const $$new = 1;\n'
    );
    expect(report?.entries).toContainEqual(
      expect.objectContaining({
        outcome: 'needs-review',
        path: 'src/legacy.ts',
        reason: 'not-utf8',
      })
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

  test('file moves keep the bytes and send stale references to review', () => {
    const guide = latin1('caf\u00E9 see src/old.ts\n');
    const moved = latin1("// caf\u00E9\nimport './util.js';\n");
    const root = createRoot({
      'docs/guide.md': guide,
      'docs/unrelated.md': latin1('caf\u00E9\n'),
      'src/old.ts': moved,
      'src/util.ts': 'export {};\n',
    });

    const run = runFileRenameRegrade({
      apply: true,
      renames: [{ from: 'src/old.ts', to: 'src/deep/new.ts' }],
      root,
    }).unwrap();

    expect(readFileSync(join(root, 'docs/guide.md'))).toEqual(guide);
    expect(existsSync(join(root, 'src/old.ts'))).toBe(false);
    expect(readFileSync(join(root, 'src/deep/new.ts'))).toEqual(moved);
    expect(run.report.entries).toEqual([
      expect.objectContaining({
        outcome: 'needs-review',
        path: 'docs/guide.md',
        reason: 'not-utf8',
      }),
      expect.objectContaining({
        outcome: 'needs-review',
        path: 'src/deep/new.ts',
        reason: 'not-utf8',
      }),
    ]);
    expect(run.evidence[0]).toMatchObject({ deferred: 2, rewritten: 0 });
    expect(run.report.skipsByReason['not-utf8']).toBe(1);

    // The import stays in review on later runs, until it names a file again.
    const later = () =>
      runFileRenameRegrade({
        renames: [{ from: 'src/old.ts', to: 'src/deep/new.ts' }],
        root,
      }).unwrap();
    writeFileSync(join(root, 'docs/guide.md'), 'see src/deep/new.ts\n');
    expect(later().report.entries).toEqual([
      expect.objectContaining({
        outcome: 'needs-review',
        path: 'src/deep/new.ts',
        reason: 'not-utf8',
      }),
    ]);
    writeFileSync(
      join(root, 'src/deep/new.ts'),
      latin1("// caf\u00E9\nimport '../util.js';\n")
    );
    expect(later().report.review).toBe(0);
  });
});
