/**
 * The in-memory library surface: `surface(graph, options)` returns a callable
 * client. It is a peer of the CLI, MCP, and HTTP surfaces — same contract, same
 * shared pipeline — and the first surface whose `surface()` returns a held
 * client rather than opening a long-running endpoint.
 *
 * The client routes execution through the runtime kernel (`kernelRun`), never
 * through ad hoc `@ontrails/core` deep imports, so the standalone trajectory
 * stays a vendoring step. Root-call behavior: unwrap `Result.ok` to a return
 * value, throw on `Result.err`. The held client also exposes a no-throw
 * `result` lane with the same export names so downstream package emission can
 * map that lane to the generated `/result` subpath.
 */
import {
  isTrailAvailableForSurface,
  NotFoundError,
  parseTrailIdVersionReference,
  resolveTrailVersion,
  Result,
  ValidationError,
} from '@ontrails/core';

import { deriveLibraryApi } from './derive.js';
import type {
  DeriveLibraryApiOptions,
  LibraryExport,
  LibraryRenderingPlan,
} from './derive.js';
import { toLibraryError } from './errors.js';
import type { LibraryError } from './errors.js';
import { partitionLibraryInput, renderLibraryInput } from './layer-input.js';
import type { LibraryLayerInputRendering } from './layer-input.js';
import { kernelRun } from './kernel.js';
import type { KernelRunOptions, Topo } from './kernel.js';

/**
 * Options for the in-memory library surface: rendering selectors plus the
 * runtime context the client owns (e.g. a permit for permitted trails).
 */
export interface SurfaceLibraryOptions
  extends
    DeriveLibraryApiOptions,
    Omit<KernelRunOptions, 'layerInputs' | 'surfaceLayers' | 'topoLayers'> {}

/** Options for one call. They win over the options the client was built with. */
export interface LibraryCallOptions {
  /** Run without making any change. A trail that can't do that is refused. */
  readonly dryRun?: boolean | undefined;
}

/** A callable library method: validated input in, output out, throws on failure. */
export type LibraryMethod = (
  input: unknown,
  options?: LibraryCallOptions
) => Promise<unknown>;

/** A no-throw library method: validated input in, raw Result boundary out. */
export type LibraryResultMethod = (
  input: unknown,
  options?: LibraryCallOptions
) => Promise<Result<unknown, LibraryError>>;

/** The held in-memory client: one method per rendered export, plus the rendering. */
export interface LibraryClient {
  /** Invoke an exported trail by its consumer-native name. */
  readonly call: Readonly<Record<string, LibraryMethod>>;
  /** Invoke an exported trail by name without unwrapping the Result boundary. */
  readonly result: Readonly<Record<string, LibraryResultMethod>>;
  /** The resolved rendering this client was built from (introspection). */
  readonly rendering: LibraryRenderingPlan;
}

/**
 * Route layer fields for the version a call selects. A field that version
 * declares belongs to the trail, so a layer field with the same name is renamed.
 */
const layerInputsFor = (
  graph: Topo,
  entry: LibraryExport,
  options: SurfaceLibraryOptions,
  version: KernelRunOptions['version']
): readonly LibraryLayerInputRendering[] => {
  const target = graph.get(entry.trailId);
  if (
    version === undefined ||
    target === undefined ||
    entry.layerInputs.length === 0
  ) {
    return entry.layerInputs;
  }
  const resolved = resolveTrailVersion(target, version);
  return resolved.isErr() || resolved.value.current
    ? entry.layerInputs
    : renderLibraryInput(
        graph,
        target,
        options.layers,
        resolved.value.entry.input
      ).layers;
};

/**
 * Check the caller's input and split it into trail and layer slots.
 *
 * The parsed value is discarded on purpose. `executeTrail` validates and
 * transforms the input itself, so handing it parsed data would run transforms
 * twice. A selected older version has its own input schema, so only the
 * pipeline can check that input.
 */
const prepareLibraryInput = (
  graph: Topo,
  entry: LibraryExport,
  input: unknown,
  options: SurfaceLibraryOptions,
  version: KernelRunOptions['version']
):
  | {
      readonly layerInputs: Record<string, unknown>;
      readonly trailInput: unknown;
    }
  | ValidationError => {
  const checked =
    version === undefined ? entry.input.safeParse(input) : undefined;
  if (checked?.success === false) {
    return new ValidationError(
      `Invalid input for library export '${entry.exportName}': ${checked.error.message}`,
      {
        cause: checked.error,
        context: { issues: checked.error.issues, trailId: entry.trailId },
      }
    );
  }
  const layerInputs = layerInputsFor(graph, entry, options, version);
  const prepared = partitionLibraryInput(input, layerInputs);
  if (version === undefined) {
    return prepared;
  }
  // The pipeline leaves a layer without a slot alone, so a required layer
  // input that the caller left out has to be refused here.
  for (const layer of layerInputs) {
    const parsed = layer.input.safeParse(
      prepared.layerInputs[layer.layerName] ?? {}
    );
    if (!parsed.success) {
      return new ValidationError(
        `Invalid input for layer '${layer.layerName}' of library export '${entry.exportName}': ${parsed.error.message}`,
        {
          cause: parsed.error,
          context: { issues: parsed.error.issues, trailId: entry.trailId },
        }
      );
    }
  }
  return prepared;
};

const runtimeOptionsFor = (
  graph: Topo,
  options: SurfaceLibraryOptions
): KernelRunOptions => ({
  abortSignal: options.abortSignal,
  configValues: options.configValues,
  createContext: options.createContext,
  ctx: options.ctx,
  dryRun: options.dryRun,
  permit: options.permit,
  resources: options.resources,
  surfaceLayers: options.layers,
  topoLayers: graph.layers,
  version: options.version,
});

/**
 * Run a trail by ID and return a `Result` with library errors.
 *
 * A trail that the library does not export returns `LibraryNotFoundError`, for
 * example when `allowedSurfaces` leaves out `library`, the trail is internal,
 * or `include` and `exclude` do not select it.
 */
export const runLibraryResult = async (
  graph: Topo,
  id: string,
  input: unknown,
  options: SurfaceLibraryOptions = {}
): Promise<Result<unknown, LibraryError>> => {
  const parsed = parseTrailIdVersionReference(id);
  if (parsed.isErr()) {
    return Result.err(toLibraryError(parsed.error));
  }
  const target = graph.get(parsed.value.id);
  if (target !== undefined && !isTrailAvailableForSurface(target, 'library')) {
    return Result.err(
      toLibraryError(
        new NotFoundError(
          `Trail "${id}" is not available on the library surface`,
          {
            context: {
              allowedSurfaces: target.allowedSurfaces,
              surface: 'library',
              trailId: target.id,
            },
          }
        )
      )
    );
  }

  const rendering = deriveLibraryApi(graph, options);
  // A call by id reaches the trails the rendering selected by visibility,
  // activation, include and exclude. A trail that only lost its export name to
  // another trail was selected too, and its id is the one way to call it.
  const isSelected =
    target !== undefined &&
    (rendering.exports.some((candidate) => candidate.trailId === target.id) ||
      rendering.collisions.some((collision) =>
        collision.trailIds.includes(target.id)
      ));
  if (target !== undefined && !isSelected) {
    return Result.err(
      toLibraryError(
        new NotFoundError(
          `Trail "${id}" is not available on the library surface`,
          { context: { surface: 'library', trailId: target.id } }
        )
      )
    );
  }
  const runOptions = runtimeOptionsFor(graph, options);
  // Rendered alone, a trail that lost its export name has an entry too, so its
  // layer input is validated and routed like any other.
  const entry =
    target === undefined
      ? undefined
      : (rendering.exports.find(
          (candidate) => candidate.trailId === target.id
        ) ??
        deriveLibraryApi(graph, {
          ...options,
          include: [target.id],
        }).exports.at(0));
  const prepared = entry
    ? prepareLibraryInput(
        graph,
        entry,
        input,
        options,
        parsed.value.version ?? options.version
      )
    : { layerInputs: {}, trailInput: input };
  if (prepared instanceof ValidationError) {
    return Result.err(toLibraryError(prepared));
  }
  const outcome = await kernelRun(graph, id, prepared.trailInput, {
    ...runOptions,
    ...(Object.keys(prepared.layerInputs).length === 0
      ? {}
      : { layerInputs: prepared.layerInputs }),
  });
  return outcome.mapErr(toLibraryError);
};

/**
 * Materialize a topo as an in-memory library client. Each rendered export
 * becomes a method that executes its trail through the shared pipeline and
 * unwraps the Result — returning the value or throwing the error. The same
 * export names are available under `result` for callers that want the raw
 * `Result` boundary.
 *
 * @example
 * const lib = await surface(app);
 * const widget = await lib.call.widgetGet({ id: '1' });
 */
export const surface = async (
  graph: Topo,
  options: SurfaceLibraryOptions = {}
  // oxlint-disable-next-line require-await -- async to match peer surfaces and allow future resource init
): Promise<LibraryClient> => {
  const rendering = deriveLibraryApi(graph, options);
  const runOptions = runtimeOptionsFor(graph, options);
  const call: Record<string, LibraryMethod> = {};
  const result: Record<string, LibraryResultMethod> = {};

  for (const entry of rendering.exports) {
    const runExport: LibraryResultMethod = async (input, callOptions) => {
      const prepared = prepareLibraryInput(
        graph,
        entry,
        input,
        options,
        options.version
      );
      if (prepared instanceof ValidationError) {
        return Result.err(toLibraryError(prepared));
      }
      const outcome = await kernelRun(
        graph,
        entry.trailId,
        prepared.trailInput,
        {
          ...runOptions,
          dryRun: callOptions?.dryRun ?? runOptions.dryRun,
          ...(Object.keys(prepared.layerInputs).length === 0
            ? {}
            : { layerInputs: prepared.layerInputs }),
        }
      );
      return outcome.mapErr(toLibraryError);
    };
    result[entry.exportName] = runExport;

    call[entry.exportName] = async (input, callOptions) => {
      const outcome = await runExport(input, callOptions);
      if (outcome.isErr()) {
        throw outcome.error;
      }
      return outcome.value;
    };
  }

  return {
    call: Object.freeze(call),
    rendering,
    result: Object.freeze(result),
  };
};
