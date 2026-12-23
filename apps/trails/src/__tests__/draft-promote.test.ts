import { describe, expect, spyOn, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';

import type { Result } from '@ontrails/core';
import { ValidationError } from '@ontrails/core';

import { draftPromoteTrail } from '../trails/draft-promote.js';
import { runTrail } from './run-trail.fixture.js';

const repoTempDir = (): string =>
  join(
    resolve(import.meta.dir, '../..'),
    '.tmp-tests',
    `draft-promote-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

/**
 * Make `Bun.file(target).text()` reject with EACCES while other reads pass.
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
        key === 'text'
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
