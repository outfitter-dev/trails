import type { TraceRecord, TraceSink } from '@ontrails/core';

import { buildTraceAttributes } from './trace-attributes.js';
import type { TraceAttributeValue } from './trace-attributes.js';

/** OTel span representation produced by the adapter. */
export interface OtelSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string | undefined;
  readonly operationName: string;
  readonly startTime: number;
  readonly endTime?: number | undefined;
  readonly status: 'OK' | 'ERROR' | 'UNSET';
  readonly kind: 'INTERNAL' | 'SERVER';
  readonly attributes: Readonly<Record<string, TraceAttributeValue>>;
}

/** Callback that receives translated OTel spans. */
export type OtelExporter = (spans: readonly OtelSpan[]) => void | Promise<void>;

/** Configuration for the OTel adapter. */
export interface OtelAdapterOptions {
  readonly exporter: OtelExporter;
  readonly batchSize?: number;
}

/** Map from TraceRecord status to OTel status. */
const STATUS_MAP: Record<TraceRecord['status'], OtelSpan['status']> = {
  cancelled: 'UNSET',
  err: 'ERROR',
  ok: 'OK',
};

/** Derive OTel span kind from parentId presence. */
const deriveKind = (parentId: string | undefined): OtelSpan['kind'] =>
  parentId === undefined ? 'SERVER' : 'INTERNAL';

/** Translate a TraceRecord into an OTel span. */
const toOtelSpan = (record: TraceRecord): OtelSpan => ({
  attributes: buildTraceAttributes(record),
  endTime: record.endedAt,
  kind: deriveKind(record.parentId),
  operationName: record.name,
  parentSpanId: record.parentId,
  spanId: record.id,
  startTime: record.startedAt,
  status: STATUS_MAP[record.status],
  traceId: record.traceId,
});

/** A TraceSink extended with an explicit flush for shutdown. */
export interface OtelSink extends TraceSink {
  /**
   * Flush any remaining buffered spans to the exporter.
   *
   * Call this during shutdown after the app stops accepting new work. Concurrent
   * flush calls await the same in-flight export. If the exporter rejects, the
   * failed batch is restored to the buffer so a later flush can retry it.
   */
  readonly flush: () => Promise<void>;
}

/**
 * Create a TraceSink that translates Tracing to OTel spans.
 *
 * The adapter maps Trails-native fields to OpenTelemetry span attributes
 * under a `trails.*` namespace. Pass any OTel-compatible exporter callback
 * to forward spans to your collector.
 *
 * Translates and exports spans on each write. Call `flush()` on shutdown
 * to send any remaining buffered spans.
 */
export const createOtelAdapter = (options: OtelAdapterOptions): OtelSink => {
  const batchSize = options.batchSize ?? 1;
  if (!(Number.isSafeInteger(batchSize) && batchSize > 0)) {
    throw new RangeError('OTel adapter batchSize must be a positive integer');
  }
  const buffer: OtelSpan[] = [];
  let activeFlush: Promise<void> | undefined;
  let flushAllRequested = false;

  const exportBuffered = async (): Promise<void> => {
    const batch = buffer.splice(0);
    try {
      await options.exporter(batch);
    } catch (error) {
      // Restore batch on exporter failure so data is not lost.
      buffer.unshift(...batch);
      throw error;
    }
  };

  const startFlush = (request?: {
    readonly flushAll?: boolean;
  }): Promise<void> => {
    if (request?.flushAll === true) {
      flushAllRequested = true;
    }
    if (activeFlush !== undefined) {
      return activeFlush;
    }
    if (
      buffer.length === 0 ||
      (request?.flushAll !== true && buffer.length < batchSize)
    ) {
      if (buffer.length === 0) {
        flushAllRequested = false;
      }
      return Promise.resolve();
    }
    activeFlush = (async () => {
      try {
        let shouldContinue = true;
        do {
          await exportBuffered();
          shouldContinue =
            buffer.length > 0 &&
            (flushAllRequested || buffer.length >= batchSize);
        } while (shouldContinue);
      } finally {
        activeFlush = undefined;
        if (buffer.length === 0) {
          flushAllRequested = false;
        }
      }
    })();
    return activeFlush;
  };

  const flush = (): Promise<void> => startFlush({ flushAll: true });

  const maybeFlush = async (): Promise<void> => {
    while (buffer.length >= batchSize) {
      await startFlush();
    }
  };

  return {
    flush,
    write: async (record: TraceRecord): Promise<void> => {
      buffer.push(toOtelSpan(record));
      await maybeFlush();
    },
  };
};
