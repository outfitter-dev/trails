/**
 * A trace sink for the Cloudflare Workers tracing API.
 *
 * Cloudflare gives a span its start and end times itself, so this sink opens
 * each span before the trail runs. Cloudflare's own spans, such as a KV read,
 * then nest under the trail that caused them.
 */

import type { TraceRecord, TraceSink } from '@ontrails/core';

import { buildTraceAttributes } from './trace-attributes.js';
import type { TraceAttributeValue } from './trace-attributes.js';

/** The part of a Workers `Span` that {@link createWorkersTraceSink} uses. */
export interface WorkersSpan {
  end(): void;
  setAttributes(attributes: Record<string, TraceAttributeValue>): unknown;
  setStatus(status: {
    code: 'error' | 'ok' | 'unset';
    message?: string;
  }): unknown;
}

/** The part of `tracing` from `cloudflare:workers` that the sink uses. */
export interface WorkersTracing {
  enterSpan<T>(name: string, callback: (span: WorkersSpan) => T): T;
  startSpan(name: string): WorkersSpan;
}

const STATUS_CODES = {
  cancelled: 'unset',
  err: 'error',
  ok: 'ok',
} as const satisfies Record<TraceRecord['status'], string>;

const describeRecord = (span: WorkersSpan, record: TraceRecord): void => {
  span.setAttributes(buildTraceAttributes(record));
  span.setStatus({
    code: STATUS_CODES[record.status],
    ...(record.errorCategory === undefined
      ? {}
      : { message: record.errorCategory }),
  });
};

/**
 * Show trail runs in Cloudflare's traces.
 *
 * Every trail and `ctx.trace` call becomes a span with its name and status.
 * Signal and activation records become spans without a duration. The Worker
 * needs `observability.traces.enabled`.
 *
 * @example
 * ```ts
 * import { tracing } from 'cloudflare:workers';
 * import { registerTraceSink } from '@ontrails/core';
 * import { createWorkersTraceSink } from '@ontrails/observability/workers';
 *
 * registerTraceSink(createWorkersTraceSink(tracing));
 * ```
 */
export const createWorkersTraceSink = (tracing: WorkersTracing): TraceSink => {
  const open = new Map<string, WorkersSpan>();
  return {
    enter: ({ id, name }, action) =>
      tracing.enterSpan(name, async (span) => {
        open.set(id, span);
        try {
          await action();
        } finally {
          open.delete(id);
        }
      }),
    write: (record) => {
      const entered = open.get(record.id);
      if (entered !== undefined) {
        describeRecord(entered, record);
        return;
      }
      const span = tracing.startSpan(record.name);
      describeRecord(span, record);
      span.end();
    },
  };
};
