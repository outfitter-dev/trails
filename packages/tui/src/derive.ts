import {
  NotFoundError,
  Result,
  SURFACE_KEY,
  executeTrail,
  filterSurfaceTrails,
  isTrailAvailableForSurface,
  validateSurfaceTopo,
} from '@ontrails/core';
import type {
  AnyTrail,
  BasePermit,
  BaseSurfaceOptions,
  ExecuteTrailOptions,
  Topo,
  TrailContextInit,
} from '@ontrails/core';

import type {
  TuiPaletteEntry,
  TuiInvokeOptions,
  TuiSurface,
  TuiTrailAction,
  TuiTrailInput,
} from './types.js';

/** Runtime values owned by a TUI surface rather than an individual invocation. */
export interface DeriveTuiSurfaceOptions extends BaseSurfaceOptions {
  readonly context?: Partial<TrailContextInit> | undefined;
  readonly createContext?: ExecuteTrailOptions['createContext'];
  readonly dryRun?: boolean | undefined;
  readonly layers?: ExecuteTrailOptions['surfaceLayers'];
  readonly permit?: BasePermit | undefined;
  readonly resources?: ExecuteTrailOptions['resources'];
}

const labelFromTrailId = (id: string): string =>
  id
    .split('.')
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(' › ');

const executionOptions = (
  graph: Topo,
  options: DeriveTuiSurfaceOptions,
  invocation?: TuiInvokeOptions
): ExecuteTrailOptions => ({
  abortSignal: invocation?.abortSignal,
  configValues: options.configValues,
  createContext: options.createContext,
  ctx: {
    ...options.context,
    ...(invocation?.requestId === undefined
      ? {}
      : { requestId: invocation.requestId }),
    extensions: {
      ...options.context?.extensions,
      [SURFACE_KEY]: 'tui',
    },
  },
  dryRun: options.dryRun,
  permit: options.permit,
  resources: options.resources,
  surfaceLayers: options.layers,
  topo: graph,
  topoLayers: graph.layers,
});

/** Derive one type-preserving TUI action from an authored trail. */
export const deriveTuiTrailAction = <T extends AnyTrail>(
  graph: Topo,
  trail: T,
  options: DeriveTuiSurfaceOptions = {}
): TuiTrailAction<T> => ({
  id: trail.id,
  input: trail.input,
  intent: trail.intent,
  invoke: async (input: TuiTrailInput<T>, invocation) => {
    if (!isTrailAvailableForSurface(trail, 'tui')) {
      return Result.err(
        new NotFoundError(
          `Trail "${trail.id}" is not available on the tui surface`,
          {
            context: {
              allowedSurfaces: trail.allowedSurfaces,
              surface: 'tui',
              trailId: trail.id,
            },
          }
        )
      );
    }
    return (await executeTrail(
      trail,
      input,
      executionOptions(graph, options, invocation)
    )) as Awaited<ReturnType<TuiTrailAction<T>['invoke']>>;
  },
  trail,
});

const toPaletteEntry = <T extends AnyTrail>(
  action: TuiTrailAction<T>
): TuiPaletteEntry<T> => ({
  action,
  description: action.trail.description,
  id: action.id,
  label: labelFromTrailId(action.id),
});

/** Derive visible actions and command-palette entries without binding a renderer. */
export const deriveTuiSurface = (
  graph: Topo,
  options: DeriveTuiSurfaceOptions = {}
): Result<TuiSurface, Error> => {
  const validated = validateSurfaceTopo(graph, options);
  if (validated.isErr()) {
    return validated;
  }
  const trails = filterSurfaceTrails(graph.list(), {
    exclude: options.exclude,
    include: options.include,
    intent: options.intent,
    surface: 'tui',
  });
  const actions = trails.map((trail) =>
    deriveTuiTrailAction(graph, trail, options)
  );
  return Result.ok({
    actions,
    graph,
    palette: actions.map(toPaletteEntry),
  });
};
