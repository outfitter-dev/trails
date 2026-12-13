import { describe, expect, test } from 'bun:test';

import { createOutputBridge } from '../io.js';

describe('output bridge', () => {
  test('delivers asynchronous chunks in invocation order', async () => {
    const releaseFirst = Promise.withResolvers<null>();
    const delivered: string[] = [];
    const bridge = createOutputBridge({
      write: async (chunk) => {
        const value = String(chunk);
        if (value === 'frame-1') {
          await releaseFirst.promise;
        }
        delivered.push(value);
      },
    });

    bridge.output.write('frame-1');
    const drained = bridge.drain();
    bridge.output.write('frame-2');
    await Bun.sleep(0);
    expect(delivered).toEqual([]);

    releaseFirst.resolve(null);
    await drained;
    expect(delivered).toEqual(['frame-1', 'frame-2']);
  });

  test('synchronous output reaches the terminal in the same turn', async () => {
    const frames: string[] = [];
    const bridge = createOutputBridge({
      write: (chunk) => {
        frames.push(String(chunk));
      },
    });
    bridge.output.write('first');
    bridge.output.write('second');
    expect(frames).toEqual(['first', 'second']);
    await bridge.drain();
  });

  test('drain reports the first write failure without an unhandled rejection', async () => {
    const attempted: string[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (error: unknown): void => {
      unhandled.push(error);
    };
    process.on('unhandledRejection', onUnhandled);
    const bridge = createOutputBridge({
      write: (chunk) => {
        const value = String(chunk);
        attempted.push(value);
        if (value === 'sync-failure') {
          throw new Error('first write failed synchronously');
        }
        if (value === 'async-failure') {
          return Promise.reject(
            new Error('second write failed asynchronously')
          );
        }
        return Promise.resolve();
      },
    });

    try {
      expect(() => bridge.output.write('sync-failure')).not.toThrow();
      bridge.output.write('async-failure');
      bridge.output.write('after-failures');
      await expect(bridge.drain()).rejects.toThrow(
        'first write failed synchronously'
      );
      await Bun.sleep(0);
      expect(attempted).toEqual([
        'sync-failure',
        'async-failure',
        'after-failures',
      ]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
