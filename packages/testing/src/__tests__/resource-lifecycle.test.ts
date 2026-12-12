import { describe, expect, test } from 'bun:test';

import { Result, resource } from '@ontrails/core';

import { assertResourcesDrained } from '../resource-lifecycle.js';

describe('assertResourcesDrained', () => {
  test('creates, releases, and drains resource graphs', async () => {
    const events: string[] = [];
    const db = resource('lifecycle.db', {
      create: () => {
        events.push('create');
        return Result.ok({ open: true });
      },
      dispose: () => {
        events.push('dispose');
      },
    });

    const report = await assertResourcesDrained([db]);

    expect(report).toEqual({
      disposed: ['lifecycle.db'],
      evicted: ['lifecycle.db'],
    });
    expect(events).toEqual(['create', 'dispose']);
  });

  test('reports teardown rejections instead of orphaning them', async () => {
    const failing = resource('lifecycle.failing', {
      create: () => Result.ok({ open: true }),
      dispose: () => {
        throw new Error('close failed');
      },
    });

    await expect(assertResourcesDrained([failing])).rejects.toThrow(
      'Resource drain failed'
    );
  });

  test('bounds teardown that would otherwise hang', async () => {
    const hanging = resource('lifecycle.hanging', {
      create: () => Result.ok({ open: true }),
      dispose: () => Promise.withResolvers<undefined>().promise,
    });

    await expect(
      assertResourcesDrained([hanging], { timeoutMs: 20 })
    ).rejects.toThrow('timed out after 20ms');
  });

  test('rejects application handles reported after the resource cache drains', async () => {
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const leaking = resource('lifecycle.leaking', {
      create: () => {
        heartbeat = setInterval(() => {}, 1000);
        return Result.ok({ open: true });
      },
      dispose: () => {},
    });

    try {
      await expect(
        assertResourcesDrained([leaking], {
          leakProbe: () =>
            heartbeat === undefined ? [] : ['heartbeat interval'],
        })
      ).rejects.toThrow(
        'Resource lifecycle leak probe found active handles: heartbeat interval'
      );
    } finally {
      clearInterval(heartbeat);
    }
  });
});
