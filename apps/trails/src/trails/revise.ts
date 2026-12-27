import { Result, ValidationError, trail } from '@ontrails/core';
import { z } from 'zod';

import { projectFiles } from '../project-files.js';
import { plannedProjectOperationSchema } from '../project-writes.js';
import {
  checkTrailMatchesLock,
  findLifecycleTrail,
  forkVersionEntrySource,
  parseLifecycleTarget,
  reviseTrailSource,
  withLifecycleApp,
} from './version-lifecycle-support.js';

export const reviseTrail = trail('revise', {
  args: ['target'],
  description: 'Scaffold the next trail version entry',
  // Stated because loading the app mirrors it to a temporary directory.
  dryRun: true,
  implementation: async (input, ctx) =>
    withLifecycleApp(input, ctx.cwd, async (app, rootDir) => {
      const dryRun = ctx.dryRun === true;
      const files = projectFiles.from(ctx);
      const target = parseLifecycleTarget(input.target);
      if (target.isErr()) {
        return target;
      }
      if (target.value.version !== undefined) {
        return input.as === 'fork'
          ? forkVersionEntrySource(files, rootDir, target.value, { dryRun })
          : Result.err(
              new ValidationError(
                'Revising a specific historical entry requires --as fork'
              )
            );
      }
      const found = findLifecycleTrail(app, target.value.trailId);
      if (found.isErr()) {
        return found;
      }
      const matchesLock = await checkTrailMatchesLock(
        app,
        rootDir,
        target.value.trailId
      );
      if (matchesLock.isErr()) {
        return matchesLock;
      }
      return reviseTrailSource(files, rootDir, found.value, input.as, {
        dryRun,
      });
    }),
  input: z.object({
    as: z
      .enum(['revision', 'fork'])
      .default('revision')
      .describe('Version entry shape to scaffold'),
    module: z.string().optional().describe('Path to the app module'),
    rootDir: z.string().optional().describe('Workspace root directory'),
    target: z.string().min(1).describe('Trail target, optionally trail.id@N'),
  }),
  intent: 'write',
  output: z.object({
    dryRun: z.boolean(),
    filePath: z.string(),
    plannedOperations: z.array(plannedProjectOperationSchema),
    trailId: z.string(),
    updated: z.boolean(),
    warnings: z.array(z.string()).optional(),
  }),
  permit: { scopes: ['version:write'] },
  resources: [projectFiles],
});
