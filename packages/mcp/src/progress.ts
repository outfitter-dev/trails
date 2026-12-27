/**
 * Bridge Trails ProgressCallback to MCP sendProgress notifications.
 */

import type { ProgressCallback, ProgressEvent } from '@ontrails/core';

import type { McpExtra } from './build.js';

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

type SendFn = NonNullable<McpExtra['sendProgress']>;

interface ProgressReport {
  readonly current: number;
  readonly total: number | undefined;
}

/** Fire-and-forget a progress send, swallowing transport errors. */
const fireSend = async (
  send: SendFn,
  { current, total }: ProgressReport,
  message: string | undefined
): Promise<void> => {
  try {
    await send(current, total, message);
  } catch {
    /* Transport errors are expected and safe to ignore */
  }
};

/**
 * Read the numbers to report.
 *
 * `start` and `complete` events without numbers count up, so a call that
 * reports several phases keeps moving. How many phases follow is unknown, so
 * they carry no total.
 */
const readReport = (
  event: ProgressEvent,
  last: ProgressReport | undefined
): ProgressReport => {
  const total = event.total ?? last?.total;
  if (event.current !== undefined) {
    return {
      current: event.current,
      total: event.type === 'complete' ? (total ?? event.current) : total,
    };
  }
  if (total === undefined) {
    return { current: last === undefined ? 0 : last.current + 1, total };
  }
  return { current: event.type === 'complete' ? total : 0, total };
};

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create a ProgressCallback that bridges to MCP's sendProgress.
 *
 * Returns `undefined` if the MCP client did not provide a progressToken
 * (meaning no progress reporting was requested).
 *
 * MCP requires the reported value to rise with every notification, so an event
 * that repeats or lowers it is not sent. Neither is a `progress` event without
 * `current`, or an `error` event. `start` and `complete` events without numbers
 * count up from 0, so a call can report several phases.
 *
 * @example
 * ```ts
 * import { createMcpProgressCallback, type McpExtra } from '@ontrails/mcp';
 *
 * const extra: McpExtra = {
 *   progressToken: 'token-123',
 *   sendProgress: async (current, total) => {
 *     console.log(`progress ${current}/${total}`);
 *   },
 * };
 *
 * const progress = createMcpProgressCallback(extra);
 * if (progress !== undefined) {
 *   progress({
 *     current: 0,
 *     ts: new Date().toISOString(),
 *     total: 1,
 *     type: 'start',
 *   });
 * }
 * ```
 */
export const createMcpProgressCallback = (
  extra: McpExtra
): ProgressCallback | undefined => {
  if (extra.progressToken === undefined || extra.progressToken === null) {
    return undefined;
  }
  if (typeof extra.sendProgress !== 'function') {
    return undefined;
  }

  const send = extra.sendProgress;
  let last: ProgressReport | undefined;
  return (event: ProgressEvent): void => {
    if (
      event.type === 'error' ||
      (event.type === 'progress' && event.current === undefined)
    ) {
      return;
    }
    const report = readReport(event, last);
    if (last !== undefined && report.current <= last.current) {
      return;
    }
    last = report;
    void fireSend(send, report, event.message);
  };
};
