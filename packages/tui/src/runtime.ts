import {
  CancelledError,
  InternalError,
  createResources,
  createTrailContext,
  Result,
} from '@ontrails/core';
import type {
  AnyResource,
  AnyTrail,
  Topo,
  TrailContextInit,
} from '@ontrails/core';

import { deriveTuiSurface } from './derive.js';
import type { DeriveTuiSurfaceOptions } from './derive.js';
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

const collectSurfaceResources = (
  graph: Topo,
  actions: TuiSurface['actions']
): Pick<AnyTrail, 'resources'> => {
  // Internal compose targets share the session even when they have no palette entry.
  const resources = new Set<AnyResource>();
  const reachable = new Set(actions.map(({ trail }) => trail));
  for (const trail of reachable) {
    for (const resource of trail.resources) {
      resources.add(resource);
    }
    for (const id of trail.composes) {
      const target = graph.get(id);
      if (target !== undefined) {
        reachable.add(target);
      }
    }
  }
  return { resources: [...resources] };
};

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

  let contextInit: Partial<TrailContextInit>;
  try {
    contextInit = await resolveLifecycleContext(options);
  } catch (error: unknown) {
    return Result.err(toInternalError('TUI context creation failed', error));
  }
  const context = createTrailContext(contextInit);
  const resources = await createResources(
    collectSurfaceResources(graph, initial.value.actions),
    context,
    options.resources,
    options.configValues
  );
  if (resources.isErr()) {
    return resources;
  }

  const { createContext: _createContext, ...resolvedOptions } = options;
  const rendered = deriveTuiSurface(graph, {
    ...resolvedOptions,
    context: resources.value.ctx,
  });
  if (rendered.isErr()) {
    await resources.value.drain();
    return rendered;
  }

  let session: TuiAdapterSession<TSnapshot, TAction> | undefined;
  let cleanup: Promise<Result<void, Error>> | undefined;
  let removeSignals = noOp;
  let acceptingActions = true;
  const shutdownController = new AbortController();
  const inFlight = new Set<Promise<unknown>>();
  const mountSettled = Promise.withResolvers<null>();
  const managedActions: TuiSurface['actions'] = rendered.value.actions.map(
    (action) => ({
      ...action,
      invoke: (input, invocation) => {
        if (!acceptingActions) {
          return Promise.resolve(
            Result.err(new CancelledError('TUI session is shutting down'))
          );
        }
        const abortSignal =
          invocation?.abortSignal === undefined
            ? shutdownController.signal
            : AbortSignal.any([
                invocation.abortSignal,
                shutdownController.signal,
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
  const teardown = (reason: ShutdownReason): Promise<Result<void, Error>> => {
    cleanup ??= (async () => {
      const failures: Error[] = [];
      acceptingActions = false;
      shutdownController.abort(
        new CancelledError(`TUI session stopped: ${reason}`)
      );
      removeSignals();
      await mountSettled.promise;
      if (session !== undefined) {
        try {
          await session.stop(reason);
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

  removeSignals = installSignalHandlers((reason) => {
    void teardown(reason);
  }, options.handleSignals !== false);
  try {
    try {
      session = await adapter.mount(managedSurface, options.io);
    } finally {
      mountSettled.resolve(null);
    }
    if (cleanup !== undefined) {
      return await cleanup;
    }
    await session.runLoop();
    return await teardown('normal');
  } catch (error: unknown) {
    const cleaned = await teardown('normal');
    return cleaned.isErr()
      ? cleaned
      : Result.err(toInternalError('TUI adapter failed', error));
  }
};
