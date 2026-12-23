import { lstatSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

import { generateClient, isGeneratedClient } from '@ontrails/client/generate';
import {
  ConflictError,
  InternalError,
  Result,
  trail,
  ValidationError,
} from '@ontrails/core';
import { z } from 'zod';

import { projectFiles } from '../project-files.js';
import type {
  ProjectFileChanges,
  ProjectFilesCommit,
} from '../project-files.js';
import {
  plannedProjectOperationSchema,
  resolveProjectPath,
} from '../project-writes.js';

const asError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

const normalizedProjectPath = (
  projectDir: string,
  pathWithinProject: string
): Result<string, Error> => {
  const target = resolveProjectPath(projectDir, pathWithinProject);
  return target.isErr()
    ? target
    : Result.ok(
        relative(resolve(projectDir), target.value).replaceAll('\\', '/')
      );
};

const validatePathSegments = (
  projectDir: string,
  pathWithinProject: string,
  kind: 'lock' | 'output'
) => {
  const target = resolveProjectPath(projectDir, pathWithinProject);
  if (target.isErr()) {
    return target;
  }

  const relativePath = relative(resolve(projectDir), target.value);
  const segments = relativePath.split(/[\\/]/u);
  let current = resolve(projectDir);
  const inspected = kind === 'output' ? segments.slice(0, -1) : segments;
  try {
    for (const segment of inspected) {
      current = resolve(current, segment);
      const entry = lstatSync(current, { throwIfNoEntry: false });
      if (entry?.isSymbolicLink()) {
        return Result.err(
          new ValidationError(
            `Client ${kind} path "${pathWithinProject}" must not traverse a symbolic link.`
          )
        );
      }
      if (
        entry !== undefined &&
        !entry.isDirectory() &&
        current !== target.value
      ) {
        return Result.err(
          new ConflictError(
            `Client ${kind} parent "${relative(projectDir, current)}" is not a directory.`
          )
        );
      }
    }
  } catch (error) {
    return Result.err(
      new InternalError(`Failed to inspect client ${kind} path.`, {
        cause: asError(error),
        context: { pathWithinProject, projectDir },
      })
    );
  }
  return target;
};

const readLock = (
  projectDir: string,
  pathWithinProject: string
): Result<unknown, Error> => {
  const target = validatePathSegments(projectDir, pathWithinProject, 'lock');
  if (target.isErr()) {
    return target;
  }

  try {
    const entry = lstatSync(target.value, { throwIfNoEntry: false });
    if (entry === undefined || !entry.isFile()) {
      return Result.err(
        new ValidationError(
          `Client lock "${pathWithinProject}" must be an existing file.`
        )
      );
    }
    return Result.ok(JSON.parse(readFileSync(target.value, 'utf8')) as unknown);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return Result.err(
        new ValidationError(
          `Client lock "${pathWithinProject}" is not valid JSON.`,
          { cause: error }
        )
      );
    }
    return Result.err(
      new InternalError(`Failed to read client lock "${pathWithinProject}".`, {
        cause: asError(error),
      })
    );
  }
};

const inspectOutput = (
  projectDir: string,
  pathWithinProject: string
): Result<'created' | 'regenerated', Error> => {
  const target = validatePathSegments(projectDir, pathWithinProject, 'output');
  if (target.isErr()) {
    return target;
  }

  try {
    const entry = lstatSync(target.value, { throwIfNoEntry: false });
    if (entry === undefined) {
      return Result.ok('created');
    }
    if (entry.isSymbolicLink()) {
      return Result.err(
        new ValidationError(
          `Client output "${pathWithinProject}" must not be a symbolic link.`
        )
      );
    }
    if (!entry.isFile()) {
      return Result.err(
        new ConflictError(
          `Client output "${pathWithinProject}" is not a regular file.`
        )
      );
    }
    const existing = readFileSync(target.value, 'utf8');
    return isGeneratedClient(existing)
      ? Result.ok('regenerated')
      : Result.err(
          new ConflictError(
            `Client output "${pathWithinProject}" is not an intact generated client; refusing to overwrite it.`
          )
        );
  } catch (error) {
    return Result.err(
      new InternalError(
        `Failed to inspect client output "${pathWithinProject}".`,
        {
          cause: asError(error),
        }
      )
    );
  }
};

export const clientGenerateTrail = trail('client.generate', {
  description: 'Generate a typed client module from a committed Trails lock',
  implementation: async (input, ctx) => {
    const projectDir = resolve(ctx.cwd ?? '.', input.rootDir);
    const lockPath = normalizedProjectPath(projectDir, input.lock);
    if (lockPath.isErr()) {
      return lockPath;
    }
    const outPath = normalizedProjectPath(projectDir, input.out);
    if (outPath.isErr()) {
      return outPath;
    }

    const lock = readLock(projectDir, lockPath.value);
    if (lock.isErr()) {
      return lock;
    }
    const generated: Result<string, Error> = generateClient(lock.value);
    if (generated.isErr()) {
      return generated;
    }
    const status = inspectOutput(projectDir, outPath.value);
    if (status.isErr()) {
      return status;
    }

    const changes: Result<ProjectFileChanges, Error> = projectFiles
      .from(ctx)
      .open(projectDir);
    if (changes.isErr()) {
      return changes;
    }
    const written: Result<void, Error> = changes.value.write(
      outPath.value,
      generated.value
    );
    if (written.isErr()) {
      return written;
    }
    const committed: Result<ProjectFilesCommit, Error> = changes.value.commit();
    if (committed.isErr()) {
      return committed;
    }

    return Result.ok({
      dryRun: ctx.dryRun,
      lock: lockPath.value,
      out: outPath.value,
      plannedOperations: [...committed.value.operations],
      status: status.value,
    });
  },
  input: z.object({
    lock: z
      .string()
      .default('./trails.lock')
      .describe('Project-relative committed Trails lock path'),
    out: z
      .string()
      .describe('Project-relative generated TypeScript output path'),
    rootDir: z
      .string()
      .default('.')
      .describe('Project root used to resolve lock and output paths'),
  }),
  output: z.object({
    dryRun: z.boolean(),
    lock: z.string(),
    out: z.string(),
    plannedOperations: z.array(plannedProjectOperationSchema),
    status: z.enum(['created', 'regenerated']),
  }),
  permit: { scopes: ['project:write'] },
  resources: [projectFiles],
});
