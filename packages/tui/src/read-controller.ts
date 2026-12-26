import type { Result } from '@ontrails/core';

/** Observable state for a reactive TUI read. */
export interface TuiReadSnapshot<T> {
  readonly data?: T | undefined;
  readonly error?: Error | undefined;
  readonly stale: boolean;
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
}

/** A transport-neutral read source: poll `load`, consume `stream`, or both. */
export interface TuiReadSource<T> {
  readonly load: (abortSignal: AbortSignal) => T | Promise<T>;
  readonly pollIntervalMs?: number | undefined;
  readonly stream?:
    | ((abortSignal: AbortSignal) => AsyncIterable<T>)
    | undefined;
}

/** Callback a TUI read controller calls after each state change. */
export interface TuiReadControllerOptions {
  readonly invalidate: () => void;
}

/** Polling, streaming and redraw options for `createTuiTrailReadController`. */
export interface TuiTrailReadControllerOptions<
  T,
> extends TuiReadControllerOptions {
  readonly pollIntervalMs?: number | undefined;
  readonly stream?:
    | ((abortSignal: AbortSignal) => AsyncIterable<T>)
    | undefined;
}

/** Starts, stops and refreshes a TUI read and returns its latest state. */
export interface TuiReadController<T> {
  readonly refresh: () => Promise<void>;
  readonly snapshot: () => TuiReadSnapshot<T>;
  readonly start: () => void;
  readonly stop: () => void;
}

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

const aborted = Symbol('aborted');

const closeIterator = async <T>(iterator: AsyncIterator<T>): Promise<void> => {
  try {
    await iterator.return?.();
  } catch {
    // Stream teardown is best-effort after its abort signal has fired.
  }
};

const awaitOrAbort = async <T>(
  promise: Promise<T>,
  abortSignal: AbortSignal
): Promise<T | typeof aborted> => {
  if (abortSignal.aborted) {
    return aborted;
  }
  const gate = Promise.withResolvers<typeof aborted>();
  const onAbort = (): void => gate.resolve(aborted);
  abortSignal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([promise, gate.promise]);
  } finally {
    abortSignal.removeEventListener('abort', onAbort);
  }
};

const wait = async (
  milliseconds: number,
  abortSignal: AbortSignal
): Promise<void> => {
  const timer = Promise.withResolvers<null>();
  const timeout = setTimeout(() => timer.resolve(null), milliseconds);
  try {
    await awaitOrAbort(timer.promise, abortSignal);
  } finally {
    clearTimeout(timeout);
  }
};

/** Bind polling or an async event stream to view invalidation and stale/error state. */
export const createTuiReadController = <T>(
  source: TuiReadSource<T>,
  options: TuiReadControllerOptions
): TuiReadController<T> => {
  let state: TuiReadSnapshot<T> = { stale: true, status: 'idle' };
  let controller: AbortController | undefined;
  let iterator: AsyncIterator<T> | undefined;
  let generation = 0;
  let revision = 0;

  const update = (next: TuiReadSnapshot<T>): void => {
    state = next;
    options.invalidate();
  };

  const refresh = async (): Promise<void> => {
    const active = controller;
    if (active === undefined || active.signal.aborted) {
      return;
    }
    const currentGeneration = generation;
    revision += 1;
    const currentRevision = revision;
    update({
      ...state,
      error: undefined,
      stale: state.data !== undefined,
      status: 'loading',
    });
    try {
      const value = await source.load(active.signal);
      if (
        currentGeneration === generation &&
        currentRevision === revision &&
        !active.signal.aborted
      ) {
        update({ data: value, stale: false, status: 'ready' });
      }
    } catch (error: unknown) {
      if (
        currentGeneration === generation &&
        currentRevision === revision &&
        !active.signal.aborted
      ) {
        update({
          ...state,
          error: toError(error),
          stale: true,
          status: 'error',
        });
      }
    }
  };

  const poll = async (abortSignal: AbortSignal): Promise<void> => {
    const interval = source.pollIntervalMs;
    if (interval === undefined) {
      return;
    }
    while (!abortSignal.aborted) {
      await wait(Math.max(0, interval), abortSignal);
      if (!abortSignal.aborted) {
        await refresh();
      }
    }
  };

  const consume = async (abortSignal: AbortSignal): Promise<void> => {
    if (source.stream === undefined) {
      return;
    }
    const currentGeneration = generation;
    try {
      iterator = source.stream(abortSignal)[Symbol.asyncIterator]();
      while (!abortSignal.aborted) {
        const next = await awaitOrAbort(iterator.next(), abortSignal);
        if (
          currentGeneration !== generation ||
          abortSignal.aborted ||
          next === aborted ||
          next.done
        ) {
          return;
        }
        revision += 1;
        update({ data: next.value, stale: false, status: 'ready' });
      }
    } catch (error: unknown) {
      if (currentGeneration === generation && !abortSignal.aborted) {
        revision += 1;
        update({
          ...state,
          error: toError(error),
          stale: true,
          status: 'error',
        });
      }
    }
  };

  const start = (): void => {
    if (controller !== undefined && !controller.signal.aborted) {
      return;
    }
    controller = new AbortController();
    generation += 1;
    void refresh();
    void poll(controller.signal);
    void consume(controller.signal);
  };

  const stop = (): void => {
    generation += 1;
    controller?.abort();
    const activeIterator = iterator;
    iterator = undefined;
    if (activeIterator?.return !== undefined) {
      void closeIterator(activeIterator);
    }
    controller = undefined;
    update({ ...state, stale: true, status: 'idle' });
  };

  return { refresh, snapshot: () => state, start, stop };
};

/** Bind a derived read-trail action directly to reactive controller state. */
export const createTuiTrailReadController = <I, O>(
  action: {
    readonly invoke: (
      input: I,
      options: { readonly abortSignal: AbortSignal }
    ) => Promise<Result<O, Error>>;
  },
  input: I,
  options: TuiTrailReadControllerOptions<O>
): TuiReadController<O> =>
  createTuiReadController(
    {
      load: async (abortSignal) => {
        const result = await action.invoke(input, { abortSignal });
        if (result.isErr()) {
          throw result.error;
        }
        return result.value;
      },
      ...(options.pollIntervalMs === undefined
        ? {}
        : { pollIntervalMs: options.pollIntervalMs }),
      ...(options.stream === undefined ? {} : { stream: options.stream }),
    },
    options
  );
