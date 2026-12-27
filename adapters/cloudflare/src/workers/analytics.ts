import { addTraceSink } from '@ontrails/core';
import type { TraceRecord, TraceSink } from '@ontrails/core';

import type { WorkersEnv } from '../env.js';
import type { WorkersHostConfig } from './host.js';

/** The part of an Analytics Engine dataset binding that recording uses. */
interface AnalyticsDataset {
  writeDataPoint(point: AnalyticsPoint): void;
}

interface AnalyticsPoint {
  readonly blobs: string[];
  readonly doubles: number[];
  readonly indexes: [string];
}

/** @see https://developers.cloudflare.com/analytics/analytics-engine/limits/ */
const MAX_INDEX_BYTES = 96;

const encoder = new TextEncoder();

const truncateIndex = (value: string): string => {
  const { read } = encoder.encodeInto(value, new Uint8Array(MAX_INDEX_BYTES));
  return value.slice(0, read);
};

/**
 * The columns of one trail run. Queries read them by position, so add new ones
 * at the end and never move one. The Cloudflare guide lists them.
 *
 * The trail ID is the index, because Analytics Engine samples each index on its
 * own: a busy trail cannot push a rare one out of the data.
 */
export const deriveAnalyticsPoint = (record: TraceRecord): AnalyticsPoint => {
  const trailId = record.trailId ?? record.name;
  return {
    blobs: [
      trailId,
      record.status,
      record.errorCategory ?? '',
      record.surface ?? '',
    ],
    doubles: [(record.endedAt ?? record.startedAt) - record.startedAt],
    indexes: [truncateIndex(trailId)],
  };
};

const isDataset = (value: unknown): value is AnalyticsDataset =>
  typeof value === 'object' &&
  value !== null &&
  'writeDataPoint' in value &&
  typeof value.writeDataPoint === 'function';

const sinks = new WeakMap<AnalyticsDataset, Pick<TraceSink, 'write'>>();

/** One sink per dataset, so two handlers in a Worker record each run once. */
const sinkFor = (dataset: AnalyticsDataset): Pick<TraceSink, 'write'> => {
  const existing = sinks.get(dataset);
  if (existing !== undefined) {
    return existing;
  }
  const sink: Pick<TraceSink, 'write'> = {
    write: (record) => {
      if (record.kind === 'trail') {
        dataset.writeDataPoint(deriveAnalyticsPoint(record));
      }
    },
  };
  sinks.set(dataset, sink);
  return sink;
};

/**
 * Record trail runs in the dataset that `env` holds, from the first invocation
 * on. A missing dataset is logged once and never fails the Worker.
 */
export const createAnalyticsRecorder = (
  config: WorkersHostConfig['analytics']
): ((env: WorkersEnv | undefined) => void) => {
  let current: { dataset: unknown; remove?: () => void } | undefined;
  return (env) => {
    if (config === undefined) {
      return;
    }
    const dataset = env?.[config.binding];
    if (current !== undefined && current.dataset === dataset) {
      return;
    }
    current?.remove?.();
    if (isDataset(dataset)) {
      current = { dataset, remove: addTraceSink(sinkFor(dataset)) };
      return;
    }
    current = { dataset };
    console.warn(
      `[ontrails:cloudflare/workers] Trail runs are not recorded: "${config.binding}" is not an Analytics Engine dataset binding.`
    );
  };
};
