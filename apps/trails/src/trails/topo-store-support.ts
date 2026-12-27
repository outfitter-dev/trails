/**
 * Stored-export pipeline for topo persistence.
 *
 * Extracted from topo-support.ts to isolate store persistence concerns,
 * keeping module boundaries clean.
 */

import { Database } from 'bun:sqlite';
import { join } from 'node:path';

import type { Topo } from '@ontrails/core';
import {
  ConflictError,
  deriveTrailsDir,
  InternalError,
  Result,
  TimeoutError,
  ValidationError,
} from '@ontrails/core';
import type {
  LockManifest,
  TopoGraph,
  TopoGraphBreakingChange,
  TopoGraphOverlayRegistration,
  TopoSnapshot,
  TrailsLock,
} from '@ontrails/topography';
import type { StoredTopoExport } from '@ontrails/topography/backend-support';
import {
  annotateTopoGraphForces,
  carryForwardTopoGraphForces,
  deriveSourceFingerprint,
  deriveTopoGraphBreakingChanges,
  deriveTopoGraphDiff,
  deriveTopoGraphHash,
  isTopoArtifactRegenerationError,
  readTopoGraph,
  TRAILS_LOCK_SCHEMA_VERSION,
  serializeTrailsLock,
} from '@ontrails/topography';
import {
  createStoredTopoSnapshot,
  getStoredTopoExport,
} from '@ontrails/topography/backend-support';

import type { LocalState } from '../local-state.js';
import type { ProjectFileChanges, ProjectFiles } from '../project-files.js';

import type { TopoExportReport } from './topo-support.js';
import {
  deriveRootDir,
  deriveTopoCounts,
  readGitState,
} from './topo-support.js';

type OverlaysOption = readonly TopoGraphOverlayRegistration[];

const persistAndReadStoredExport = (
  app: Topo,
  db: Database,
  rootDir: string,
  options?:
    | {
        readonly overlays?: OverlaysOption | undefined;
      }
    | undefined
): Result<
  { snapshot: TopoSnapshot; storedExport: StoredTopoExport },
  Error
> => {
  const snapshotResult = createStoredTopoSnapshot(db, app, {
    overlays: options?.overlays,
    sourceFingerprint: deriveSourceFingerprint(rootDir),
    ...readGitState(rootDir),
    ...deriveTopoCounts(app),
  });
  if (snapshotResult.isErr()) {
    return snapshotResult;
  }

  const snapshot = snapshotResult.value;
  const storedExport = getStoredTopoExport(db, snapshot.id);

  if (storedExport === undefined) {
    return Result.err(
      new InternalError(
        `Missing stored topo export for snapshot "${snapshot.id}"`
      )
    );
  }

  return Result.ok({
    snapshot,
    storedExport,
  });
};

const asError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

const readErrorCode = (error: unknown): string | undefined => {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const { code } = error as { readonly code?: unknown };
  return typeof code === 'string' ? code : undefined;
};

const isSqliteLockError = (error: unknown): boolean => {
  const code = readErrorCode(error);
  if (code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED') {
    return true;
  }
  const { cause, message } = asError(error);
  return (
    /database is (locked|busy)/i.test(message) ||
    (cause instanceof Error && isSqliteLockError(cause))
  );
};

export const mapTopoExportError = (error: unknown): Error => {
  if (!isSqliteLockError(error)) {
    return error instanceof Error
      ? error
      : new InternalError('Unable to write topo artifacts');
  }
  return new TimeoutError(
    'Timed out waiting for the Trails topo store lock while compiling artifacts. Another topo write may be running; retry after it finishes.',
    {
      cause: asError(error),
      context: {
        operation: 'compile',
        reason: 'sqlite-lock-contention',
        resource: 'trails.db',
      },
    }
  );
};

export const deriveCurrentTopoExport = (
  app: Topo,
  options?: {
    readonly rootDir?: string;
    readonly overlays?: OverlaysOption | undefined;
  }
): Result<StoredTopoExport, Error> => {
  const rootDir = deriveRootDir(options?.rootDir);
  const db = new Database(':memory:');

  try {
    const derived = persistAndReadStoredExport(app, db, rootDir, {
      overlays: options?.overlays,
    });
    return derived.isErr() ? derived : Result.ok(derived.value.storedExport);
  } finally {
    db.close();
  }
};

/** Read the graph in the committed lock, or null when the app has no lock. */
export const readPreviousCommittedTopo = async (
  rootDir: string
): Promise<TopoGraph | null> => {
  // An existing unreadable lock may contain audit history that source cannot
  // reconstruct. Let preflight fail before the persistent store is opened.
  try {
    const rootTopo = await readTopoGraph({ dir: rootDir });
    return (
      rootTopo ?? (await readTopoGraph({ dir: deriveTrailsDir({ rootDir }) }))
    );
  } catch (error) {
    if (isTopoArtifactRegenerationError(error)) {
      throw new ValidationError(error.message, {
        cause: error,
        context: { rootDir },
      });
    }
    throw error;
  }
};

const MAX_LISTED_CHANGES = 20;

/** List what broke, one change per line, so the reader can judge each one. */
const listBreakingChanges = (
  changes: readonly TopoGraphBreakingChange[]
): string => {
  const lines = changes.map(
    ({ detail, id, kind }) => `- ${kind} ${id}: ${detail}`
  );
  const hidden = lines.length - MAX_LISTED_CHANGES;
  return [
    ...lines.slice(0, MAX_LISTED_CHANGES),
    ...(hidden > 0 ? [`- and ${hidden} more; run \`trails diff\``] : []),
  ].join('\n');
};

/** A change to a trail's current input or output, not to one of its versions. */
const CURRENT_SCHEMA_CHANGE = /^(?:required )?(?:input|output) /iu;

/**
 * Say why a trail that kept its old contract as a version is still held:
 * versions are opt-in, so a caller that names none gets the new contract.
 *
 * Only a trail whose every break is in its current input or output gets the
 * note. A version entry does not undo a change in visibility or scopes, and a
 * version that lost support breaks only the callers that ask for it.
 */
const versionEntryNote = (
  changes: readonly TopoGraphBreakingChange[]
): string => {
  const trails = Map.groupBy(
    changes.filter(({ kind }) => kind === 'trail'),
    ({ id }) => id
  );
  return [...trails.values()].some((breaks) =>
    breaks.every(({ detail }) => CURRENT_SCHEMA_CHANGE.test(detail))
  )
    ? '\nA version entry keeps an old input or output for callers that ask for that version. The compile still needs --force, because a caller that names no version gets the new contract.'
    : '';
};

const prepareStoredExportArtifacts = async (
  storedExport: StoredTopoExport,
  rootDir: string,
  options?: { readonly force?: boolean | undefined }
): Promise<{
  readonly hash: string;
  readonly topoGraph: TopoGraph;
}> => {
  const previousTopo = await readPreviousCommittedTopo(rootDir);
  const nextTopo = JSON.parse(storedExport.topoGraphJson) as TopoGraph;
  const diff =
    previousTopo === null
      ? undefined
      : deriveTopoGraphDiff(previousTopo, nextTopo);
  if (
    previousTopo !== null &&
    diff !== undefined &&
    diff.breaking.length > 0 &&
    !options?.force
  ) {
    const changes = deriveTopoGraphBreakingChanges(previousTopo, nextTopo);
    throw new ConflictError(
      `Topo contains ${diff.breaking.length} breaking change(s). Revert the change, or rerun with --force to accept it.\n${listBreakingChanges(changes)}${versionEntryNote(changes)}`
    );
  }

  const topoGraphBase =
    previousTopo === null
      ? nextTopo
      : carryForwardTopoGraphForces(previousTopo, nextTopo);
  const topoGraph =
    diff === undefined || diff.breaking.length === 0
      ? topoGraphBase
      : annotateTopoGraphForces(topoGraphBase, diff.breaking);
  const hash = deriveTopoGraphHash(topoGraph);

  return {
    hash,
    topoGraph,
  };
};

const LOCK_FILE = 'trails.lock';

const LEGACY_COMMITTED_ARTIFACTS = [
  '.trails/topo.lock',
  '.trails/trails.lock',
] as const;

interface StagedLockArtifacts {
  readonly changes: ProjectFileChanges;
  readonly hash: string;
}

/** Stage the lock and the removal of its old locations, without writing. */
const stageLockArtifacts = async (
  files: ProjectFiles,
  storedExport: StoredTopoExport,
  rootDir: string,
  options?: { readonly force?: boolean | undefined }
): Promise<Result<StagedLockArtifacts, Error>> => {
  const prepared = await prepareStoredExportArtifacts(
    storedExport,
    rootDir,
    options
  );

  const lockManifest = JSON.parse(
    storedExport.lockManifestJson
  ) as LockManifest;
  // Omit wallclock provenance from the committed artifact so recompiling the
  // same sources yields byte-identical lock files; the hash never covered it.
  const { generatedAt: _generatedAt, ...committedTopoGraph } =
    prepared.topoGraph;
  const lock = serializeTrailsLock({
    scope: lockManifest.scope,
    summary: {
      entities: prepared.topoGraph.entries.filter(
        (entry) => entry.kind === 'entity'
      ).length,
      resources: prepared.topoGraph.entries.filter(
        (entry) => entry.kind === 'resource'
      ).length,
      signals: prepared.topoGraph.entries.filter(
        (entry) => entry.kind === 'signal'
      ).length,
      trails: prepared.topoGraph.entries.filter(
        (entry) => entry.kind === 'trail'
      ).length,
    },
    topoGraph: committedTopoGraph,
    topoGraphHash: prepared.hash,
    version: TRAILS_LOCK_SCHEMA_VERSION,
  } as TrailsLock);
  const opened = files.open(rootDir);
  if (opened.isErr()) {
    return opened;
  }
  const changes = opened.value;
  const staged = [
    changes.write(LOCK_FILE, lock),
    ...LEGACY_COMMITTED_ARTIFACTS.map((path) => changes.remove(path)),
  ];
  for (const result of staged) {
    if (result.isErr()) {
      return result;
    }
  }
  return Result.ok({ changes, hash: prepared.hash });
};

export interface TopoExportOptions {
  readonly files: ProjectFiles;
  readonly force?: boolean | undefined;
  readonly overlays?: OverlaysOption | undefined;
  readonly rootDir?: string;
  readonly state: LocalState;
}

/** Save a snapshot of the topo, then write the committed lock from it. */
export const exportCurrentTopo = async (
  app: Topo,
  { files, force, overlays, rootDir: requestedRoot, state }: TopoExportOptions
): Promise<Result<TopoExportReport, Error>> => {
  const rootDir = deriveRootDir(requestedRoot);
  try {
    const candidate = deriveCurrentTopoExport(app, { overlays, rootDir });
    if (candidate.isErr()) {
      return candidate;
    }
    // Refuse a bad lock, a breaking change or an unusable path before anything
    // is saved.
    const staged = await stageLockArtifacts(files, candidate.value, rootDir, {
      force,
    });
    if (staged.isErr()) {
      return staged;
    }
    const persisted = state.change(rootDir, (db) =>
      persistAndReadStoredExport(app, db, rootDir, { overlays })
    );
    if (persisted.isErr()) {
      return Result.err(mapTopoExportError(persisted.error));
    }
    const { changes, hash } = staged.value;
    const committed = changes.commit();
    return committed.isErr()
      ? committed
      : Result.ok({
          hash,
          lockPath: join(rootDir, LOCK_FILE),
          snapshot: persisted.value.snapshot,
        });
  } catch (error: unknown) {
    return Result.err(mapTopoExportError(error));
  }
};
