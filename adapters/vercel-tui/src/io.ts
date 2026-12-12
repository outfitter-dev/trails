import type { TerminalInput, TerminalOutput } from 'tui';
import type { TuiInput, TuiOutput } from '@ontrails/tui';

const encoder = new TextEncoder();
const nextTurn = async (): Promise<void> => {
  await Bun.sleep(0);
};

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
  const pending = new Set<Promise<void>>();
  let writeFailure: unknown;
  const track = async (write: Promise<void>): Promise<void> => {
    try {
      await write;
    } catch (error: unknown) {
      writeFailure ??= error;
    } finally {
      pending.delete(write);
    }
  };
  const output: TerminalOutput = {
    columns: 80,
    isTTY: true,
    rows: 24,
    write: (chunk) => {
      const write = Promise.resolve(sink.write(chunk));
      pending.add(write);
      void track(write);
      return write;
    },
  };
  return {
    drain: async () => {
      await Promise.allSettled(pending);
      pending.clear();
      if (writeFailure !== undefined) {
        throw writeFailure instanceof Error
          ? writeFailure
          : new Error(String(writeFailure));
      }
    },
    output,
  };
};
