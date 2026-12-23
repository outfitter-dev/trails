import { describe, expect, test } from 'bun:test';

import { createTrailContext } from '@ontrails/core';
import type { TrailContextInit } from '@ontrails/core';

import { withoutSeededPermit } from '../seeded-permit.js';

const seededWith = (init: Partial<TrailContextInit>) => (): TrailContextInit =>
  createTrailContext({
    permit: { actors: [], id: 'seeded', scopes: ['record:read'] },
    ...init,
  });

const recordingLogger = (warnings: string[]) => {
  const logger = {
    child: () => logger,
    debug: () => {},
    error: () => {},
    fatal: () => {},
    info: () => {},
    trace: () => {},
    warn: (message: string) => {
      warnings.push(message);
    },
  };
  return logger;
};

describe('withoutSeededPermit', () => {
  test('drops the permit and keeps the rest of the seed', async () => {
    const context = await withoutSeededPermit(
      seededWith({ extensions: { tenant: 'north' } }),
      'discarded'
    )?.();

    expect(context?.permit).toBeUndefined();
    expect(context?.extensions).toEqual({ tenant: 'north' });
  });

  test('warns once per factory, across separate wraps of it', async () => {
    const warnings: string[] = [];
    const factory = seededWith({ logger: recordingLogger(warnings) });

    await withoutSeededPermit(factory, 'discarded')?.();
    await withoutSeededPermit(factory, 'discarded')?.();

    expect(warnings).toEqual(['discarded']);
  });

  test('stays silent when there is no permit to drop', async () => {
    const warnings: string[] = [];
    const factory = () =>
      createTrailContext({ logger: recordingLogger(warnings) });

    await withoutSeededPermit(factory, 'discarded')?.();

    expect(warnings).toEqual([]);
  });

  test('passes an absent factory through', () => {
    expect(withoutSeededPermit(undefined, 'discarded')).toBeUndefined();
  });
});
