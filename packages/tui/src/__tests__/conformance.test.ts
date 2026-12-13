import { expect, test } from 'bun:test';

import {
  createInMemoryTuiAdapter,
  createTuiAdapterConformanceCases,
  runConformance,
} from '../testing.js';
import type { TuiAdapterConformanceAdapter } from '../testing.js';

runConformance(createInMemoryTuiAdapter());

test('adapter conformance rejects a no-op implementation', async () => {
  const noop: TuiAdapterConformanceAdapter = {
    conformance: {
      headless: {
        input: 'headless-input',
        ready: () => {},
        verify: () => {},
      },
    },
    mount: () => ({
      invalidate: () => {},
      runLoop: async () => {},
      stop: () => {},
      unmount: () => {},
    }),
    name: 'noop',
  };

  const results = await Promise.allSettled(
    createTuiAdapterConformanceCases().map(({ check }) => check(noop))
  );
  expect(results.some(({ status }) => status === 'rejected')).toBe(true);
});

test('every case drives an interactive renderer that only exits on stop', async () => {
  const events: string[] = [];
  const adapter: TuiAdapterConformanceAdapter = {
    conformance: {
      headless: {
        input: 'headless-input',
        ready: async ({ inputRead, outputWritten }) => {
          await Promise.all([inputRead, outputWritten]);
          events.push('ready');
        },
        verify: ({ output }) => {
          expect(output).toEqual(['headless-input']);
        },
      },
    },
    mount: (_surface, options) => {
      const { input, output } = options ?? {};
      if (!input || !output) {
        throw new Error('Interactive conformance requires headless I/O');
      }
      const stopped = Promise.withResolvers<null>();
      return {
        invalidate: () => {},
        runLoop: async () => {
          const chunk = await input.read();
          if (chunk !== null) {
            await output.write(chunk);
          }
          await stopped.promise;
          events.push('exit');
        },
        stop: () => {
          events.push('stop');
          stopped.resolve(null);
        },
        unmount: () => {
          events.push('unmount');
        },
      };
    },
    name: 'headless-no-agent',
  };

  for (const { check } of createTuiAdapterConformanceCases()) {
    await check(adapter);
  }
  const cycle = ['ready', 'stop', 'exit', 'unmount'];
  expect(events).toEqual([...cycle, ...cycle, ...cycle]);
});

test('agent conformance passes structured actions without string coercion', async () => {
  interface Snapshot {
    readonly selected: string | null;
  }
  interface SelectAction {
    readonly id: string;
    readonly type: 'select';
  }
  const adapter: TuiAdapterConformanceAdapter<Snapshot, SelectAction> = {
    conformance: {
      agent: {
        action: { id: 'echo', type: 'select' },
        verify: ({ after, before, output }) => {
          expect(before).toEqual({ selected: null });
          expect(after).toEqual({ selected: 'echo' });
          expect(output).toContain('{"id":"echo","type":"select"}');
        },
      },
      headless: {
        input: 'structured-input',
        ready: async ({ inputRead, outputWritten }) => {
          await Promise.all([inputRead, outputWritten]);
        },
        verify: ({ output }) => {
          expect(output).toContain('structured-input');
        },
      },
    },
    mount: (_surface, options) => {
      let selected: string | null = null;
      return {
        agent: {
          act: async (action) => {
            selected = action.id;
            await options?.output?.write(JSON.stringify(action));
          },
          inspect: () => ({ selected }),
        },
        invalidate: () => {},
        runLoop: async () => {
          const input = await options?.input?.read();
          if (input !== undefined && input !== null) {
            await options?.output?.write(input);
          }
        },
        stop: () => {},
        unmount: () => {},
      };
    },
    name: 'structured-agent',
  };

  for (const { check } of createTuiAdapterConformanceCases<
    Snapshot,
    SelectAction
  >()) {
    await check(adapter);
  }
});
