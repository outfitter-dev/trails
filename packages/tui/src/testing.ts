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

export type TuiAdapterConformanceAdapter = TuiAdapter;

export interface TuiAdapterConformanceCase {
  readonly check: (adapter: TuiAdapterConformanceAdapter) => Promise<void>;
  readonly name: string;
}

export interface InMemoryTuiAdapter extends TuiAdapter<unknown, string> {
  readonly events: string[];
  readonly mounted: () => TuiSurface | undefined;
}

/** Create a deterministic adapter for conformance and consumer tests. */
export const createInMemoryTuiAdapter = (): InMemoryTuiAdapter => {
  const events: string[] = [];
  let surface: TuiSurface | undefined;
  return {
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
  const observing: TuiAdapter = {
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
  const observing: TuiAdapter = {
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
  const graph = topo('tui-headless', { echo });
  const rendered = await import('./derive.js').then(({ deriveTuiSurface }) =>
    deriveTuiSurface(graph)
  );
  expect(rendered.isOk()).toBe(true);
  if (rendered.isErr()) {
    return;
  }
  const session = await adapter.mount(rendered.value, {
    input: { read: async () => null },
    output: {
      write: (chunk) => {
        writes.push(chunk);
      },
    },
  });
  await session.agent?.act('inspect');
  await session.agent?.inspect();
  await session.stop('normal');
  await session.unmount();
};

export const createTuiAdapterConformanceCases =
  (): readonly TuiAdapterConformanceCase[] => [
    { check: lifecycleCase, name: 'runs and tears down cleanly' },
    { check: invocationCase, name: 'mounts typed derived trail actions' },
    {
      check: headlessAgentCase,
      name: 'accepts headless I/O and optional agent inspection hooks',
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
