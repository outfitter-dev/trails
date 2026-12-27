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

/** Read the numbers to report, or `undefined` when the event has none. */
const readReport = (
  event: ProgressEvent,
  knownTotal: number | undefined
): ProgressReport | undefined => {
  const total = event.total ?? knownTotal;
  switch (event.type) {
    case 'start': {
      return { current: event.current ?? 0, total };
    }
    case 'progress': {
      return event.current === undefined
        ? undefined
        : { current: event.current, total };
    }
    case 'complete': {
      const current = event.current ?? total ?? 1;
      return { current, total: total ?? current };
    }
    default: {
      return undefined;
    }
  }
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
 * `current`, or an `error` event.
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
  let last: number | undefined;
  let knownTotal: number | undefined;
  return (event: ProgressEvent): void => {
    const report = readReport(event, knownTotal);
    if (
      report === undefined ||
      (last !== undefined && report.current <= last)
    ) {
      return;
    }
    last = report.current;
    knownTotal = report.total;
    void fireSend(send, report, event.message);
  };
};
