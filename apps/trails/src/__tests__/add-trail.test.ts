import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { Result } from '@ontrails/core';
import { executeTrail, ValidationError, validateInput } from '@ontrails/core';

import { addTrail } from '../trails/add-trail.js';
import { resourceScaffoldPermit } from './resource-scaffold.fixture.js';
import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';

const repoTempDir = (): string =>
  join(
    workspaceFixtureRoot,
    `add-trail-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

const expectOk = <T>(result: Result<T, Error>): T => {
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
};

const expectValidationError = (
  result: Result<unknown, Error>
): ValidationError => {
  if (result.isOk()) {
    throw new Error('Expected validation error');
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  return result.error as ValidationError;
};

const readGeneratedFile = (dir: string, relativePath: string): string => {
  const filePath = join(dir, relativePath);
  expect(existsSync(filePath)).toBe(true);
  return readFileSync(filePath, 'utf8');
};

const assertGeneratedScaffold = (dir: string): void => {
  const trailSource = readGeneratedFile(dir, 'src/trails/entity-prepare.ts');
  const testSource = readGeneratedFile(dir, '__tests__/entity-prepare.test.ts');

  expect(trailSource).toContain('description: "Prepare an entity for export"');
  expect(trailSource).toContain('name: "Prepare a draft entity"');
  expect(trailSource).toContain(
    'expected: { message: "entity.prepare completed" }'
  );
  expect(testSource).toContain('description: "Prepare a draft entity"');
  expect(testSource).toContain(
    'expectValue: { message: "entity.prepare completed" }'
  );
  expect(trailSource).not.toContain('TODO');
  expect(testSource).not.toContain('TODO');
};

describe('add.trail', () => {
  test('requires authored description and example metadata', () => {
    const error = expectValidationError(
      validateInput(addTrail.input, {
        id: 'entity.prepare',
        intent: 'write',
      })
    );

    expect(error.message).toContain('description');
    expect(error.message).toContain('exampleName');
  });

  test('writes starter files without TODO placeholders', async () => {
    const dir = repoTempDir();

    try {
      mkdirSync(dir, { recursive: true });

      const result = expectOk(
        await executeTrail(
          addTrail,
          {
            description: 'Prepare an entity for export',
            exampleName: 'Prepare a draft entity',
            id: 'entity.prepare',
            intent: 'write',
          },
          { ctx: { cwd: dir, permit: resourceScaffoldPermit } }
        )
      );

      expect(result.created).toEqual([
        'src/trails/entity-prepare.ts',
        '__tests__/entity-prepare.test.ts',
      ]);
      assertGeneratedScaffold(dir);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test('writes draft trail ids with draft-marked filenames', async () => {
    const dir = repoTempDir();

    try {
      mkdirSync(dir, { recursive: true });

      const result = expectOk(
        await executeTrail(
          addTrail,
          {
            description: 'Prepare a draft entity',
            exampleName: 'Prepare draft',
            id: '_draft.entity.prepare',
            intent: 'read',
          },
          { ctx: { cwd: dir, permit: resourceScaffoldPermit } }
        )
      );

      expect(result.created).toEqual([
        'src/trails/_draft.entity-prepare.ts',
        '__tests__/_draft.entity-prepare.test.ts',
      ]);

      const trailSource = readGeneratedFile(
        dir,
        'src/trails/_draft.entity-prepare.ts'
      );
      expect(trailSource).toContain('trail("_draft.entity.prepare"');
      expect(trailSource).toContain('intent: "read"');
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  test.each(['delete', 'new', 'import', 'trail', 'z', 'undefined'])(
    'exports a usable name for the id "%s"',
    async (id) => {
      const dir = repoTempDir();

      try {
        mkdirSync(dir, { recursive: true });

        expectOk(
          await executeTrail(
            addTrail,
            { description: 'Do it', exampleName: 'Example', id },
            { ctx: { cwd: dir, permit: resourceScaffoldPermit } }
          )
        );

        const module: Record<string, unknown> = await import(
          join(dir, `src/trails/${id}.ts`)
        );
        expect(module[`${id}Trail`]).toMatchObject({ id });
        expect(readGeneratedFile(dir, `__tests__/${id}.test.ts`)).toContain(
          `import { ${id}Trail } from '../src/trails/${id}.js';`
        );
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test.each(['_draft.test', '_draft.d', '_draft.spec'])(
    'rejects the id "%s", whose source would be a test or declaration file',
    async (id) => {
      const dir = repoTempDir();

      try {
        mkdirSync(dir, { recursive: true });

        const error = expectValidationError(
          await executeTrail(
            addTrail,
            { description: 'Do it', exampleName: 'Example', id },
            { ctx: { cwd: dir, permit: resourceScaffoldPermit } }
          )
        );

        expect(error.message).toContain('declaration or test file');
        expect(existsSync(join(dir, 'src'))).toBe(false);
      } finally {
        rmSync(dir, { force: true, recursive: true });
      }
    }
  );

  test('rejects path-shaped trail ids before writing files', async () => {
    const dir = repoTempDir();

    try {
      mkdirSync(dir, { recursive: true });

      const error = expectValidationError(
        await executeTrail(
          addTrail,
          {
            description: 'Escape the project',
            exampleName: 'Escape',
            id: '../escape',
            intent: 'write',
          },
          { ctx: { cwd: dir, permit: resourceScaffoldPermit } }
        )
      );

      expect(error.message).toContain('Trail ID');
      expect(existsSync(join(dir, 'escape.ts'))).toBe(false);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});
