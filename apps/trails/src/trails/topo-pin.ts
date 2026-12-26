import { trail } from '@ontrails/core';
import { z } from 'zod';

import { localState } from '../local-state.js';
import { withFreshOperatorApp } from './operator-context.js';
import {
  createCurrentAppExampleInput,
  pinCurrentTopoSnapshot,
  topoSnapshotOutput,
} from './topo-support.js';

export const topoPinTrail = trail('topo.pin', {
  description: 'Pin the current topo under a durable name',
  // Stated because loading the app mirrors it to a temporary directory.
  dryRun: true,
  examples: [
    {
      input: {
        ...createCurrentAppExampleInput(),
        name: 'before-auth-refactor',
      },
      name: 'Pin the current topo',
    },
  ],
  implementation: async (input, ctx) =>
    withFreshOperatorApp(input, ctx, ({ lease, rootDir }) =>
      pinCurrentTopoSnapshot(localState.from(ctx), lease.app, {
        name: input.name,
        overlays: lease.overlays,
        rootDir,
      }).map((snapshot) => ({ snapshot }))
    ),
  input: z.object({
    module: z.string().optional().describe('Path to the app module'),
    name: z.string().describe('Pin name'),
    rootDir: z.string().optional().describe('Workspace root directory'),
  }),
  intent: 'write',
  output: z.object({
    snapshot: topoSnapshotOutput,
  }),
  permit: { scopes: ['topo:write'] },
  resources: [localState],
});
