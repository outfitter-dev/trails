import { createAgent } from 'tui/agent';
import type { AgentAction, AgentSnapshot, AgentStep } from 'tui/agent';
import { runApp } from 'tui';
import type {
  AppAgent,
  AppOptions,
  Frame,
  Key,
  TerminalInput,
  TerminalOutput,
} from 'tui';
import {
  createTuiReadController,
  createTuiTrailReadController,
  formatOsc7501,
  formatOsc7501Program,
  formatOsc7577Clear,
  formatOsc7577Resume,
  runTui,
  sanitizeOsc7501Id,
  writeOsc,
} from '@ontrails/tui';
import type {
  RunTuiOptions,
  TuiAdapter,
  TuiAdapterMountOptions,
  TuiAdapterSession,
  TuiPaletteEntry,
  TuiReadController,
  TuiSurface,
  TuiTrailAction,
} from '@ontrails/tui';

import { createInputBridge, createOutputBridge } from './io.js';

type TuiGraph = Parameters<typeof runTui>[1];

/** Structured Vercel agent request accepted by a mounted session's `act` hook. */
export interface VercelTuiAgentAction {
  readonly steps: readonly AgentStep[];
}

/** Trails capabilities available to every Vercel TUI view and key callback. */
export interface TuiAppBindings {
  /** Visible trail invokers keyed by stable trail id. */
  readonly actions: ReadonlyMap<string, TuiTrailAction>;
  /** Create and retain a renderer-independent reactive read controller for this mount. */
  readonly createReadController: typeof createTuiReadController;
  /** Bind a trail action to reactive read state retained for this mount. */
  readonly createTrailReadController: typeof createTuiTrailReadController;
  readonly formatOsc7501: typeof formatOsc7501;
  readonly formatOsc7501Program: typeof formatOsc7501Program;
  readonly formatOsc7577Clear: typeof formatOsc7577Clear;
  readonly formatOsc7577Resume: typeof formatOsc7577Resume;
  /** Derived command-palette entries in topo order. */
  readonly palette: readonly TuiPaletteEntry[];
  readonly sanitizeOsc7501Id: typeof sanitizeOsc7501Id;
  /** Request a clean end to the mounted app. */
  readonly stop: () => void;
  readonly surface: TuiSurface;
  readonly writeOsc: typeof writeOsc;
}

/** Draw a Vercel TUI frame with the derived Trails surface beside it. */
export type TuiAppView = (frame: Frame, bindings: TuiAppBindings) => void;

/** Handle an otherwise unclaimed Vercel TUI key with the derived Trails surface beside it. */
export type TuiAppKeys = (
  key: Key,
  frame: Frame,
  bindings: TuiAppBindings
) => boolean;

/** Renderer options used to construct a Vercel Labs TUI adapter. */
export interface CreateTuiAppOptions extends Omit<
  AppOptions,
  'agent' | 'input' | 'keys' | 'output' | 'view'
> {
  /** Optional Vercel agent server, commonly created with `agentServer()` from this package. */
  readonly agent?: AppAgent | undefined;
  /** Gate actions used through the mounted session's in-process `snapshot` and `act` hooks. */
  readonly allowAgentAction?: ((action: AgentAction) => boolean) | undefined;
  readonly input?: TerminalInput | undefined;
  readonly keys?: TuiAppKeys | undefined;
  readonly output?: TerminalOutput | undefined;
  readonly view: TuiAppView;
}

/** Full options for the managed `surface()` entrypoint. */
export type SurfaceOptions = CreateTuiAppOptions &
  Omit<RunTuiOptions, 'handleSignals'>;

/** A Vercel Labs renderer implementing the shared Trails TUI adapter contract. */
export type VercelTuiAdapter = TuiAdapter<AgentSnapshot, VercelTuiAgentAction>;

const retainController = <T extends TuiReadController<unknown>>(
  controllers: Set<TuiReadController<unknown>>,
  controller: T
): T => {
  controllers.add(controller);
  return controller;
};

const createBindings = (
  rendered: TuiSurface,
  controllers: Set<TuiReadController<unknown>>,
  stop: () => void
): TuiAppBindings => ({
  actions: new Map(rendered.actions.map((action) => [action.id, action])),
  createReadController: ((
    ...args: Parameters<typeof createTuiReadController>
  ) =>
    retainController(
      controllers,
      createTuiReadController(...args)
    )) as typeof createTuiReadController,
  createTrailReadController: ((
    ...args: Parameters<typeof createTuiTrailReadController>
  ) =>
    retainController(
      controllers,
      createTuiTrailReadController(...args)
    )) as typeof createTuiTrailReadController,
  formatOsc7501,
  formatOsc7501Program,
  formatOsc7577Clear,
  formatOsc7577Resume,
  palette: rendered.palette,
  sanitizeOsc7501Id,
  stop,
  surface: rendered,
  writeOsc,
});

const appOptions = (
  options: CreateTuiAppOptions,
  bindings: TuiAppBindings,
  input: TerminalInput | undefined,
  output: TerminalOutput | undefined,
  headlessRows?: number
): AppOptions => {
  const rows = options.rows ?? headlessRows;
  return {
    view: (frame) => options.view(frame, bindings),
    ...(options.agent === undefined ? {} : { agent: options.agent }),
    ...(options.colors === undefined ? {} : { colors: options.colors }),
    ...(options.fps === undefined ? {} : { fps: options.fps }),
    ...(options.glyphs === undefined ? {} : { glyphs: options.glyphs }),
    ...(options.heldKeys === undefined ? {} : { heldKeys: options.heldKeys }),
    ...(input === undefined ? {} : { input }),
    ...(options.keys === undefined
      ? {}
      : {
          keys: (key, frame) => options.keys?.(key, frame, bindings) ?? false,
        }),
    ...(options.mouse === undefined ? {} : { mouse: options.mouse }),
    ...(options.onSignal === undefined ? {} : { onSignal: options.onSignal }),
    ...(output === undefined ? {} : { output }),
    ...(rows === undefined ? {} : { rows }),
    ...(options.spacing === undefined ? {} : { spacing: options.spacing }),
    ...(options.surfaces === undefined ? {} : { surfaces: options.surfaces }),
    ...(options.theme === undefined ? {} : { theme: options.theme }),
    ...(options.wheelAsArrows === undefined
      ? {}
      : { wheelAsArrows: options.wheelAsArrows }),
    ...(options.wheelRows === undefined
      ? {}
      : { wheelRows: options.wheelRows }),
  };
};

const mount = (
  rendered: TuiSurface,
  options: CreateTuiAppOptions,
  io?: TuiAdapterMountOptions
): TuiAdapterSession<AgentSnapshot, VercelTuiAgentAction> => {
  const inputBridge =
    options.input === undefined && io?.input !== undefined
      ? createInputBridge(io.input)
      : undefined;
  const outputBridge =
    options.output === undefined && io?.output !== undefined
      ? createOutputBridge(io.output)
      : undefined;
  const controllers = new Set<TuiReadController<unknown>>();
  const controls: { stop?: () => void; stopRequested: boolean } = {
    stopRequested: false,
  };
  const bindings = createBindings(rendered, controllers, () => {
    if (controls.stop === undefined) {
      controls.stopRequested = true;
      return;
    }
    controls.stop();
  });
  const app = runApp(
    appOptions(
      options,
      bindings,
      options.input ?? inputBridge?.input,
      options.output ?? outputBridge?.output,
      outputBridge === undefined ? undefined : 24
    )
  );
  controls.stop = app.stop;
  if (controls.stopRequested) {
    app.stop();
  }
  const mountedApp = app;
  const driver = createAgent(
    mountedApp,
    options.allowAgentAction === undefined
      ? {}
      : { allow: options.allowAgentAction }
  );
  let stopped = false;
  let unmounted = false;

  const stop = (): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    inputBridge?.stop();
    mountedApp.stop();
  };

  return {
    agent: {
      act: (action) => {
        driver.act(action);
      },
      inspect: () => driver.snapshot(),
    },
    invalidate: () => mountedApp.redraw(),
    runLoop: async () => {
      await mountedApp.done();
    },
    stop,
    unmount: async () => {
      if (unmounted) {
        return;
      }
      unmounted = true;
      stop();
      for (const controller of controllers) {
        controller.stop();
      }
      controllers.clear();
      await outputBridge?.drain();
    },
  };
};

/**
 * Create a Vercel Labs renderer for one Trails topo without starting its managed lifecycle.
 *
 * @remarks The returned adapter mounts the real `tui` `runApp()` runtime. Prefer `surface()` for application use so `@ontrails/tui` owns context, resources, active invocations, and teardown.
 *
 * @example
 * ```ts
 * const adapter = createTuiApp(graph, {
 *   view: (frame, { palette }) => {
 *     // Draw palette entries with Vercel Labs tui primitives.
 *   },
 * });
 * ```
 */
export const createTuiApp = (
  graph: TuiGraph,
  options: CreateTuiAppOptions
): VercelTuiAdapter => ({
  mount: (rendered, io) => mount(rendered, options, io),
  name: `@ontrails/vercel-tui:${graph.name}`,
});

const runtimeOptions = (options: SurfaceOptions): RunTuiOptions => ({
  configValues: options.configValues,
  context: options.context,
  createContext: options.createContext,
  dryRun: options.dryRun,
  exclude: options.exclude,
  handleSignals: false,
  include: options.include,
  intent: options.intent,
  io: options.io,
  layers: options.layers,
  permit: options.permit,
  resources: options.resources,
  validate: options.validate,
});

/** Open a managed Vercel Labs TUI surface and await its complete teardown. */
export const surface = async (graph: TuiGraph, options: SurfaceOptions) =>
  runTui(createTuiApp(graph, options), graph, runtimeOptions(options));
