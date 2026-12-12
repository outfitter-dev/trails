import { describe, expect, test } from 'bun:test';

import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { runTui } from './runtime.js';
import type {
  TuiAdapter,
  TuiAdapterMountOptions,
  TuiAdapterSession,
  TuiSurface,
} from './types.js';

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

export interface TuiAdapterConformanceObservation {
  readonly after: unknown;
  readonly before: unknown;
  readonly output: readonly (string | Uint8Array)[];
}

/** Adapter-owned sentinels and assertions for its renderer-neutral test lane. */
export interface TuiAdapterConformanceDriver {
  readonly action: string;
  readonly input: string | Uint8Array;
  readonly verify: (
    observation: TuiAdapterConformanceObservation
  ) => void | Promise<void>;
}

/** A TUI adapter with the driver required to exercise optional headless hooks. */
export interface TuiAdapterConformanceAdapter extends TuiAdapter<
  unknown,
  string
> {
  readonly conformance: TuiAdapterConformanceDriver;
}

export interface TuiAdapterConformanceCase {
  readonly check: (adapter: TuiAdapterConformanceAdapter) => Promise<void>;
  readonly name: string;
}

export interface InMemoryTuiAdapter extends TuiAdapterConformanceAdapter {
  readonly events: string[];
  readonly mounted: () => TuiSurface | undefined;
}

/** Create a deterministic adapter for conformance and consumer tests. */
export const createInMemoryTuiAdapter = (): InMemoryTuiAdapter => {
  const events: string[] = [];
  let surface: TuiSurface | undefined;
  return {
    conformance: {
      action: 'inspect',
      input: 'headless-input',
      verify: ({ after, before, output }) => {
        expect(before).toEqual({ actionIds: ['echo'] });
        expect(after).toEqual(before);
        expect(output).toEqual(['headless-input', 'inspect']);
      },
    },
    events,
    mount: (
      nextSurface: TuiSurface,
      options?: TuiAdapterMountOptions
    ): TuiAdapterSession<unknown, string> => {
      surface = nextSurface;
      events.push('mount');
      return {
        agent: {
          act: async (action) => {
            await options?.output?.write(action);
          },
          inspect: () => ({
            actionIds: nextSurface.actions.map(({ id }) => id),
          }),
        },
        invalidate: () => {
          events.push('invalidate');
        },
        run: async () => {
          events.push('run');
          const chunk = await options?.input?.read();
          if (chunk !== undefined && chunk !== null) {
            await options?.output?.write(chunk);
          }
        },
        stop: (reason) => {
          events.push(`stop:${reason ?? 'normal'}`);
        },
        unmount: () => {
          events.push('unmount');
        },
      };
    },
    mounted: () => surface,
    name: 'in-memory',
  };
};

const echo = trail('echo', {
  implementation: (input) => Result.ok({ message: input.message }),
  input: z.object({ message: z.string() }),
  intent: 'read',
  output: z.object({ message: z.string() }),
});

const lifecycleCase = async (
  adapter: TuiAdapterConformanceAdapter
): Promise<void> => {
  const events: string[] = [];
  const observing: TuiAdapter<unknown, string> = {
    mount: async (surface, options) => {
      events.push('mount');
      const session = await adapter.mount(surface, options);
      return {
        agent: session.agent,
        invalidate: session.invalidate,
        run: async () => {
          events.push('run');
          await session.run();
        },
        stop: async (reason) => {
          events.push('stop');
          await session.stop(reason);
        },
        unmount: async () => {
          events.push('unmount');
          await session.unmount();
        },
      };
    },
    name: `${adapter.name}-lifecycle-observer`,
  };
  const result = await runTui(observing, topo('tui-conformance', { echo }), {
    handleSignals: false,
  });
  expect(result.isOk()).toBe(true);
  expect(events).toEqual(['mount', 'run', 'stop', 'unmount']);
};

const invocationCase = async (
  adapter: TuiAdapterConformanceAdapter
): Promise<void> => {
  let invocation:
    | Awaited<ReturnType<TuiSurface['actions'][number]['invoke']>>
    | undefined;
  const observing: TuiAdapter<unknown, string> = {
    mount: async (surface, options) => {
      const session = await adapter.mount(surface, options);
      return {
        agent: session.agent,
        invalidate: session.invalidate,
        run: async () => {
          invocation = await surface.actions[0]?.invoke({ message: 'hello' });
          await session.run();
        },
        stop: session.stop,
        unmount: session.unmount,
      };
    },
    name: `${adapter.name}-observing`,
  };
  const result = await runTui(observing, topo('tui-invocation', { echo }), {
    handleSignals: false,
  });
  expect(result.isOk()).toBe(true);
  expect(invocation).toEqual(Result.ok({ message: 'hello' }));
};

const headlessAgentCase = async (
  adapter: TuiAdapterConformanceAdapter
): Promise<void> => {
  const writes: (string | Uint8Array)[] = [];
  let inputReads = 0;
  const graph = topo('tui-headless', { echo });
  const rendered = await import('./derive.js').then(({ deriveTuiSurface }) =>
    deriveTuiSurface(graph)
  );
  expect(rendered.isOk()).toBe(true);
  if (rendered.isErr()) {
    return;
  }
  const session = await adapter.mount(rendered.value, {
    input: {
      read: async () => {
        inputReads += 1;
        return inputReads === 1 ? adapter.conformance.input : null;
      },
    },
    output: {
      write: (chunk) => {
        writes.push(chunk);
      },
    },
  });
  const running = (async (): Promise<Error | undefined> => {
    try {
      await session.run();
      return undefined;
    } catch (error: unknown) {
      return toError(error);
    }
  })();
  let caseError: Error | undefined;
  try {
    await Bun.sleep(0);
    expect(inputReads).toBeGreaterThan(0);
    expect(writes.length).toBeGreaterThan(0);
    expect(session.agent).toBeDefined();
    if (session.agent === undefined) {
      throw new Error('Conformance driver requires advertised agent hooks');
    }
    const before = await session.agent.inspect();
    await session.agent.act(adapter.conformance.action);
    const after = await session.agent.inspect();
    await adapter.conformance.verify({ after, before, output: writes });
  } catch (error: unknown) {
    caseError = toError(error);
  }
  let runError: Error | undefined;
  try {
    await session.stop('normal');
    runError = await running;
  } finally {
    await session.unmount();
  }
  if (caseError !== undefined) {
    throw new Error('TUI adapter conformance failed', { cause: caseError });
  }
  if (runError !== undefined) {
    throw new Error('TUI adapter run failed during conformance', {
      cause: runError,
    });
  }
};

export const createTuiAdapterConformanceCases =
  (): readonly TuiAdapterConformanceCase[] => [
    { check: lifecycleCase, name: 'runs and tears down cleanly' },
    { check: invocationCase, name: 'mounts typed derived trail actions' },
    {
      check: headlessAgentCase,
      name: 'runs headless I/O and advertised agent inspection hooks',
    },
  ];

export const runConformance = (
  adapter: TuiAdapterConformanceAdapter,
  cases: readonly TuiAdapterConformanceCase[] = createTuiAdapterConformanceCases()
): void => {
  describe(`${adapter.name} TUI adapter conformance`, () => {
    for (const conformanceCase of cases) {
      test(conformanceCase.name, async () => {
        await conformanceCase.check(adapter);
      });
    }
  });
};
