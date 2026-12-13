import { describe, expect, test } from 'bun:test';

import { Result, surfaceOverlay, topo, trail } from '@ontrails/core';
import { z } from 'zod';
import { text } from 'tui';

import { starter } from '../starter.js';
import { createTuiApp, surface } from '../surface.js';

describe('Vercel TUI surface', () => {
  test('the registered starter renders overlay labels and quits on q', async () => {
    const read = trail('gear.read', {
      implementation: () => Result.ok([]),
      input: z.object({}),
    });
    const input = ['q'];
    const chunks: string[] = [];
    const result = await starter(topo('gear', { read }), {
      io: {
        input: { read: async () => input.shift() ?? null },
        output: {
          write: (chunk) => {
            chunks.push(
              typeof chunk === 'string'
                ? chunk
                : new TextDecoder().decode(chunk)
            );
          },
        },
      },
      overlays: [
        surfaceOverlay({ tui: { 'gear.read': { label: 'Inventory' } } }),
      ],
    });
    expect(result.isOk()).toBe(true);
    expect(chunks.join('')).toContain('Inventory');
  });

  test('forwards authored palette metadata through the managed host', async () => {
    const list = trail('gear.list', {
      implementation: () => Result.ok([]),
      input: z.object({}),
      intent: 'read',
    });
    const labels = new Set<string>();
    const result = await surface(topo('gear', { list }), {
      io: {
        input: { read: () => Promise.resolve(null) },
        output: { write: () => {} },
      },
      overlays: [
        surfaceOverlay({ tui: { 'gear.list': { label: 'Browse gear' } } }),
      ],
      view: (_frame, { palette, stop }) => {
        for (const entry of palette) {
          labels.add(entry.label);
        }
        stop();
      },
    });
    expect(result.isOk()).toBe(true);
    expect([...labels]).toEqual(['Browse gear']);
  });
  test('createTuiApp forwards renderer options and exposes managed bindings', async () => {
    const graph = topo('adapter', {});
    const writes: (string | Uint8Array)[] = [];
    let read = false;
    let sawMouse = false;
    let sawPalette = false;
    let sawSurfaceHelpers = false;
    const adapter = createTuiApp(graph, {
      keys: (key, _frame, bindings) => {
        if (key.text !== 'q') {
          return false;
        }
        sawPalette = bindings.palette.length === 0;
        bindings.stop();
        return true;
      },
      mouse: true,
      view: (frame, bindings) => {
        sawMouse = frame.mouse;
        sawSurfaceHelpers =
          bindings.actions.size === 0 &&
          bindings.formatOsc7501({ state: 'idle' }).includes(']7501;') &&
          bindings.formatOsc7577Clear({
            pid: 1,
            timeSeconds: 1,
            token: 'dummy-token-replace-me',
          }).emitted &&
          typeof bindings.createReadController === 'function' &&
          typeof bindings.createTrailReadController === 'function';
        text(frame, 0, 0, 'Trails');
      },
    });
    const rendered = await import('@ontrails/tui').then(
      ({ deriveTuiSurface }) => deriveTuiSurface(graph).unwrap()
    );
    const session = await adapter.mount(rendered, {
      input: {
        read: () => {
          if (read) {
            return Promise.resolve(null);
          }
          read = true;
          return Promise.resolve('q');
        },
      },
      output: {
        write: (chunk) => {
          writes.push(chunk);
        },
      },
    });

    await session.runLoop();
    expect(await session.agent?.inspect()).toMatchObject({
      components: [],
    });
    await session.stop('normal');
    await session.unmount();
    await session.unmount();

    expect(sawMouse).toBe(true);
    expect(sawPalette).toBe(true);
    expect(sawSurfaceHelpers).toBe(true);
    expect(writes.length).toBeGreaterThan(0);
    expect(() => session.agent?.inspect()).toThrow('agent hooks are unmounted');
    expect(() => session.agent?.act({ steps: [] })).toThrow(
      'agent hooks are unmounted'
    );
  });

  test('surface runs and tears down through the shared managed lifecycle', async () => {
    const graph = topo('managed', {});
    const writes: (string | Uint8Array)[] = [];
    let reads = 0;
    const result = await surface(graph, {
      io: {
        input: {
          read: () => {
            reads += 1;
            return Promise.resolve(reads === 1 ? 'q' : null);
          },
        },
        output: {
          write: (chunk) => {
            writes.push(chunk);
          },
        },
      },
      keys: (key, _frame, bindings) => {
        if (key.text !== 'q') {
          return false;
        }
        bindings.stop();
        return true;
      },
      view: (frame) => text(frame, 0, 0, 'managed'),
    });

    expect(result.isOk()).toBe(true);
    expect(reads).toBeGreaterThan(0);
    expect(writes.length).toBeGreaterThan(0);
  });

  test.each(['', 'x'])(
    'headless input ending after "%s" closes the managed surface',
    async (typed) => {
      const input = [...typed];
      const keys: string[] = [];
      let stop: (() => void) | undefined;
      let timedOut = false;
      const fallback = setTimeout(() => {
        timedOut = true;
        stop?.();
      }, 1000);
      try {
        const result = await surface(topo('eof', {}), {
          io: {
            input: { read: async () => input.shift() ?? null },
            output: { write: () => {} },
          },
          keys: (key) => {
            keys.push(key.text);
            return true;
          },
          view: (_frame, bindings) => {
            ({ stop } = bindings);
          },
        });
        expect(timedOut).toBe(false);
        expect(result.isOk()).toBe(true);
        expect(keys).toEqual([...typed]);
      } finally {
        clearTimeout(fallback);
      }
    }
  );

  test('a self-stopping view does not recurse during its final redraw', async () => {
    let draws = 0;
    const result = await surface(topo('self-stop', {}), {
      io: {
        input: { read: () => Promise.resolve(null) },
        output: { write: () => {} },
      },
      view: (_frame, bindings) => {
        draws += 1;
        bindings.stop();
      },
    });

    expect(result.isOk()).toBe(true);
    expect(draws).toBe(2);
  });

  test('headless input failures reject runLoop without an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (error: unknown): void => {
      unhandled.push(error);
    };
    process.on('unhandledRejection', onUnhandled);
    const graph = topo('input-failure', {});
    const adapter = createTuiApp(graph, {
      view: (frame) => text(frame, 0, 0, 'input failure'),
    });
    const rendered = await import('@ontrails/tui').then(
      ({ deriveTuiSurface }) => deriveTuiSurface(graph).unwrap()
    );
    const session = await adapter.mount(rendered, {
      input: { read: () => Promise.reject(new Error('input failed')) },
      output: { write: () => {} },
    });

    try {
      await expect(session.runLoop()).rejects.toThrow('input failed');
      await Bun.sleep(0);
      expect(unhandled).toEqual([]);
    } finally {
      await session.unmount();
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
