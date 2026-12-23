import { Result, trail } from '@ontrails/core';
import type { TopoSnapshot } from '@ontrails/topography';
import { unpinStoredTopoSnapshot } from '@ontrails/topography/backend-support';
import { z } from 'zod';

import { localState } from '../local-state.js';
import { requireConfirmation } from './confirm.js';
import { topoSnapshotOutput } from './topo-support.js';
import { resolveTrailRootDir } from './root-dir.js';

export const topoUnpinTrail = trail('topo.unpin', {
  description: 'Remove a named topo pin',
  examples: [
    {
      error: 'ValidationError',
      input: { name: 'before-auth-refactor' },
      name: 'Refuses to remove a pin without confirmation',
    },
  ],
  implementation: (input, ctx) => {
    const confirmed = requireConfirmation(
      'remove a pin',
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
    const state = localState.from(ctx);
    const dryRun = ctx.dryRun === true;
    if (!state.exists(root.value)) {
      return Result.ok({ dryRun, removed: false });
    }
    const unpinned: Result<TopoSnapshot | undefined, Error> = state.change(
      root.value,
      (db) => Result.ok(unpinStoredTopoSnapshot(db, input.name))
    );
    if (unpinned.isErr()) {
      return unpinned;
    }
    const snapshot = unpinned.value;
    return Result.ok(
      snapshot === undefined
        ? { dryRun, removed: false }
        : { dryRun, removed: true, snapshot }
    );
  },
  input: z.strictObject({
    name: z.string().describe('Pin name'),
    rootDir: z.string().optional().describe('Workspace root directory'),
    yes: z.boolean().default(false).describe('Confirm destructive changes'),
  }),
  intent: 'destroy',
  output: z.object({
    dryRun: z.boolean(),
    removed: z.boolean(),
    snapshot: topoSnapshotOutput.optional(),
  }),
  permit: { scopes: ['topo:write'] },
  resources: [localState],
});
