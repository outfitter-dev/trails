import { describe, expect, spyOn, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import type { Result } from '@ontrails/core';
import { NotFoundError, ValidationError } from '@ontrails/core';

import { draftPromoteTrail } from '../trails/draft-promote.js';
import { runTrail } from './run-trail.fixture.js';
import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';

const repoTempDir = (): string =>
  join(
    workspaceFixtureRoot,
    `draft-promote-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

/**
 * Make reads of `Bun.file(target)` reject with EACCES while other reads pass.
 *
 * `chmod 000` cannot force this failure when the suite runs as root, as it
 * does in many containers, so the fault is injected at the read boundary.
 */
const failReadsOf = (target: string) => {
  const targetPath = resolve(target);
  const { file: open } = Bun;
  return spyOn(Bun, 'file').mockImplementation(((
    path: Parameters<typeof Bun.file>[0],
    options?: Parameters<typeof Bun.file>[1]
  ) => {
    const file = open(path, options);
    if (typeof path !== 'string' || resolve(path) !== targetPath) {
      return file;
    }
    return new Proxy(file, {
      get: (source, key) =>
        key === 'text' || key === 'bytes'
          ? () =>
              Promise.reject(
                Object.assign(
                  new Error(`EACCES: permission denied, open '${path}'`),
                  { code: 'EACCES', path, syscall: 'open' }
                )
              )
          : Reflect.get(source, key),
    });
  }) as typeof Bun.file);
};

const expectOk = <T>(result: Result<T, Error>): T => {
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const expectErr = <E extends Error>(result: Result<unknown, E>): E => {
  if (result.isOk()) {
    throw new Error('expected result to be an error');
  }
  return result.error;
};

const writeDraftPromoteFixture = (dir: string): void => {
  mkdirSync(join(dir, 'src'), { recursive: true });

  writeFileSync(
    join(dir, 'src', 'app.ts'),
    `import { topo } from '@ontrails/core';
import { draftPrepare } from './_draft.prepare.js';
import { exportTrail } from './export.js';

export const app = topo('draft-test', { draftPrepare, exportTrail });
`
  );

  writeFileSync(
    join(dir, 'src', '_draft.prepare.ts'),
    `import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export const draftPrepare = trail('_draft.entity.prepare', {
  implementation: async () => Result.ok({ ready: true }),
  input: z.object({}),
  output: z.object({ ready: z.boolean() }),
});
`
  );

  writeFileSync(
    join(dir, 'src', 'export.ts'),
    `import { Result, trail } from '@ontrails/core';
import { draftPrepare } from './_draft.prepare.js';
import { z } from 'zod';

export const dependencies = [draftPrepare];

export const exportTrail = trail('entity.export', {
  implementation: async () => Result.ok({ exported: true }),
  composes: ['_draft.entity.prepare'],
  input: z.object({}),
  output: z.object({ exported: z.boolean() }),
});
`
  );
};

const expectDraftPromoteResults = (dir: string): void => {
  expect(existsSync(join(dir, 'src', '_draft.prepare.ts'))).toBe(false);
  expect(existsSync(join(dir, 'src', 'prepare.ts'))).toBe(true);
  expect(readFileSync(join(dir, 'src', 'prepare.ts'), 'utf8')).toContain(
    "trail('entity.prepare'"
  );
  expect(readFileSync(join(dir, 'src', 'export.ts'), 'utf8')).toContain(
    "composes: ['entity.prepare']"
  );
  expect(readFileSync(join(dir, 'src', 'export.ts'), 'utf8')).toContain(
    "from './prepare.js'"
  );
  expect(readFileSync(join(dir, 'src', 'app.ts'), 'utf8')).toContain(
    "from './prepare.js'"
  );
};

describe('draft.promote', () => {
  test('promotes draft ids, renames files, and updates imports', async () => {
    const dir = repoTempDir();

    try {
      writeDraftPromoteFixture(dir);

      const result = expectOk(
        await runTrail(
          draftPromoteTrail,
          {
            fromId: '_draft.entity.prepare',
            renameFiles: true,
            rootDir: dir,
            toId: 'entity.prepare',
          },
          { cwd: dir }
        )
      );

      expect(result.promotedEstablished).toBe(true);
      expect(result.remainingDraftIds).toEqual([]);
      expect(result.updatedFiles).toEqual(
        expect.arrayContaining(['src/app.ts', 'src/export.ts'])
      );
      expect(result.renamedFiles).toEqual([
        {
          from: 'src/_draft.prepare.ts',
          to: 'src/prepare.ts',
        },
      ]);
      expectDraftPromoteResults(dir);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('plans promotion rewrites without touching disk and applies the same operations', async () => {
    const dir = repoTempDir();

    try {
      writeDraftPromoteFixture(dir);
      const originalDraft = readFileSync(
        join(dir, 'src', '_draft.prepare.ts'),
        'utf8'
      );
      const originalApp = readFileSync(join(dir, 'src', 'app.ts'), 'utf8');

      const dryRun = expectOk(
        await runTrail(
          draftPromoteTrail,
          {
            fromId: '_draft.entity.prepare',
            renameFiles: true,
            rootDir: dir,
            toId: 'entity.prepare',
          },
          { cwd: dir, dryRun: true }
        )
      );

      expect(dryRun.dryRun).toBe(true);
      expect(dryRun.promotedEstablished).toBe(false);
      expect(dryRun.plannedOperations).toEqual(
        expect.arrayContaining([
          { kind: 'write', path: 'src/_draft.prepare.ts' },
          {
            from: 'src/_draft.prepare.ts',
            kind: 'rename',
            to: 'src/prepare.ts',
          },
          { kind: 'write', path: 'src/app.ts' },
        ])
      );
      expect(
        dryRun.plannedOperations.filter(
          (operation) =>
            operation.kind === 'write' && operation.path === 'src/export.ts'
        )
      ).toHaveLength(1);
      expect(existsSync(join(dir, 'src', '_draft.prepare.ts'))).toBe(true);
      expect(existsSync(join(dir, 'src', 'prepare.ts'))).toBe(false);
      expect(readFileSync(join(dir, 'src', '_draft.prepare.ts'), 'utf8')).toBe(
        originalDraft
      );
      expect(readFileSync(join(dir, 'src', 'app.ts'), 'utf8')).toBe(
        originalApp
      );

      const applied = expectOk(
        await runTrail(
          draftPromoteTrail,
          {
            fromId: '_draft.entity.prepare',
            renameFiles: true,
            rootDir: dir,
            toId: 'entity.prepare',
          },
          { cwd: dir }
        )
      );

      expect(applied.dryRun).toBe(false);
      expect(applied.plannedOperations).toEqual(dryRun.plannedOperations);
      expect(applied.promotedEstablished).toBe(true);
      expectDraftPromoteResults(dir);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('promotes from a relative root without duplicating path containment', async () => {
    const dir = repoTempDir();

    try {
      writeDraftPromoteFixture(dir);

      const result = expectOk(
        await runTrail(
          draftPromoteTrail,
          {
            fromId: '_draft.entity.prepare',
            renameFiles: true,
            rootDir: relative(process.cwd(), dir),
            toId: 'entity.prepare',
          },
          { cwd: process.cwd() }
        )
      );

      expect(result.promotedEstablished).toBe(true);
      expect(result.renamedFiles).toEqual([
        {
          from: 'src/_draft.prepare.ts',
          to: 'src/prepare.ts',
        },
      ]);
      expectDraftPromoteResults(dir);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('promotes a relative root from the context cwd', async () => {
    const workspaceDir = repoTempDir();
    const dir = join(workspaceDir, 'nested-project');

    try {
      writeDraftPromoteFixture(dir);

      const result = expectOk(
        await runTrail(
          draftPromoteTrail,
          {
            fromId: '_draft.entity.prepare',
            renameFiles: true,
            rootDir: 'nested-project',
            toId: 'entity.prepare',
          },
          { cwd: workspaceDir }
        )
      );

      expect(result.promotedEstablished).toBe(true);
      expect(result.renamedFiles).toEqual([
        {
          from: 'src/_draft.prepare.ts',
          to: 'src/prepare.ts',
        },
      ]);
      expectDraftPromoteResults(dir);
    } finally {
      rmSync(workspaceDir, { force: true, recursive: true });
    }
  });

  test('promotes an absolute root without context cwd', async () => {
    const dir = repoTempDir();

    try {
      writeDraftPromoteFixture(dir);

      const result = expectOk(
        await runTrail(
          draftPromoteTrail,
          {
            fromId: '_draft.entity.prepare',
            renameFiles: true,
            rootDir: dir,
            toId: 'entity.prepare',
          },
          {}
        )
      );

      expect(result.promotedEstablished).toBe(true);
      expect(result.renamedFiles).toEqual([
        {
          from: 'src/_draft.prepare.ts',
          to: 'src/prepare.ts',
        },
      ]);
      expectDraftPromoteResults(dir);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('returns ValidationError when rootDir does not exist', async () => {
    const error = expectErr(
      await runTrail(
        draftPromoteTrail,
        {
          fromId: '_draft.entity.prepare',
          renameFiles: true,
          rootDir: join(repoTempDir(), 'missing'),
          toId: 'entity.prepare',
        },
        { cwd: process.cwd() }
      )
    );

    expect(error).toBeInstanceOf(ValidationError);
    expect(error.message).toContain('rootDir does not exist');
  });

  test('names the drafts that exist when fromId matches none', async () => {
    const dir = repoTempDir();
    try {
      writeDraftPromoteFixture(dir);
      const error = expectErr(
        await runTrail(
          draftPromoteTrail,
          {
            fromId: '_draft.entity.prepar',
            renameFiles: true,
            rootDir: dir,
            toId: 'entity.prepare',
          },
          { cwd: dir }
        )
      );

      expect(error).toBeInstanceOf(NotFoundError);
      expect(error.message).toContain('"_draft.entity.prepar"');
      expect(error.message).toContain('IDs: _draft.entity.prepare');
      expect(existsSync(join(dir, 'src', '_draft.prepare.ts'))).toBe(true);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  const promote = (dir: string, toId = 'x.a') =>
    runTrail(
      draftPromoteTrail,
      { fromId: '_draft.x.a', renameFiles: true, rootDir: dir, toId },
      { cwd: dir }
    );

  const writeFiles = (
    dir: string,
    files: Readonly<Record<string, string | Uint8Array>>
  ): void => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    }
  };

  test('updates every relative import form of a renamed file', async () => {
    const dir = repoTempDir();
    try {
      writeFiles(dir, {
        'src/_draft.a.ts': "export const a = '_draft.x.a';\n",
        'src/_draft.view.tsx': 'export const view = <a id="_draft.x.a" />;\n',
        'src/m.ts': `import './_draft.a.js';
import './_draft.a.ts';
import './_draft.a';
import './_draft.view.js';
import './_draft.view.jsx';
import './_draft.view.tsx';
import './_draft.view';
export const lazy = () => import(\`./_draft.view.tsx\`);
`,
        'src/v.tsx': "import './_draft.a.js';\nexport const v = <b />;\n",
      });

      const result = expectOk(await promote(dir));

      expect(result.renamedFiles).toEqual([
        { from: 'src/_draft.a.ts', to: 'src/a.ts' },
        { from: 'src/_draft.view.tsx', to: 'src/view.tsx' },
      ]);
      expect(readFileSync(join(dir, 'src/m.ts'), 'utf8')).toBe(
        `import './a.js';
import './a.ts';
import './a';
import './view.js';
import './view.jsx';
import './view.tsx';
import './view';
export const lazy = () => import(\`./view.tsx\`);
`
      );
      expect(readFileSync(join(dir, 'src/v.tsx'), 'utf8')).toContain(
        "import './a.js';"
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('leaves imports of a .ts file that shares its name with a renamed .tsx', async () => {
    const dir = repoTempDir();
    try {
      writeFiles(dir, {
        'src/_draft.v.ts': "export const other = '_draft.y.b';\n",
        'src/_draft.v.tsx': "export const a = '_draft.x.a';\n",
        'src/m.ts':
          "import './_draft.v.js';\nimport './_draft.v';\nimport './_draft.v.tsx';\n",
      });

      expectOk(await promote(dir));

      expect(readFileSync(join(dir, 'src/m.ts'), 'utf8')).toBe(
        "import './_draft.v.js';\nimport './_draft.v';\nimport './v.tsx';\n"
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each([
    ['_draft.v.tsx', 'v.ts'],
    ['_draft.v.ts', 'v.tsx'],
  ])(
    'refuses to promote %s beside an existing %s',
    async (draftFile, existingFile) => {
      const dir = repoTempDir();
      const files = {
        [`src/${draftFile}`]: "export const a = '_draft.x.a';\n",
        [`src/${existingFile}`]: 'export const other = 1;\n',
        'src/m.ts': "import './_draft.v.js';\nimport './_draft.v';\n",
      };
      try {
        writeFiles(dir, files);

        const result = await promote(dir);

        expect(result.isErr()).toBe(true);
        const message = result.isErr() ? result.error.message : '';
        expect(message).toContain(`src/${draftFile}`);
        expect(message).toContain(`src/${existingFile}`);
        for (const [path, content] of Object.entries(files)) {
          expect(readFileSync(join(dir, path), 'utf8')).toBe(content);
        }
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test('promotes a .ts and a .tsx draft that already share a name', async () => {
    const dir = repoTempDir();
    try {
      writeFiles(dir, {
        'src/_draft.v.ts': "export const b = '_draft.x.a';\n",
        'src/_draft.v.tsx': "export const a = '_draft.x.a';\n",
        'src/m.ts':
          "import './_draft.v.js';\nimport './_draft.v';\nimport './_draft.v.tsx';\n",
      });

      expectOk(await promote(dir));

      expect(readFileSync(join(dir, 'src/m.ts'), 'utf8')).toBe(
        "import './v.js';\nimport './v';\nimport './v.tsx';\n"
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each(['src/v.draft.ts', 'src/V.draft.ts'])(
    'refuses to promote src/_draft.v.tsx together with %s',
    async (other) => {
      const dir = repoTempDir();
      try {
        writeFiles(dir, {
          [other]: "export const b = '_draft.x.a';\n",
          'src/_draft.v.tsx': "export const a = '_draft.x.a';\n",
        });

        const result = await promote(dir);

        expect(result.isErr() ? result.error.message : '').toContain(
          'could mean either file'
        );
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test('leaves nested installed and generated directories alone', async () => {
    const dir = repoTempDir();
    const source = "export const a = '_draft.x.a';\n";
    try {
      writeFiles(dir, {
        'packages/x/dist/i.ts': source,
        'packages/x/node_modules/dep/i.ts': source,
        'packages/x/src/dist.ts': source,
      });

      const result = expectOk(await promote(dir));

      expect(result.updatedFiles).toEqual(['packages/x/src/dist.ts']);
      expect(readFileSync(join(dir, 'packages/x/dist/i.ts'), 'utf8')).toBe(
        source
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('accepts only established ids', async () => {
    const dir = repoTempDir();
    const source = "export const a = '_draft.x.a';\n";
    try {
      writeFiles(dir, { 'src/m.ts': source });

      for (const toId of ["a'b", 'a b', '.a', 'a.', 'a//b', 'a:', 'a\\', '']) {
        const error = expectErr(await promote(dir, toId));
        expect(error).toBeInstanceOf(ValidationError);
        expect(error.message).toContain('toId');
      }
      expect(readFileSync(join(dir, 'src/m.ts'), 'utf8')).toBe(source);

      for (const toId of [
        'entity.notify-updatedNow',
        'entity/show',
        'store:x.a',
      ]) {
        writeFiles(dir, { 'src/m.ts': source });
        expectOk(await promote(dir, toId));
        expect(readFileSync(join(dir, 'src/m.ts'), 'utf8')).toContain(
          `'${toId}'`
        );
      }
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('refuses to rewrite a file that is not valid UTF-8', async () => {
    const dir = repoTempDir();
    const latin1 = Buffer.from(
      "// caf\u00E9\nexport const a = '_draft.x.a';\n",
      'latin1'
    );
    try {
      writeFiles(dir, {
        'src/legacy.ts': latin1,
        'src/m.ts': "export const m = '_draft.x.a';\n",
      });

      const error = expectErr(await promote(dir));

      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toContain('legacy.ts');
      expect(readFileSync(join(dir, 'src/legacy.ts'))).toEqual(latin1);
      expect(readFileSync(join(dir, 'src/m.ts'), 'utf8')).toContain('_draft.');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each([
    ['the draft id', "const \u00E9t = '_draft.x.a';\n"],
    ['a renamed file', "import \u00E9t from './_draft.m.js';\n"],
  ])(
    'refuses when a file it cannot parse names %s',
    async (_name, legacySource) => {
      const dir = repoTempDir();
      const source = "export const m = '_draft.x.a';\n";
      try {
        writeFiles(dir, {
          'src/_draft.m.ts': source,
          'src/legacy.ts': Buffer.from(legacySource, 'latin1'),
        });

        const error = expectErr(await promote(dir));

        expect(error).toBeInstanceOf(ValidationError);
        expect(error.message).toContain('legacy.ts');
        expect(readFileSync(join(dir, 'src/_draft.m.ts'), 'utf8')).toBe(source);
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test('ignores an unrelated file that is not valid UTF-8 and keeps a byte order mark', async () => {
    const dir = repoTempDir();
    try {
      writeFiles(dir, {
        'src/legacy.ts': Buffer.from('// caf\u00E9\n', 'latin1'),
        'src/m.ts': "\uFEFFexport const m = '_draft.x.a';\n",
      });

      expectOk(await promote(dir));

      expect(readFileSync(join(dir, 'src/m.ts'), 'utf8')).toBe(
        "\uFEFFexport const m = 'x.a';\n"
      );
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('returns ValidationError when a source file cannot be read', async () => {
    const dir = repoTempDir();
    let readFailure: ReturnType<typeof failReadsOf> | undefined;

    try {
      writeDraftPromoteFixture(dir);
      readFailure = failReadsOf(join(dir, 'src', 'export.ts'));

      const error = expectErr(
        await runTrail(
          draftPromoteTrail,
          {
            fromId: '_draft.entity.prepare',
            renameFiles: true,
            rootDir: dir,
            toId: 'entity.prepare',
          },
          { cwd: dir }
        )
      );

      expect(readFailure).toHaveBeenCalled();
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.message).toContain('Cannot read source file');
      expect(error.message).toContain('export.ts');
    } finally {
      readFailure?.mockRestore();
      rmSync(dir, { force: true, recursive: true });
    }
  });
});
