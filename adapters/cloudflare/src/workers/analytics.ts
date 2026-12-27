import { createTrailContext, withContextTraceSink } from '@ontrails/core';
import type { TraceRecord, TrailContextInit } from '@ontrails/core';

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

type CreateContext = () => TrailContextInit | Promise<TrailContextInit>;

/**
 * Wrap the app's `createContext` so that each run it starts is recorded in the
 * dataset that `env` holds. The context carries the dataset, so handlers with
 * different datasets in one Worker never record each other's runs.
 *
 * A missing dataset is logged once and never fails the Worker.
 */
export const createAnalyticsContext = (
  config: WorkersHostConfig['analytics'],
  createContext: CreateContext | undefined
): ((env: WorkersEnv | undefined) => CreateContext | undefined) => {
  let warned = false;
  return (env) => {
    if (config === undefined) {
      return createContext;
    }
    const dataset = env?.[config.binding];
    if (!isDataset(dataset)) {
      if (!warned) {
        warned = true;
        console.warn(
          `[ontrails:cloudflare/workers] Trail runs are not recorded: "${config.binding}" is not an Analytics Engine dataset binding.`
        );
      }
      return createContext;
    }
    const sink = {
      write: (record: TraceRecord) => {
        if (record.kind === 'trail') {
          dataset.writeDataPoint(deriveAnalyticsPoint(record));
        }
      },
    };
    return async () => {
      const seed = await createContext?.();
      return withContextTraceSink(seed ?? createTrailContext(), sink);
    };
  };
};
