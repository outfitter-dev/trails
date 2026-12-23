import { trail } from '@ontrails/core';
import { z } from 'zod';

import { localState } from '../local-state.js';
import { requireConfirmation } from './confirm.js';
import {
  cleanDevState,
  DEFAULT_TOPO_SNAPSHOT_RETENTION,
} from './dev-support.js';
import { resolveTrailRootDir } from './root-dir.js';

export const devCleanTrail = trail('dev.clean', {
  description: 'Prune unpinned topo snapshots and old trace records',
  examples: [
    {
      error: 'ValidationError',
      input: {},
      name: 'Refuses to clean without confirmation',
    },
  ],
  implementation: (input, ctx) => {
    const confirmed = requireConfirmation(
      'clean local state',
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
    return cleanDevState(localState.from(ctx), {
      dryRun: ctx.dryRun === true,
      maxAge: input.traceAgeMs,
      maxRecords: input.traces,
      rootDir: root.value,
      snapshotRetention: input.snapshots,
    });
  },
  input: z.strictObject({
    rootDir: z.string().optional().describe('Workspace root directory'),
    snapshots: z
      .number()
      .default(DEFAULT_TOPO_SNAPSHOT_RETENTION)
      .describe('Unpinned topo snapshots to retain'),
    traceAgeMs: z
      .number()
      .default(7 * 24 * 60 * 60 * 1000)
      .describe('Maximum retained trace age in milliseconds'),
    traces: z.number().default(10_000).describe('Maximum retained trace count'),
    yes: z.boolean().default(false).describe('Confirm destructive changes'),
  }),
  intent: 'destroy',
  output: z.object({
    dryRun: z.boolean(),
    remaining: z.object({
      pinnedCount: z.number(),
      snapshotCount: z.number(),
      traceCount: z.number(),
    }),
    removed: z.object({
      topoSnapshots: z.number(),
      traceRecords: z.number(),
    }),
    retention: z.object({
      snapshots: z.number(),
      traceAgeMs: z.number(),
      traces: z.number(),
    }),
  }),
  permit: { scopes: ['dev:write'] },
  resources: [localState],
});
