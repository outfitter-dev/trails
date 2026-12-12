import { expect } from 'bun:test';

import { Result, topo, trail } from '@ontrails/core';
import {
  createTuiAdapterConformanceCases,
  runConformance,
} from '@ontrails/tui/testing';
import type { TuiAdapterConformanceAdapter } from '@ontrails/tui/testing';
import { text } from 'tui';
import type { AgentSnapshot, AgentStep } from 'tui/agent';
import { z } from 'zod';

import { createTuiApp } from '../surface.js';

const echo = trail('echo', {
  implementation: (input) => Result.ok(input),
  input: z.object({ message: z.string() }),
  intent: 'read',
  output: z.object({ message: z.string() }),
});
const graph = topo('vercel-tui-conformance', { echo });
let typed = '';

const base = createTuiApp(graph, {
  keys: (key, frame) => {
    if (key.text.length === 0) {
      return false;
    }
    typed += key.text;
    frame.redraw();
    return true;
  },
  mouse: { motion: false },
  view: (frame, { palette }) => {
    text(frame, 0, 0, `palette:${String(palette.length)} input:${typed}`);
  },
});

const action = {
  steps: [{ action: 'type', args: ['agent'], ref: '' }],
} satisfies { readonly steps: readonly AgentStep[] };

const adapter: TuiAdapterConformanceAdapter<AgentSnapshot, typeof action> = {
  ...base,
  conformance: {
    agent: {
      action,
      verify: ({ after, before }) => {
        expect(after.screen.join('\n')).not.toEqual(before.screen.join('\n'));
        expect(after.screen.join('\n')).toContain('agent');
      },
    },
    headless: {
      input: 'headless',
      ready: async ({ inputRead, outputWritten }) => {
        await Promise.all([inputRead, outputWritten]);
      },
      verify: ({ inputReads, output }) => {
        expect(inputReads).toBeGreaterThan(0);
        expect(output.length).toBeGreaterThan(0);
      },
    },
  },
  mount: async (rendered, options) => {
    const session = await base.mount(
      rendered,
      options ?? {
        input: { read: () => Promise.resolve(null) },
        output: {
          write: (chunk) => {
            void chunk;
          },
        },
      }
    );
    if (options !== undefined) {
      return session;
    }
    return {
      ...session,
      runLoop: async () => {
        queueMicrotask(() => {
          void session.stop('normal');
        });
        await session.runLoop();
      },
    };
  },
};

runConformance(adapter, createTuiAdapterConformanceCases());
