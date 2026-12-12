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

export interface TuiHeadlessConformanceObservation {
  readonly inputReads: number;
  readonly output: readonly (string | Uint8Array)[];
}

export interface TuiAgentConformanceObservation<TSnapshot> {
  readonly after: TSnapshot;
  readonly before: TSnapshot;
  readonly output: readonly (string | Uint8Array)[];
}

export interface TuiHeadlessConformanceReady<TSnapshot, TAction> {
  readonly inputRead: Promise<null>;
  readonly outputWritten: Promise<null>;
  readonly session: TuiAdapterSession<TSnapshot, TAction>;
}

/** Adapter-owned sentinels and assertions for its renderer-neutral test lanes. */
export interface TuiAdapterConformanceDriver<TSnapshot, TAction> {
  readonly agent?:
    | {
        readonly action: TAction;
        readonly verify: (
          observation: TuiAgentConformanceObservation<TSnapshot>
        ) => void | Promise<void>;
      }
    | undefined;
  readonly headless: {
    readonly input: string | Uint8Array;
    readonly ready: (
      observation: TuiHeadlessConformanceReady<TSnapshot, TAction>
    ) => void | Promise<void>;
    readonly verify: (
      observation: TuiHeadlessConformanceObservation
    ) => void | Promise<void>;
  };
}

/** A TUI adapter with the driver required to exercise headless and optional agent capabilities. */
export interface TuiAdapterConformanceAdapter<
  TSnapshot = unknown,
  TAction = never,
> extends TuiAdapter<TSnapshot, TAction> {
  readonly conformance: TuiAdapterConformanceDriver<TSnapshot, TAction>;
}

export interface TuiAdapterConformanceCase<TSnapshot, TAction> {
  readonly check: (
    adapter: TuiAdapterConformanceAdapter<TSnapshot, TAction>
  ) => Promise<void>;
  readonly name: string;
}

export interface InMemoryTuiAdapter extends TuiAdapterConformanceAdapter<
  { readonly actionIds: readonly string[] },
  string
> {
  readonly events: string[];
  readonly mounted: () => TuiSurface | undefined;
}

/** Create a deterministic adapter for conformance and consumer tests. */
export const createInMemoryTuiAdapter = (): InMemoryTuiAdapter => {
  const events: string[] = [];
  let surface: TuiSurface | undefined;
  return {
    conformance: {
      agent: {
        action: 'inspect',
        verify: ({ after, before, output }) => {
          expect(before).toEqual({ actionIds: ['echo'] });
          expect(after).toEqual(before);
          expect(output).toContain('inspect');
        },
      },
      headless: {
        input: 'headless-input',
        ready: async ({ inputRead, outputWritten }) => {
          await Promise.all([inputRead, outputWritten]);
        },
        verify: ({ inputReads, output }) => {
          expect(inputReads).toBeGreaterThan(0);
          expect(output).toContain('headless-input');
        },
      },
    },
    events,
    mount: (
      nextSurface: TuiSurface,
      options?: TuiAdapterMountOptions
    ): TuiAdapterSession<{ readonly actionIds: readonly string[] }, string> => {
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
        runLoop: async () => {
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

const lifecycleCase = async <TSnapshot, TAction>(
  adapter: TuiAdapterConformanceAdapter<TSnapshot, TAction>
): Promise<void> => {
  const events: string[] = [];
  const observing: TuiAdapter<TSnapshot, TAction> = {
    mount: async (surface, options) => {
      events.push('mount');
      const session = await adapter.mount(surface, options);
      return {
        agent: session.agent,
        invalidate: session.invalidate,
        runLoop: async () => {
          events.push('run');
          await session.runLoop();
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

const invocationCase = async <TSnapshot, TAction>(
  adapter: TuiAdapterConformanceAdapter<TSnapshot, TAction>
): Promise<void> => {
  let invocation:
    | Awaited<ReturnType<TuiSurface['actions'][number]['invoke']>>
    | undefined;
  const observing: TuiAdapter<TSnapshot, TAction> = {
    mount: async (surface, options) => {
      const session = await adapter.mount(surface, options);
      return {
        agent: session.agent,
        invalidate: session.invalidate,
        runLoop: async () => {
          invocation = await surface.actions[0]?.invoke({ message: 'hello' });
          await session.runLoop();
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

interface MountedConformanceSession<
  TSnapshot,
  TAction,
> extends TuiHeadlessConformanceObservation {
  readonly session: TuiAdapterSession<TSnapshot, TAction>;
}

const withMountedHeadlessSession = async <TSnapshot, TAction>(
  adapter: TuiAdapterConformanceAdapter<TSnapshot, TAction>,
  check: (
    mounted: MountedConformanceSession<TSnapshot, TAction>
  ) => void | Promise<void>
): Promise<void> => {
  const writes: (string | Uint8Array)[] = [];
  let inputReads = 0;
  const inputRead = Promise.withResolvers<null>();
  const outputWritten = Promise.withResolvers<null>();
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
        inputRead.resolve(null);
        return inputReads === 1 ? adapter.conformance.headless.input : null;
      },
    },
    output: {
      write: (chunk) => {
        writes.push(chunk);
        outputWritten.resolve(null);
      },
    },
  });
  const running = (async (): Promise<Error | undefined> => {
    try {
      await session.runLoop();
      return undefined;
    } catch (error: unknown) {
      return toError(error);
    }
  })();
  let caseError: Error | undefined;
  try {
    await adapter.conformance.headless.ready({
      inputRead: inputRead.promise,
      outputWritten: outputWritten.promise,
      session,
    });
    await check({ inputReads, output: writes, session });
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

const headlessCase = async <TSnapshot, TAction>(
  adapter: TuiAdapterConformanceAdapter<TSnapshot, TAction>
): Promise<void> => {
  await withMountedHeadlessSession(adapter, async (mounted) => {
    expect(mounted.inputReads).toBeGreaterThan(0);
    expect(mounted.output.length).toBeGreaterThan(0);
    if (
      mounted.session.agent !== undefined &&
      adapter.conformance.agent === undefined
    ) {
      throw new Error(
        'Adapter sessions with agent hooks must provide an agent conformance driver'
      );
    }
    await adapter.conformance.headless.verify(mounted);
  });
};

const agentCase = async <TSnapshot, TAction>(
  adapter: TuiAdapterConformanceAdapter<TSnapshot, TAction>
): Promise<void> => {
  const agentDriver = adapter.conformance.agent;
  if (agentDriver === undefined) {
    return;
  }
  await withMountedHeadlessSession(adapter, async ({ output, session }) => {
    expect(session.agent).toBeDefined();
    if (session.agent === undefined) {
      throw new Error('Advertised agent hooks are missing from the session');
    }
    const before = await session.agent.inspect();
    await session.agent.act(agentDriver.action);
    const after = await session.agent.inspect();
    await agentDriver.verify({ after, before, output });
  });
};

export const createTuiAdapterConformanceCases = <
  TSnapshot = unknown,
  TAction = never,
>(): readonly TuiAdapterConformanceCase<TSnapshot, TAction>[] => [
  { check: lifecycleCase, name: 'runs and tears down cleanly' },
  { check: invocationCase, name: 'mounts typed derived trail actions' },
  {
    check: headlessCase,
    name: 'runs through headless input and output ports',
  },
  {
    check: agentCase,
    name: 'exercises advertised agent inspection hooks',
  },
];

export const runConformance = <TSnapshot, TAction>(
  adapter: TuiAdapterConformanceAdapter<TSnapshot, TAction>,
  cases: readonly TuiAdapterConformanceCase<
    TSnapshot,
    TAction
  >[] = createTuiAdapterConformanceCases<TSnapshot, TAction>()
): void => {
  describe(`${adapter.name} TUI adapter conformance`, () => {
    for (const conformanceCase of cases) {
      test(conformanceCase.name, async () => {
        await conformanceCase.check(adapter);
      });
    }
  });
};
