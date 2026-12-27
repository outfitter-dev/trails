/**
 * `create.versions` trail -- Sync generated scaffold dependency versions.
 *
 * Derives `apps/trails/src/scaffold-versions.generated.ts` from the root
 * `package.json` catalog and devDependencies. Graduated from
 * `scripts/sync-scaffold-versions.ts`.
 */

import { resolve } from 'node:path';

import { Result, trail, ValidationError } from '@ontrails/core';
import { z } from 'zod';

import { projectFiles } from '../project-files.js';
import type {
  ProjectFileChanges,
  ProjectFilesCommit,
} from '../project-files.js';
import {
  deriveScaffoldVersionsFile,
  scaffoldVersionsPath,
} from '../scaffold-version-sync.js';
import type { ScaffoldVersionsFile } from '../scaffold-version-sync.js';
import { resolveTrailRootDir } from './root-dir.js';

const createVersionsInputSchema = z.object({
  check: z
    .boolean()
    .default(false)
    .describe('Verify the generated file is current instead of writing'),
  rootDir: z.string().optional().describe('Workspace root directory'),
});

const createVersionsOutputSchema = z.object({
  generatedPath: z.string(),
  mode: z.enum(['check', 'write']),
  written: z.boolean(),
});

export const createVersionsTrail = trail('create.versions', {
  description: 'Sync generated scaffold dependency versions',
  examples: [
    {
      input: { check: true },
      name: 'Verify generated scaffold versions are current',
    },
  ],
  implementation: async (input, ctx) => {
    const rootDirResult = resolveTrailRootDir(input.rootDir, ctx.cwd);
    if (rootDirResult.isErr()) {
      return rootDirResult;
    }

    const rootDir = rootDirResult.value;
    const changes: Result<ProjectFileChanges, Error> = projectFiles
      .from(ctx)
      .open(rootDir);
    if (changes.isErr()) {
      return changes;
    }
    const existing: Result<string | undefined, Error> =
      changes.value.read(scaffoldVersionsPath);
    if (existing.isErr()) {
      return existing;
    }
    let expected: ScaffoldVersionsFile;
    try {
      expected = await deriveScaffoldVersionsFile(rootDir, existing.value);
    } catch (error) {
      return Result.err(
        new ValidationError(
          error instanceof Error ? error.message : String(error)
        )
      );
    }

    const generatedPath = resolve(rootDir, expected.path);
    if (input.check) {
      return existing.value === expected.content
        ? Result.ok({ generatedPath, mode: 'check' as const, written: false })
        : Result.err(
            new ValidationError(
              `create.versions: ${generatedPath} is out of date.\n` +
                'Run `bun run scaffold-versions:sync` to regenerate.'
            )
          );
    }

    const written: Result<void, Error> = changes.value.write(
      expected.path,
      expected.content
    );
    if (written.isErr()) {
      return written;
    }
    const committed: Result<ProjectFilesCommit, Error> = changes.value.commit();
    return committed.isErr()
      ? committed
      : Result.ok({
          generatedPath,
          mode: 'write' as const,
          written: ctx.dryRun !== true,
        });
  },
  input: createVersionsInputSchema,
  intent: 'write',
  output: createVersionsOutputSchema,
  permit: { scopes: ['project:write'] },
  resources: [projectFiles],
});
