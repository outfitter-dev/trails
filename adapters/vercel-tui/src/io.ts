import type { TerminalInput, TerminalOutput } from 'tui';
import type { TuiInput, TuiOutput } from '@ontrails/tui';

const encoder = new TextEncoder();
const nextTurn = async (): Promise<void> => {
  await Bun.sleep(0);
};

export interface InputBridge {
  /** A null result means the input ended cleanly. */
  readonly ended: Promise<Error | null>;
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
  const ended = Promise.withResolvers<Error | null>();
  let running = false;
  let stopped = false;

  const stop = (): void => {
    stopped = true;
    listeners.clear();
  };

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
        if (stopped) {
          return;
        }
        if (chunk === null) {
          stop();
          ended.resolve(null);
          return;
        }
        const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
        for (const listener of listeners) {
          listener(bytes);
        }
        await nextTurn();
      }
    } catch (error: unknown) {
      stop();
      ended.resolve(error instanceof Error ? error : new Error(String(error)));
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

  return { ended: ended.promise, input, stop };
};

/** Adapt the shared headless output port to tui's terminal output and retain async writes for teardown. */
export const createOutputBridge = (sink: TuiOutput): OutputBridge => {
  let firstFailure: Error | undefined;
  let pending: Promise<null> | undefined;
  const output: TerminalOutput = {
    columns: 80,
    isTTY: true,
    rows: 24,
    write: async (chunk) => {
      const previous = pending;
      const current = Promise.withResolvers<null>();
      pending = current.promise;
      try {
        // Keep synchronous terminals synchronous until a write needs to wait.
        if (previous !== undefined) {
          await previous;
        }
        const write = sink.write(chunk);
        if (write !== undefined) {
          await write;
        }
      } catch (error: unknown) {
        firstFailure ??=
          error instanceof Error ? error : new Error(String(error));
      } finally {
        if (pending === current.promise) {
          pending = undefined;
        }
        current.resolve(null);
      }
    },
  };
  return {
    drain: async () => {
      for (let current = pending; current !== undefined; current = pending) {
        await current;
      }
      if (firstFailure !== undefined) {
        throw new Error(firstFailure.message, { cause: firstFailure });
      }
    },
    output,
  };
};
