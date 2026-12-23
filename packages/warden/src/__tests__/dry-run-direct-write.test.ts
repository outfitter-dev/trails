import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { dryRunDirectWrite } from '../rules/dry-run-direct-write.js';
import type { ProjectContext } from '../rules/types.js';

const contextWith = (
  source: 'declared' | 'derived' | 'unsupported'
): ProjectContext => ({
  dryRunSupportByTrailId: new Map([['note.add', { source }]]),
  knownTrailIds: new Set(['note.add']),
});

const check = (
  sourceCode: string,
  filePath = 'src/trails/note.ts',
  source: 'declared' | 'derived' | 'unsupported' = 'derived'
) =>
  dryRunDirectWrite.checkWithContext(sourceCode, filePath, contextWith(source));

/** A trail whose implementation is exactly this body. */
const noteTrail = (body: string, before = ''): string => `${before}
trail('note.add', {
  intent: 'write',
  resources: [notes],
  implementation: async (input, ctx) => {
    ${body}
    return Result.ok({});
  },
});
`;

describe('dry-run-direct-write', () => {
  test.each([
    [
      'a named fs import',
      'writeFileSync(p, t);',
      "import { writeFileSync } from 'node:fs';",
    ],
    [
      'a renamed fs import',
      'save(p, t);',
      "import { writeFile as save } from 'node:fs/promises';",
    ],
    ['an fs namespace', 'fs.rmSync(p);', "import * as fs from 'node:fs';"],
    [
      'the promises object',
      'await fs.promises.rm(p);',
      "import fs from 'node:fs';",
    ],
    [
      'the promises export',
      'await promises.mkdir(p);',
      "import { promises } from 'node:fs';",
    ],
    [
      'a write passed as a callback',
      'files.forEach(unlinkSync);',
      "import { unlinkSync } from 'node:fs';",
    ],
    ['Bun.write', 'await Bun.write(p, t);', ''],
    ['Bun.file deletion', 'await Bun.file(p).delete();', ''],
    ['Bun.spawn', "Bun.spawnSync(['git', 'commit']);", ''],
    ['the Bun shell', 'await Bun.$`git commit`;', ''],
    [
      'the imported Bun shell',
      'await $`git commit`;',
      "import { $ } from 'bun';",
    ],
    [
      'a child process',
      "execFileSync('git', []);",
      "import { execFileSync } from 'node:child_process';",
    ],
    ['a POST', "await fetch(url, { method: 'POST' });", ''],
    [
      'a request with options from elsewhere',
      'await globalThis.fetch(url, options);',
      '',
    ],
    [
      'a Request that posts',
      "await fetch(new Request(url, { method: 'POST' }));",
      '',
    ],
    [
      'a GET that a later spread can change',
      "await fetch(url, { method: 'GET', ...options });",
      '',
    ],
    [
      'a GET that a later computed key can change',
      "await fetch(url, { method: 'GET', [key]: value });",
      '',
    ],
  ])('reports %s', (_name, body, before) => {
    const diagnostics = check(noteTrail(body, before));

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      line: 6,
      rule: 'dry-run-direct-write',
      severity: 'error',
    });
    expect(diagnostics[0]?.message).toContain('a resource with a dryRun');
    expect(diagnostics[0]?.message).toContain('set dryRun on the trail');
  });

  test.each([
    ['a write through a resource', 'await notes.from(ctx).write(input);', ''],
    [
      'a file read',
      'await Bun.file(p).text(); readFileSync(p);',
      "import { readFileSync } from 'node:fs';",
    ],
    [
      'a GET',
      "await fetch(url); await fetch(url, { method: 'GET', headers }); await fetch(url, { ...options, method: 'GET' });",
      '',
    ],
    [
      'a Request that reads',
      "await fetch(new Request(url)); await fetch(new Request(url, { method: 'POST' }), { method: 'HEAD' });",
      '',
    ],
    [
      'a local function with a write name',
      'writeFileSync(p);',
      'const writeFileSync = (p) => p;',
    ],
    [
      'a shadowed import',
      'const rmSync = (p) => p; rmSync(p);',
      "import { rmSync } from 'node:fs';",
    ],
    [
      'a property with a write name',
      'input.rm; use({ rm: 1 });',
      "import { rm } from 'node:fs/promises';",
    ],
    [
      'a project fetch',
      "await fetch(url, { method: 'POST' });",
      "import { fetch } from './fake.js';",
    ],
    [
      'a type that names a writer',
      'const w: Writer | undefined = undefined;',
      "import { rmSync } from 'node:fs';\nclass Writer { go() { rmSync('x'); } }",
    ],
    [
      'a composed trail that writes',
      'await ctx.compose(other, {});',
      "import { rmSync } from 'node:fs';\nconst other = trail('other', { implementation: () => rmSync('x') });",
    ],
    [
      'a resource that writes',
      'files.from(ctx);',
      "import { rmSync } from 'node:fs';\nconst files = resource('files', { create: () => rmSync('x') });",
    ],
    [
      'an unrelated function in the file',
      'read();',
      "import { rmSync } from 'node:fs';\nconst read = () => 1;\nconst clean = () => rmSync('x');",
    ],
  ])('leaves %s alone', (_name, body, before) => {
    expect(check(noteTrail(body, before))).toEqual([]);
  });

  test.each(['declared', 'unsupported'] as const)(
    'leaves a trail alone when its support is %s',
    (source) => {
      expect(
        check(noteTrail('await Bun.write(p, t);'), undefined, source)
      ).toEqual([]);
    }
  );

  test('follows a helper in the same file, and an implementation passed by name', () => {
    const code = `import { rmSync } from 'node:fs';
const clean = (path: string) => { rmSync(path); };
const addNote = async (input) => { clean(input.path); return Result.ok({}); };
trail('note.add', { intent: 'write', resources: [notes], implementation: addNote });
`;

    expect(check(code)).toMatchObject([{ line: 2 }]);
  });

  test('covers the recovery in a detour', () => {
    const code = `trail('note.add', {
  implementation: async (input, ctx) => notes.from(ctx).add(input),
  detours: [{ on: ConflictError, recover: async () => Bun.write('x', 'y') }],
});
`;

    expect(check(code)).toMatchObject([{ line: 3 }]);
  });

  test('counts the other writes', () => {
    const [diagnostic] = check(
      noteTrail('await Bun.write(a, t); await Bun.write(b, t);')
    );

    expect(diagnostic?.message).toContain('Bun.write on line 6 and 1 more');
  });

  test('says nothing without a topo to derive support from', () => {
    const code = noteTrail('await Bun.write(p, t);');

    expect(dryRunDirectWrite.check(code, 'src/trails/note.ts')).toEqual([]);
    expect(
      dryRunDirectWrite.checkWithContext(code, 'src/trails/note.ts', {
        knownTrailIds: new Set(),
      })
    ).toEqual([]);
  });

  describe('across project files', () => {
    let root = '';
    const write = (path: string, code: string): string => {
      const target = join(root, path);
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, code);
      return target;
    };

    beforeAll(() => {
      root = mkdtempSync(join(tmpdir(), 'warden-direct-write-'));
      write(
        'src/files.ts',
        `import { writeFileSync } from 'node:fs';
export const saveNote = (text: string) => {
  writeFileSync('note.txt', text);
};
export const countNotes = () => 1;
export default saveNote;
export class NoteFile { save() { writeFileSync('note.txt', ''); } }
`
      );
      write(
        'src/barrel.ts',
        "export * from './files.js';\nexport { saveNote as store } from './files.js';\n"
      );
      write(
        'src/fallback.ts',
        "import { rmSync } from 'node:fs';\nexport default () => rmSync('x');\n"
      );
      write('src/loop.ts', "export * from './loop.js';\n");
      write(
        'node_modules/pkg/index.ts',
        "import { rmSync } from 'node:fs';\nexport const clean = () => rmSync('x');\n"
      );
    });

    afterAll(() => {
      rmSync(root, { force: true, recursive: true });
    });

    test.each([
      [
        'a named import',
        'saveNote(input.text);',
        "import { saveNote } from '../files.js';",
      ],
      [
        'a default import',
        'save(input.text);',
        "import save from '../files.js';",
      ],
      [
        'a namespace import',
        'files.saveNote(input.text);',
        "import * as files from '../files.js';",
      ],
      [
        'a re-export',
        'saveNote(input.text);',
        "import { saveNote } from '../barrel.js';",
      ],
      [
        'a renamed re-export',
        'store(input.text);',
        "import { store } from '../barrel.js';",
      ],
      [
        'a class',
        'new NoteFile().save();',
        "import { NoteFile } from '../files.js';",
      ],
    ])('follows %s to the write', (_name, body, before) => {
      const filePath = join(root, 'src/trails/note.ts');
      const diagnostics = check(noteTrail(body, before), filePath);

      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]).toMatchObject({ filePath, line: 2 });
      expect(diagnostics[0]?.message).toContain(
        `writeFileSync at ${join(root, 'src/files.ts')}:`
      );
    });

    test('leaves a helper alone when the trail uses another export', () => {
      expect(
        check(
          noteTrail(
            'countNotes();',
            "import { countNotes } from '../files.js';"
          ),
          join(root, 'src/trails/note.ts')
        )
      ).toEqual([]);
    });

    test('follows an unnamed default export', () => {
      expect(
        check(
          noteTrail('clean();', "import clean from '../fallback.js';"),
          join(root, 'src/trails/note.ts')
        )
      ).toHaveLength(1);
    });

    test('stops at a file that re-exports itself', () => {
      expect(
        check(
          noteTrail('missing();', "import { missing } from '../loop.js';"),
          join(root, 'src/trails/note.ts')
        )
      ).toEqual([]);
    });

    test('does not read third-party packages, a documented gap', () => {
      const filePath = join(root, 'src/trails/note.ts');
      const code = noteTrail('clean();', "import { clean } from 'pkg';");

      expect(
        dryRunDirectWrite.checkWithContext(code, filePath, {
          ...contextWith('derived'),
          importResolutionsByFile: new Map([
            [
              filePath,
              [
                {
                  crossesPackageBoundary: true,
                  importSource: 'pkg',
                  importerPath: filePath,
                  isInternalTarget: false,
                  line: 1,
                  resolvedPath: join(root, 'node_modules/pkg/index.ts'),
                  usesPublicExport: true,
                },
              ],
            ],
          ]),
        })
      ).toEqual([]);
    });

    test('follows a project import the resolver found', () => {
      const filePath = join(root, 'src/trails/note.ts');
      const code = noteTrail(
        'saveNote();',
        "import { saveNote } from '@/files';"
      );

      expect(
        dryRunDirectWrite.checkWithContext(code, filePath, {
          ...contextWith('derived'),
          importResolutionsByFile: new Map([
            [
              filePath,
              [
                {
                  crossesPackageBoundary: false,
                  importSource: '@/files',
                  importerPath: filePath,
                  isInternalTarget: false,
                  line: 1,
                  resolvedPath: join(root, 'src/files.ts'),
                  usesPublicExport: false,
                },
              ],
            ],
          ]),
        })
      ).toHaveLength(1);
    });
  });
});
