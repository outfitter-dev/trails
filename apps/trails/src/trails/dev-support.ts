import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { openReadTrailsDb, deriveTrailsDbPath, Result } from '@ontrails/core';
import {
  countPinnedSnapshots,
  countPrunableSnapshots,
  countTopoSnapshots,
  pruneUnpinnedSnapshots,
} from '@ontrails/topography/backend-support';
import {
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_RECORDS,
  applyTraceCleanup,
  countTraceRecords,
} from '@ontrails/observability/dev';

import type { LocalState } from '../local-state.js';
import { requireTrailRootDir } from './root-dir.js';

export const DEFAULT_TOPO_SNAPSHOT_RETENTION = 50;

const deriveRootDir = (cwd?: string): string => requireTrailRootDir(cwd);

export interface DevStatsReport {
  readonly db: {
    readonly exists: boolean;
    readonly fileSizeBytes: number;
    readonly path: string;
  };
  readonly lock: {
    readonly exists: boolean;
    readonly fileSizeBytes: number;
    readonly path: string;
  };
  readonly retention: {
    readonly snapshots: number;
    readonly traceAgeMs: number;
    readonly traces: number;
  };
  readonly topo: {
    readonly pinnedCount: number;
    readonly prunableSnapshotCount: number;
    readonly snapshotCount: number;
  };
  readonly tracing: {
    readonly recordCount: number;
  };
}

export interface DevCleanReport {
  readonly dryRun: boolean;
  readonly remaining: {
    readonly pinnedCount: number;
    readonly snapshotCount: number;
    readonly traceCount: number;
  };
  readonly removed: {
    readonly topoSnapshots: number;
    readonly traceRecords: number;
  };
  readonly retention: {
    readonly snapshots: number;
    readonly traceAgeMs: number;
    readonly traces: number;
  };
}

interface DevRetentionOptions {
  readonly maxAge?: number;
  readonly maxRecords?: number;
  readonly rootDir?: string;
  readonly snapshotRetention?: number;
}

const buildRetention = (options?: DevRetentionOptions) => ({
  snapshots: options?.snapshotRetention ?? DEFAULT_TOPO_SNAPSHOT_RETENTION,
  traceAgeMs: options?.maxAge ?? DEFAULT_MAX_AGE,
  traces: options?.maxRecords ?? DEFAULT_MAX_RECORDS,
});

const emptyDevClean = (
  retention: DevCleanReport['retention'],
  dryRun: boolean
): DevCleanReport => ({
  dryRun,
  remaining: {
    pinnedCount: 0,
    snapshotCount: 0,
    traceCount: 0,
  },
  removed: {
    topoSnapshots: 0,
    traceRecords: 0,
  },
  retention,
});

const buildLockStats = (lockPath: string): DevStatsReport['lock'] => ({
  exists: existsSync(lockPath),
  fileSizeBytes: existsSync(lockPath) ? statSync(lockPath).size : 0,
  path: lockPath,
});

const buildDbStats = (
  dbPath: string,
  exists: boolean
): DevStatsReport['db'] => ({
  exists,
  fileSizeBytes: exists ? statSync(dbPath).size : 0,
  path: dbPath,
});

const emptyDevStats = (
  dbPath: string,
  lockPath: string,
  retention: DevStatsReport['retention']
): DevStatsReport => ({
  db: buildDbStats(dbPath, false),
  lock: buildLockStats(lockPath),
  retention,
  topo: {
    pinnedCount: 0,
    prunableSnapshotCount: 0,
    snapshotCount: 0,
  },
  tracing: {
    recordCount: 0,
  },
});

const liveDevStats = (
  db: Parameters<typeof countPinnedSnapshots>[0],
  dbPath: string,
  lockPath: string,
  retention: DevStatsReport['retention']
): DevStatsReport => ({
  db: buildDbStats(dbPath, true),
  lock: buildLockStats(lockPath),
  retention,
  topo: {
    pinnedCount: countPinnedSnapshots(db),
    prunableSnapshotCount: countPrunableSnapshots(db, {
      keep: retention.snapshots,
    }),
    snapshotCount: countTopoSnapshots(db),
  },
  tracing: {
    recordCount: countTraceRecords(db),
  },
});

const deriveDevStatsContext = (options?: DevRetentionOptions) => {
  const rootDir = deriveRootDir(options?.rootDir);
  const dbPath = deriveTrailsDbPath({ rootDir });
  const lockPath = join(rootDir, 'trails.lock');
  return {
    dbExists: existsSync(dbPath),
    dbPath,
    lockPath,
    retention: buildRetention(options),
    rootDir,
  };
};

export const buildDevStats = (
  options?: DevRetentionOptions
): DevStatsReport => {
  const { dbExists, dbPath, lockPath, retention, rootDir } =
    deriveDevStatsContext(options);

  if (!dbExists) {
    return emptyDevStats(dbPath, lockPath, retention);
  }

  const db = openReadTrailsDb({ rootDir });

  try {
    return liveDevStats(db, dbPath, lockPath, retention);
  } finally {
    db.close();
  }
};

export const cleanDevState = (
  state: LocalState,
  options: DevRetentionOptions & {
    readonly dryRun: boolean;
    readonly rootDir: string;
  }
): Result<DevCleanReport, Error> => {
  const { dryRun, rootDir } = options;
  const retention = buildRetention(options);
  if (!state.exists(rootDir)) {
    return Result.ok(emptyDevClean(retention, dryRun));
  }

  return state.change(rootDir, (db) => {
    const traces = applyTraceCleanup(db, {
      maxAge: retention.traceAgeMs,
      maxRecords: retention.traces,
    });
    const topoSnapshots = pruneUnpinnedSnapshots(db, {
      keep: retention.snapshots,
    });
    return Result.ok({
      dryRun,
      remaining: {
        pinnedCount: countPinnedSnapshots(db),
        snapshotCount: countTopoSnapshots(db),
        traceCount: traces.remaining,
      },
      removed: { topoSnapshots, traceRecords: traces.removedTotal },
      retention,
    });
  });
};
