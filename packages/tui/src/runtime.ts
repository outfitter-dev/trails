import {
  CancelledError,
  InternalError,
  createResources,
  createTrailContext,
  Result,
} from '@ontrails/core';
import type { Topo, TrailContextInit } from '@ontrails/core';

import { deriveTuiSurface } from './derive.js';
import type { DeriveTuiSurfaceOptions } from './derive.js';
import { collectSurfaceResources } from './session-resources.js';
import type {
  TuiAdapter,
  TuiAdapterMountOptions,
  TuiAdapterSession,
  TuiSurface,
} from './types.js';

/** Options for opening a renderer adapter over a derived TUI surface. */
export interface RunTuiOptions extends DeriveTuiSurfaceOptions {
  readonly handleSignals?: boolean | undefined;
  readonly io?: TuiAdapterMountOptions | undefined;
}

/**
 * Managed entrypoint named by a TUI adapter's `trails.adapter.scaffold`.
 * The adapter supplies its own renderer defaults, including a usable view.
 */
export type TuiStarter = (
  graph: Topo,
  options: Pick<RunTuiOptions, 'io' | 'overlays'>
) => Promise<Result<void, Error>>;

type ShutdownReason = 'SIGINT' | 'SIGTERM' | 'normal';
const noOp = (): void => {
  // No process signal listeners were installed.
};

const resolveLifecycleContext = async (
  options: RunTuiOptions
): Promise<Partial<TrailContextInit>> => {
  const created =
    options.createContext === undefined
      ? undefined
      : await options.createContext();
  return {
    ...created,
    ...options.context,
    extensions: {
      ...created?.extensions,
      ...options.context?.extensions,
    },
  };
};

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

const toInternalError = (message: string, error: unknown): InternalError =>
  new InternalError(message, error instanceof Error ? { cause: error } : {});

const installSignalHandlers = (
  handler: (reason: Exclude<ShutdownReason, 'normal'>) => void,
  enabled: boolean
): (() => void) => {
  if (!enabled || typeof process === 'undefined') {
    return noOp;
  }
  const onSigint = (): void => handler('SIGINT');
  const onSigterm = (): void => handler('SIGTERM');
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
  return () => {
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
  };
};

const observeAdapterLoop = async <TSnapshot, TAction>(
  session: TuiAdapterSession<TSnapshot, TAction>
): Promise<
  | { readonly kind: 'done' }
  | { readonly error: unknown; readonly kind: 'error' }
> => {
  try {
    await session.runLoop();
    return { kind: 'done' };
  } catch (error: unknown) {
    return { error, kind: 'error' };
  }
};

const observeShutdown = async (
  requested: Promise<Exclude<ShutdownReason, 'normal'>>
): Promise<{
  readonly kind: 'shutdown';
  readonly reason: Exclude<ShutdownReason, 'normal'>;
}> => ({ kind: 'shutdown', reason: await requested });

/** Open an adapter and own its resource, signal, run, and teardown lifecycle. */
export const runTui = async <TSnapshot = unknown, TAction = unknown>(
  adapter: TuiAdapter<TSnapshot, TAction>,
  graph: Parameters<typeof deriveTuiSurface>[0],
  options: RunTuiOptions = {}
): Promise<Result<void, Error>> => {
  const initial = deriveTuiSurface(graph, options);
  if (initial.isErr()) {
    return initial;
  }

  let shutdownReason: Exclude<ShutdownReason, 'normal'> | undefined;
  const shutdownRequested =
    Promise.withResolvers<Exclude<ShutdownReason, 'normal'>>();
  const shutdownController = new AbortController();
  const requestShutdown = (reason: Exclude<ShutdownReason, 'normal'>): void => {
    if (shutdownReason !== undefined) {
      return;
    }
    shutdownReason = reason;
    shutdownController.abort(
      new CancelledError(`TUI session stopped: ${reason}`)
    );
    shutdownRequested.resolve(reason);
  };
  const removeSignals = installSignalHandlers(
    requestShutdown,
    options.handleSignals !== false
  );

  let contextInit: Partial<TrailContextInit>;
  try {
    contextInit = await resolveLifecycleContext(options);
  } catch (error: unknown) {
    removeSignals();
    return Result.err(toInternalError('TUI context creation failed', error));
  }
  if (shutdownReason !== undefined) {
    removeSignals();
    return Result.ok();
  }
  const context = createTrailContext({
    ...contextInit,
    abortSignal:
      contextInit.abortSignal === undefined
        ? shutdownController.signal
        : AbortSignal.any([contextInit.abortSignal, shutdownController.signal]),
  });
  const resources = await createResources(
    collectSurfaceResources(graph, initial.value.actions),
    context,
    options.resources,
    options.configValues
  );
  if (resources.isErr()) {
    removeSignals();
    return resources;
  }
  if (shutdownReason !== undefined) {
    removeSignals();
    const drained = await resources.value.drain();
    return drained.isErr() ? Result.err(drained.error) : Result.ok();
  }

  const { createContext: _createContext, ...resolvedOptions } = options;
  const rendered = deriveTuiSurface(graph, {
    ...resolvedOptions,
    context: resources.value.ctx,
  });
  if (rendered.isErr()) {
    removeSignals();
    await resources.value.drain();
    return rendered;
  }

  let session: TuiAdapterSession<TSnapshot, TAction> | undefined;
  let cleanup: Promise<Result<void, Error>> | undefined;
  let acceptingActions = true;
  const inFlight = new Set<Promise<unknown>>();
  const managedActions: TuiSurface['actions'] = rendered.value.actions.map(
    (action) => ({
      ...action,
      invoke: (input, invocation) => {
        if (!acceptingActions || shutdownReason !== undefined) {
          return Promise.resolve(
            Result.err(new CancelledError('TUI session is shutting down'))
          );
        }
        const abortSignal =
          invocation?.abortSignal === undefined
            ? resources.value.ctx.abortSignal
            : AbortSignal.any([
                resources.value.ctx.abortSignal,
                invocation.abortSignal,
              ]);
        const work = action.invoke(input, { ...invocation, abortSignal });
        inFlight.add(work);
        void (async () => {
          try {
            await work;
          } catch {
            // The adapter owns the action result; lifecycle tracking only settles it.
          } finally {
            inFlight.delete(work);
          }
        })();
        return work;
      },
    })
  );
  const managedById = new Map(
    managedActions.map((action) => [action.id, action] as const)
  );
  const managedSurface: TuiSurface = {
    ...rendered.value,
    actions: managedActions,
    palette: rendered.value.palette.map((entry) => ({
      ...entry,
      action: managedById.get(entry.action.id) ?? entry.action,
    })),
  };
  const teardown = (
    reason: ShutdownReason,
    pendingLoop?: ReturnType<typeof observeAdapterLoop>
  ): Promise<Result<void, Error>> => {
    cleanup ??= (async () => {
      const failures: Error[] = [];
      acceptingActions = false;
      if (!shutdownController.signal.aborted) {
        shutdownController.abort(
          new CancelledError(`TUI session stopped: ${reason}`)
        );
      }
      removeSignals();
      if (session !== undefined) {
        try {
          await session.stop(reason);
          // A successful stop may only request exit. A failed stop cannot
          // guarantee that the loop will ever settle.
          const outcome = await pendingLoop;
          if (outcome?.kind === 'error') {
            failures.push(toError(outcome.error));
          }
        } catch (error: unknown) {
          failures.push(toError(error));
        }
        try {
          await session.unmount();
        } catch (error: unknown) {
          failures.push(toError(error));
        }
      }
      await Promise.allSettled(inFlight);
      const drained = await resources.value.drain();
      if (drained.isErr()) {
        failures.push(drained.error);
      }
      return failures.length === 0
        ? Result.ok()
        : Result.err(
            new InternalError('TUI shutdown did not complete cleanly', {
              ...(failures[0] === undefined ? {} : { cause: failures[0] }),
              context: {
                failures: failures.map((failure) => ({
                  message: failure.message,
                  name: failure.name,
                })),
              },
            })
          );
    })();
    return cleanup;
  };

  try {
    session = await adapter.mount(managedSurface, options.io);
    if (shutdownReason !== undefined) {
      return await teardown(shutdownReason);
    }
    const loop = observeAdapterLoop(session);
    const outcome = await Promise.race([
      loop,
      observeShutdown(shutdownRequested.promise),
    ]);
    if (outcome.kind === 'shutdown') {
      return await teardown(outcome.reason, loop);
    }
    if (outcome.kind === 'error') {
      const cleaned = await teardown(shutdownReason ?? 'normal');
      return cleaned.isErr()
        ? cleaned
        : Result.err(toInternalError('TUI adapter failed', outcome.error));
    }
    return await teardown(shutdownReason ?? 'normal');
  } catch (error: unknown) {
    const cleaned = await teardown(shutdownReason ?? 'normal');
    return cleaned.isErr()
      ? cleaned
      : Result.err(toInternalError('TUI adapter failed', error));
  }
};
