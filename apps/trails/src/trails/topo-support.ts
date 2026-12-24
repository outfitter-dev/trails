import { existsSync } from 'node:fs';

import { deriveTrailsDbPath, InternalError, Result } from '@ontrails/core';
import type { Topo } from '@ontrails/core';
import {
  deriveSourceFingerprint,
  listTopoSnapshots as readTopoSnapshots,
} from '@ontrails/topography';
import type {
  TopoGraphOverlayRegistration,
  TopoSnapshot,
} from '@ontrails/topography';
import {
  createStoredTopoSnapshot,
  pinStoredTopoSnapshot,
} from '@ontrails/topography/backend-support';
import { z } from 'zod';

import type { LocalState } from '../local-state.js';
import { requireTrailRootDir } from './root-dir.js';
import type { BriefReport, SurveyListReport } from './topo-reports.js';

/** Output schema for a topo snapshot record. Shared across topo trails. */
export const topoSnapshotOutput = z.object({
  createdAt: z.string(),
  gitDirty: z.boolean(),
  gitSha: z.string().optional(),
  id: z.string(),
  pinnedAs: z.string().optional(),
  resourceCount: z.number(),
  signalCount: z.number(),
  sourceFingerprint: z.string().optional(),
  trailCount: z.number(),
});

export const DEFAULT_TOPO_HISTORY_LIMIT = 10;
export const LOCK_PATH = 'trails.lock';
export interface TopoSummaryReport {
  readonly app: BriefReport;
  readonly dbPath: string;
  readonly list: SurveyListReport;
  readonly lockExists: boolean;
  readonly lockPath: string;
}

export interface TopoHistoryReport {
  readonly dbPath: string;
  readonly limit: number;
  readonly pinnedCount: number;
  readonly snapshotCount: number;
  readonly snapshots: TopoSnapshot[];
}

export interface TopoExportReport {
  readonly hash: string;
  readonly lockPath: string;
  readonly snapshot: TopoSnapshot;
}

export interface TopoValidateReport {
  readonly committedHash: string;
  readonly currentHash: string;
  readonly lockPath: string;
  readonly stale: false;
}

export const deriveRootDir = (cwd?: string): string => requireTrailRootDir(cwd);

const safeGit = (cwd: string, args: readonly string[]): string | undefined => {
  const proc = Bun.spawnSync({
    // Without this, `git status` can rewrite the index.
    cmd: ['git', '--no-optional-locks', '-C', cwd, ...args],
    stderr: 'ignore',
    stdout: 'pipe',
  });
  if (!proc.success) {
    return undefined;
  }
  const text = Buffer.from(proc.stdout).toString('utf8').trim();
  return text.length === 0 ? undefined : text;
};

export const readGitState = (
  rootDir: string
): { readonly gitDirty: boolean; readonly gitSha?: string } => {
  const gitSha = safeGit(rootDir, ['rev-parse', 'HEAD']);
  const status = safeGit(rootDir, ['status', '--porcelain']);
  return {
    gitDirty: (status?.length ?? 0) > 0,
    ...(gitSha === undefined ? {} : { gitSha }),
  };
};

export const deriveTopoCounts = (
  app: Topo
): Pick<TopoSnapshot, 'resourceCount' | 'signalCount' | 'trailCount'> => ({
  resourceCount: app.resources.size,
  signalCount: app.signals.size,
  trailCount: app.trails.size,
});

const emptyTopoHistory = (
  dbPath: string,
  limit: number
): TopoHistoryReport => ({
  dbPath,
  limit,
  pinnedCount: 0,
  snapshotCount: 0,
  snapshots: [],
});

const collectTopoHistory = (
  dbPath: string,
  limit: number,
  snapshots: readonly TopoSnapshot[]
): TopoHistoryReport => ({
  dbPath,
  limit,
  pinnedCount: snapshots.filter((snapshot) => snapshot.pinnedAs !== undefined)
    .length,
  snapshotCount: snapshots.length,
  snapshots: snapshots.slice(0, limit),
});

/**
 * Describe the snapshot a pin records. It carries the same overlays and source
 * fingerprint as the snapshot `compile` records, so pinning a compiled topo
 * saves the graph the committed lock already holds.
 */
const buildSnapshotInput = (
  app: Topo,
  rootDir: string,
  overlays: readonly TopoGraphOverlayRegistration[] | undefined
): {
  readonly gitDirty: boolean;
  readonly gitSha?: string;
  readonly overlays: readonly TopoGraphOverlayRegistration[] | undefined;
  readonly resourceCount: number;
  readonly signalCount: number;
  readonly sourceFingerprint: string;
  readonly trailCount: number;
} => ({
  overlays,
  sourceFingerprint: deriveSourceFingerprint(rootDir),
  ...readGitState(rootDir),
  ...deriveTopoCounts(app),
});

// Fresh app leases cache-bust the entry module, so use the process-global
// symbol registry to preserve this internal authoring marker across module
// instances. JSON derivation still omits symbol keys from the public example.
const currentAppExampleSelection = Symbol.for(
  '@ontrails/trails/current-app-example-selection'
);

export type CurrentAppExampleSelection = 'app-root' | 'configured-project';

export const markCurrentAppExampleInput = <
  const TInput extends Record<string, unknown>,
>(
  input: TInput,
  options?: { readonly selection?: CurrentAppExampleSelection }
): TInput =>
  ({
    ...input,
    [currentAppExampleSelection]: options?.selection ?? 'app-root',
  }) as TInput;

export const createCurrentAppExampleInput = (options?: {
  readonly selection?: CurrentAppExampleSelection;
}): {
  readonly module: string;
  readonly rootDir: string;
} =>
  markCurrentAppExampleInput(
    {
      module: './src/app.ts',
      rootDir: '.',
    },
    options
  );

export const readCurrentAppExampleSelection = (
  input: unknown
): CurrentAppExampleSelection | undefined => {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const selection = (
    input as { readonly [currentAppExampleSelection]?: unknown }
  )[currentAppExampleSelection];
  return selection === 'app-root' || selection === 'configured-project'
    ? selection
    : undefined;
};

export const listTopoHistory = (options?: {
  readonly limit?: number;
  readonly rootDir?: string;
}): TopoHistoryReport => {
  const rootDir = deriveRootDir(options?.rootDir);
  const limit = options?.limit ?? DEFAULT_TOPO_HISTORY_LIMIT;
  const dbPath = deriveTrailsDbPath({ rootDir });
  if (!existsSync(dbPath)) {
    return emptyTopoHistory(dbPath, limit);
  }

  return collectTopoHistory(dbPath, limit, readTopoSnapshots({ rootDir }));
};

export const pinCurrentTopoSnapshot = (
  state: LocalState,
  app: Topo,
  input: {
    readonly name: string;
    readonly overlays?: readonly TopoGraphOverlayRegistration[] | undefined;
    readonly rootDir: string;
  }
): Result<TopoSnapshot, Error> => {
  const snapshotInput = buildSnapshotInput(app, input.rootDir, input.overlays);
  return state.change(input.rootDir, (db) => {
    const created = createStoredTopoSnapshot(db, app, snapshotInput);
    if (created.isErr()) {
      return created;
    }
    const { id } = created.value;
    const pinned = pinStoredTopoSnapshot(db, { id, name: input.name });
    return pinned === undefined
      ? Result.err(new InternalError(`Missing topo snapshot "${id}" to pin`))
      : Result.ok(pinned);
  });
};
