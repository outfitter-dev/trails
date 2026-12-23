import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { localState } from '../local-state.js';
import type { LocalState } from '../local-state.js';
import { projectFiles } from '../project-files.js';
import type { ProjectFiles } from '../project-files.js';
import { withFreshAppLease } from './operator-context.js';
import {
  assertConfiguredAppBinding,
  assertObservableProjectApps,
  compileNeedsAppError,
  resolveOperatorAppModuleContext,
  resolveOperatorProjectContext,
} from './project-context.js';
import {
  appProjectSelection,
  appProjectSelectionSchema,
} from './project-context-output.js';
import { exportCurrentTopo } from './topo-store-support.js';
import {
  createCurrentAppExampleInput,
  topoSnapshotOutput,
} from './topo-support.js';

const compileTrailInputSchema = z.object({
  app: z.string().optional().describe('Configured workspace app ID'),
  force: z
    .boolean()
    .optional()
    .describe('Record graph-only force events for breaking changes'),
  module: z.string().optional().describe('Path to the app module'),
  rootDir: z.string().optional().describe('Workspace root directory'),
});

type CompileTrailInput = z.output<typeof compileTrailInputSchema>;

const compileTrailOutputSchema = z.object({
  hash: z.string(),
  lockPath: z.string(),
  project: appProjectSelectionSchema,
  snapshot: topoSnapshotOutput,
});

type CompileTrailOutput = z.output<typeof compileTrailOutputSchema>;

const compileSelectedProject = async (
  input: CompileTrailInput,
  {
    cwd,
    files,
    state,
  }: {
    readonly cwd: string | undefined;
    readonly files: ProjectFiles;
    readonly state: LocalState;
  }
): Promise<Result<CompileTrailOutput, Error>> => {
  const contextResult = await resolveOperatorProjectContext(input, { cwd });
  if (contextResult.isErr()) {
    return contextResult;
  }
  const context = contextResult.value;
  if (context.selectedExtent === 'workspace') {
    return Result.err(compileNeedsAppError(context));
  }
  const appContext = resolveOperatorAppModuleContext(context);
  if (appContext.isErr()) {
    return appContext;
  }
  const selectedContext = appContext.value;
  const observable = await assertObservableProjectApps(context);
  if (observable.isErr()) {
    return observable;
  }
  return withFreshAppLease(
    selectedContext.app.modulePath,
    selectedContext.app.rootDir,
    async (lease) => {
      const binding = assertConfiguredAppBinding(
        selectedContext,
        lease.app.name
      );
      if (binding.isErr()) {
        return binding;
      }
      const compiled = await exportCurrentTopo(lease.app, {
        files,
        force: input.force,
        overlays: lease.overlays,
        rootDir: selectedContext.app.rootDir,
        state,
      });
      return compiled.isErr()
        ? compiled
        : Result.ok({
            ...compiled.value,
            project: appProjectSelection(selectedContext, lease.app.name),
          });
    }
  );
};

export const compileTrail = trail('compile', {
  description: 'Compile the current topo to trails.lock',
  // Stated because loading the app mirrors it to a temporary directory.
  dryRun: true,
  examples: [
    {
      input: createCurrentAppExampleInput({
        selection: 'configured-project',
      }),
      name: 'Compile the current topo to trails.lock',
    },
  ],
  implementation: async (input: CompileTrailInput, ctx) =>
    compileSelectedProject(input, {
      cwd: ctx.cwd,
      files: projectFiles.from(ctx),
      state: localState.from(ctx),
    }),
  input: compileTrailInputSchema,
  intent: 'write',
  output: compileTrailOutputSchema,
  permit: { scopes: ['topo:write'] },
  resources: [localState, projectFiles],
});
