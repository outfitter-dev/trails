import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { localState } from '../local-state.js';
import { requireConfirmation } from './confirm.js';
import { resolveTrailRootDir } from './root-dir.js';

export const devResetTrail = trail('dev.reset', {
  description: 'Remove local Trails database artifacts',
  examples: [
    {
      error: 'ValidationError',
      input: {},
      name: 'Refuses to reset without confirmation',
    },
  ],
  implementation: (input, ctx) => {
    const confirmed = requireConfirmation(
      'reset local state',
      input.yes,
      ctx.dryRun
    );
    if (confirmed.isErr()) {
      return confirmed;
    }

    const root = resolveTrailRootDir(input.rootDir, ctx.cwd);
    if (root.isErr()) {
      return root;
    }
    const removed: Result<readonly string[], Error> = localState
      .from(ctx)
      .remove(root.value);
    if (removed.isErr()) {
      return removed;
    }
    return Result.ok({
      dryRun: ctx.dryRun === true,
      removedCount: removed.value.length,
      removedFiles: [...removed.value],
    });
  },
  input: z.strictObject({
    rootDir: z.string().optional().describe('Workspace root directory'),
    yes: z.boolean().default(false).describe('Confirm destructive changes'),
  }),
  intent: 'destroy',
  output: z.object({
    dryRun: z.boolean(),
    removedCount: z.number(),
    removedFiles: z.array(z.string()),
  }),
  permit: { scopes: ['dev:write'] },
  resources: [localState],
});
