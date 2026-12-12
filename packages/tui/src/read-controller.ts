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
  readonly load: (signal: AbortSignal) => T | Promise<T>;
  readonly pollIntervalMs?: number | undefined;
  readonly stream?: ((signal: AbortSignal) => AsyncIterable<T>) | undefined;
}

export interface TuiReadControllerOptions {
  readonly invalidate: () => void;
}

export interface TuiTrailReadControllerOptions<
  T,
> extends TuiReadControllerOptions {
  readonly pollIntervalMs?: number | undefined;
  readonly stream?: ((signal: AbortSignal) => AsyncIterable<T>) | undefined;
}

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
  signal: AbortSignal
): Promise<T | typeof aborted> => {
  if (signal.aborted) {
    return aborted;
  }
  const gate = Promise.withResolvers<typeof aborted>();
  const onAbort = (): void => gate.resolve(aborted);
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([promise, gate.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
};

const wait = async (
  milliseconds: number,
  signal: AbortSignal
): Promise<void> => {
  const timer = Promise.withResolvers<null>();
  setTimeout(() => timer.resolve(null), milliseconds);
  await awaitOrAbort(timer.promise, signal);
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
    update({
      ...state,
      error: undefined,
      stale: state.data !== undefined,
      status: 'loading',
    });
    try {
      const value = await source.load(active.signal);
      if (currentGeneration === generation && !active.signal.aborted) {
        update({ data: value, stale: false, status: 'ready' });
      }
    } catch (error: unknown) {
      if (currentGeneration === generation && !active.signal.aborted) {
        update({
          ...state,
          error: toError(error),
          stale: true,
          status: 'error',
        });
      }
    }
  };

  const poll = async (signal: AbortSignal): Promise<void> => {
    const interval = source.pollIntervalMs;
    if (interval === undefined) {
      return;
    }
    while (!signal.aborted) {
      await wait(Math.max(0, interval), signal);
      if (!signal.aborted) {
        await refresh();
      }
    }
  };

  const consume = async (signal: AbortSignal): Promise<void> => {
    if (source.stream === undefined) {
      return;
    }
    const currentGeneration = generation;
    iterator = source.stream(signal)[Symbol.asyncIterator]();
    try {
      while (!signal.aborted) {
        const next = await awaitOrAbort(iterator.next(), signal);
        if (
          currentGeneration !== generation ||
          signal.aborted ||
          next === aborted ||
          next.done
        ) {
          return;
        }
        update({ data: next.value, stale: false, status: 'ready' });
      }
    } catch (error: unknown) {
      if (currentGeneration === generation && !signal.aborted) {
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
      load: async (signal) => {
        const result = await action.invoke(input, { abortSignal: signal });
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
