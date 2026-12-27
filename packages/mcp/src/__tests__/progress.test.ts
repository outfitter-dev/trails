import { describe, expect, test } from 'bun:test';

import type { ProgressEvent } from '@ontrails/core';

import type { McpExtra } from '../build.js';
import { createMcpProgressCallback } from '../progress.js';

describe('createMcpProgressCallback', () => {
  test('returns undefined when no progressToken', () => {
    const extra: McpExtra = {};
    expect(createMcpProgressCallback(extra)).toBeUndefined();
  });

  test('returns undefined when no sendProgress function', () => {
    const extra: McpExtra = { progressToken: 'tok-1' };
    expect(createMcpProgressCallback(extra)).toBeUndefined();
  });

  const report = (...events: Omit<ProgressEvent, 'ts'>[]) => {
    const sent: unknown[][] = [];
    const progress = createMcpProgressCallback({
      progressToken: 'tok-1',
      sendProgress: (...args) => {
        sent.push(args);
        return Promise.resolve();
      },
    });
    expect(progress).toBeDefined();
    for (const event of events) {
      progress?.({ ...event, ts: '2026-01-01T00:00:00.000Z' });
    }
    return sent;
  };

  test('passes on the numbers and the message', () => {
    expect(
      report({ current: 5, message: 'Halfway', total: 10, type: 'progress' })
    ).toEqual([[5, 10, 'Halfway']]);
  });

  test('leaves an unknown total out', () => {
    expect(report({ current: 3, type: 'progress' })).toEqual([
      [3, undefined, undefined],
    ]);
  });

  test('counts up through phases that report no numbers', () => {
    expect(
      report(
        { message: 'Load', type: 'start' },
        { message: 'Loaded', type: 'complete' },
        { message: 'Plan', type: 'start' },
        { message: 'Planned', type: 'complete' }
      )
    ).toEqual([
      [0, undefined, 'Load'],
      [1, undefined, 'Loaded'],
      [2, undefined, 'Plan'],
      [3, undefined, 'Planned'],
    ]);
  });

  test('completes at the total already reported', () => {
    expect(
      report(
        { total: 10, type: 'start' },
        { current: 5, type: 'progress' },
        { message: 'Done', type: 'complete' }
      )
    ).toEqual([
      [0, 10, undefined],
      [5, 10, undefined],
      [10, 10, 'Done'],
    ]);
  });

  test('never repeats or lowers the value', () => {
    expect(
      report(
        { current: 3, type: 'progress' },
        { current: 3, type: 'progress' },
        { current: 2, type: 'progress' }
      )
    ).toEqual([[3, undefined, undefined]]);
  });

  test('sends nothing for an error or a report without a value', () => {
    expect(
      report(
        { message: 'something broke', type: 'error' },
        { message: 'working', type: 'progress' }
      )
    ).toEqual([]);
  });
});
