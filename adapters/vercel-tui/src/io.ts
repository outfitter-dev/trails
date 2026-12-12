import type { TerminalInput, TerminalOutput } from 'tui';
import type { TuiInput, TuiOutput } from '@ontrails/tui';

const encoder = new TextEncoder();
const nextTurn = async (): Promise<void> => {
  await Bun.sleep(0);
};
const createDeferred = () => Promise.withResolvers<null>();
type Deferred = ReturnType<typeof createDeferred>;

export interface InputBridge {
  readonly failure: Promise<Error>;
  readonly input: TerminalInput;
  readonly stop: () => void;
}

export interface OutputBridge {
  readonly drain: () => Promise<void>;
  readonly output: TerminalOutput;
}

/** Adapt the shared pull-based headless input port to tui's stream-shaped terminal input. */
export const createInputBridge = (source: TuiInput): InputBridge => {
  const listeners = new Set<(chunk: Uint8Array) => void>();
  const failure = Promise.withResolvers<Error>();
  let running = false;
  let stopped = false;

  const pump = async (): Promise<void> => {
    if (running || stopped) {
      return;
    }
    running = true;
    try {
      for (;;) {
        if (stopped || listeners.size === 0) {
          return;
        }
        const chunk = await source.read();
        if (chunk === null || stopped) {
          return;
        }
        const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
        for (const listener of listeners) {
          listener(bytes);
        }
        await nextTurn();
      }
    } catch (error: unknown) {
      stopped = true;
      listeners.clear();
      failure.resolve(
        error instanceof Error ? error : new Error(String(error))
      );
    } finally {
      running = false;
    }
  };

  const input: TerminalInput = {
    isTTY: false,
    off: (_event, listener) => {
      listeners.delete(listener);
    },
    on: (_event, listener) => {
      listeners.add(listener);
    },
    pause: () => {
      // tui removes its data listener before pausing this pull bridge.
    },
    removeListener: (_event, listener) => {
      listeners.delete(listener);
    },
    resume: () => {
      void pump();
    },
  };

  return {
    failure: failure.promise,
    input,
    stop: () => {
      stopped = true;
      listeners.clear();
    },
  };
};

/** Adapt the shared headless output port to tui's terminal output and retain async writes for teardown. */
export const createOutputBridge = (sink: TuiOutput): OutputBridge => {
  const pending: {
    readonly chunk: string | Uint8Array;
    readonly completion: Deferred;
  }[] = [];
  let firstFailure: Error | undefined;
  let idle: Deferred | undefined;
  let running = false;
  const writeNext = async (entry: (typeof pending)[number]): Promise<void> => {
    try {
      const write = sink.write(entry.chunk);
      if (write !== undefined) {
        await write;
      }
    } catch (error: unknown) {
      firstFailure ??=
        error instanceof Error ? error : new Error(String(error));
    } finally {
      entry.completion.resolve(null);
    }
  };
  const pump = async (): Promise<void> => {
    try {
      for (;;) {
        const entry = pending.shift();
        if (entry === undefined) {
          return;
        }
        await writeNext(entry);
      }
    } finally {
      running = false;
      idle?.resolve(null);
      idle = undefined;
    }
  };
  const start = (): void => {
    if (running) {
      return;
    }
    running = true;
    idle = createDeferred();
    void pump();
  };
  const waitForIdle = async (): Promise<void> => {
    const current = idle;
    if (current === undefined) {
      return;
    }
    await current.promise;
    await waitForIdle();
  };
  const output: TerminalOutput = {
    columns: 80,
    isTTY: true,
    rows: 24,
    write: (chunk) => {
      const completion = createDeferred();
      pending.push({ chunk, completion });
      start();
      return completion.promise;
    },
  };
  return {
    drain: async () => {
      await waitForIdle();
      if (firstFailure !== undefined) {
        throw new Error(firstFailure.message, { cause: firstFailure });
      }
    },
    output,
  };
};
