import {
  InternalError,
  createResources,
  createTrailContext,
  Result,
} from '@ontrails/core';
import type { AnyTrail, TrailContextInit } from '@ontrails/core';

import { deriveTuiSurface } from './derive.js';
import type { DeriveTuiSurfaceOptions } from './derive.js';
import type {
  TuiAdapter,
  TuiAdapterMountOptions,
  TuiAdapterSession,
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
  actions: readonly { readonly trail: AnyTrail }[]
): Pick<AnyTrail, 'resources'> => ({
  resources: [...new Set(actions.flatMap((action) => action.trail.resources))],
});

/** Open an adapter and own its resource, signal, run, and teardown lifecycle. */
export const runTui = async (
  adapter: TuiAdapter,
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
    collectSurfaceResources(initial.value.actions),
    context,
    options.resources,
    options.configValues
  );
  if (resources.isErr()) {
    return resources;
  }

  const rendered = deriveTuiSurface(graph, {
    ...options,
    context: resources.value.ctx,
  });
  if (rendered.isErr()) {
    await resources.value.drain();
    return rendered;
  }

  let session: TuiAdapterSession | undefined;
  let cleanup: Promise<Result<void, Error>> | undefined;
  let removeSignals = noOp;
  const teardown = (reason: ShutdownReason): Promise<Result<void, Error>> => {
    cleanup ??= (async () => {
      const failures: Error[] = [];
      removeSignals();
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
    session = await adapter.mount(rendered.value, options.io);
    removeSignals = installSignalHandlers((reason) => {
      void teardown(reason);
    }, options.handleSignals !== false);
    await session.run();
    return await teardown('normal');
  } catch (error: unknown) {
    const cleaned = await teardown('normal');
    return cleaned.isErr()
      ? cleaned
      : Result.err(toInternalError('TUI adapter failed', error));
  }
};
