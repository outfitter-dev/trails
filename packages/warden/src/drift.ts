/**
 * Trails lock drift detection.
 *
 * Compares the committed `trails.lock` TopoGraph hash against a freshly
 * generated TopoGraph hash to detect when the trail topology changed without
 * updating the committed resolved truth.
 */

import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { Topo } from '@ontrails/core';
import {
  deriveTrailsDir,
  NotFoundError,
  ValidationError,
} from '@ontrails/core';
import {
  collectTopoGraphOverlays,
  createTopoStore,
  deriveTopoGraph,
  deriveTopoGraphHash,
  isTopoArtifactRegenerationError,
  readLockManifest,
  readTopoGraph,
  readTrailsLock,
  stripTopoGraphForces,
} from '@ontrails/topography';
import type {
  DeriveTopoGraphOptions,
  LockManifestSummary,
  TopoGraph,
  TopoGraphEntry,
} from '@ontrails/topography';

/**
 * Derive options `checkDrift` accepts so the fresh comparison graph carries
 * the same app-module overlays the committed lock embeds.
 *
 * @example
 * ```ts
 * import type { CheckDriftOptions } from '@ontrails/warden';
 *
 * const options: CheckDriftOptions = { overlays: lease.overlays };
 * ```
 */
export interface CheckDriftOptions extends Pick<
  DeriveTopoGraphOptions,
  'overlays'
> {
  /** Config-owned app identity that a committed app-local lock must match when bound. */
  readonly expectedAppId?: string | undefined;
}

/**
 * Result of a drift check comparing committed trails.lock against the current state.
 */
export interface DriftResult {
  /** Why drift could not be computed for the established graph, when blocked. */
  readonly blockedReason?: string | undefined;
  /** Whether the committed lock is out of date */
  readonly stale: boolean;
  /** Contract hash of the verified committed graph, or null if unavailable */
  readonly committedHash: string | null;
  /** Hash computed from the current trail topology */
  readonly currentHash: string;
  /**
   * Overlay namespaces whose committed facts differ from the freshly derived
   * facts, sorted lexicographically. Present only when the lock is stale and
   * the caller supplied a topo plus derive options.
   */
  readonly driftedOverlayNamespaces?: readonly string[] | undefined;
}

interface BlockedLockRead {
  readonly drift: DriftResult;
  readonly kind: 'blocked-lock-read';
}

interface CommittedLock {
  readonly contractHash: string;
  readonly graph: TopoGraph;
}

interface VerifyAppLockIdentityOptions {
  readonly enforceAppLocal?: boolean | undefined;
  readonly expectedAppId?: string | undefined;
  readonly requireAppScope?: boolean | undefined;
}

const blockedDrift = (reason: string): DriftResult => ({
  blockedReason: reason,
  committedHash: null,
  currentHash: 'blocked',
  stale: true,
});

const blockedLockRead = (reason: string): BlockedLockRead => ({
  drift: blockedDrift(reason),
  kind: 'blocked-lock-read',
});

const countEntriesByKind = (
  entries: readonly TopoGraphEntry[],
  kind: TopoGraphEntry['kind']
): number => entries.filter((entry) => entry.kind === kind).length;

const summaryMatchesGraph = (
  summary: LockManifestSummary,
  graph: TopoGraph
): boolean =>
  summary.entities === countEntriesByKind(graph.entries, 'entity') &&
  summary.resources === countEntriesByKind(graph.entries, 'resource') &&
  summary.signals === countEntriesByKind(graph.entries, 'signal') &&
  summary.trails === countEntriesByKind(graph.entries, 'trail');

const verifyExpectedAppIdentity = (
  graph: TopoGraph,
  scope: Readonly<Record<string, unknown>>,
  summary: LockManifestSummary | undefined,
  options?: VerifyAppLockIdentityOptions | undefined
): BlockedLockRead | undefined => {
  if (
    options === undefined ||
    (options.enforceAppLocal !== true && options.expectedAppId === undefined)
  ) {
    return undefined;
  }
  const { expectedAppId, requireAppScope = true } = options;
  const label = expectedAppId ?? '<unspecified>';
  if (expectedAppId !== undefined) {
    const actualAppId = scope['app'];
    const libraryAppId = graph.library?.app;
    const invalidScopeApp = requireAppScope
      ? actualAppId !== expectedAppId
      : actualAppId !== undefined && actualAppId !== expectedAppId;
    if (
      invalidScopeApp ||
      (libraryAppId !== undefined && libraryAppId !== expectedAppId)
    ) {
      return blockedLockRead(
        libraryAppId !== undefined && libraryAppId !== expectedAppId
          ? `Saved artifact identity mismatch for Config-owned app "${label}": lock scope declares ${JSON.stringify(actualAppId)} and library app declares ${JSON.stringify(libraryAppId)}. Regenerate with \`trails compile --app ${label}\`.`
          : `Saved artifact identity mismatch for Config-owned app "${label}": lock scope declares ${JSON.stringify(actualAppId)}. Regenerate with \`trails compile --app ${label}\`.`
      );
    }
  }
  if (graph.workspace !== undefined) {
    return blockedLockRead(
      `Saved artifact for Config-owned app "${label}" carries legacy aggregate workspace metadata instead of an app-local lock. Regenerate with \`trails compile --app ${label}\`.`
    );
  }
  if (summary === undefined || !summaryMatchesGraph(summary, graph)) {
    return blockedLockRead(
      `Saved artifact summary does not match committed graph content for Config-owned app "${label}". Regenerate with \`trails compile --app ${label}\`.`
    );
  }
  return undefined;
};

const verifyCommittedGraph = (
  graph: TopoGraph | null,
  artifactHash: string,
  scope: Readonly<Record<string, unknown>>,
  summary?: LockManifestSummary | undefined,
  identityOptions?: VerifyAppLockIdentityOptions | undefined
): BlockedLockRead | CommittedLock => {
  if (graph === null) {
    return blockedLockRead(
      'trails.lock references a missing topo.lock artifact. Regenerate with `trails compile`.'
    );
  }
  if (deriveTopoGraphHash(graph) !== artifactHash) {
    return blockedLockRead(
      'trails.lock topo.lock artifact hash does not match the committed graph. Regenerate with `trails compile`.'
    );
  }
  const identityMismatch = verifyExpectedAppIdentity(
    graph,
    scope,
    summary,
    identityOptions
  );
  if (identityMismatch !== undefined) {
    return identityMismatch;
  }
  return {
    contractHash: deriveTopoGraphHash(stripTopoGraphForces(graph)),
    graph,
  };
};

const readCommittedLock = async (
  rootDir: string,
  identityOptions?: VerifyAppLockIdentityOptions | undefined
): Promise<BlockedLockRead | CommittedLock | null> => {
  try {
    if (!(existsSync(rootDir) && statSync(rootDir).isDirectory())) {
      return null;
    }
    const rootLock = await readTrailsLock({ dir: rootDir });
    if (rootLock !== null) {
      return verifyCommittedGraph(
        rootLock.topoGraph,
        rootLock.topoGraphHash,
        rootLock.scope,
        rootLock.summary,
        identityOptions
      );
    }
    const dir = deriveTrailsDir({ rootDir });
    const manifest = await readLockManifest({ dir });
    if (manifest === null) {
      return null;
    }
    const artifact = manifest.artifacts.find(
      (entry) => entry.role === 'topo' && entry.path === 'topo.lock'
    );
    if (artifact === undefined) {
      return blockedLockRead(
        'trails.lock does not contain a topo.lock artifact. Regenerate with `trails compile`.'
      );
    }
    const graph = existsSync(join(dir, 'topo.lock'))
      ? await readTopoGraph({ dir })
      : null;
    return verifyCommittedGraph(
      graph,
      artifact.sha256,
      manifest.scope,
      manifest.summary,
      identityOptions
    );
  } catch (error) {
    if (isTopoArtifactRegenerationError(error)) {
      return blockedLockRead(error.message);
    }
    throw error;
  }
};

export interface ReadVerifiedAppGraphOptions {
  readonly expectedAppId?: string | undefined;
  readonly requireAppScope?: boolean | undefined;
}

const isBlockedLockRead = (
  result: BlockedLockRead | CommittedLock | null
): result is BlockedLockRead =>
  result !== null && 'kind' in result && result.kind === 'blocked-lock-read';

/**
 * Read a hash-verified, app-owned committed TopoGraph without mutating locks.
 *
 * Returns `undefined` when the lock is missing, corrupt, hash-mismatched,
 * carries legacy workspace metadata, or belongs to a different app identity.
 */
export const readVerifiedAppGraph = async (
  rootDir: string,
  options: ReadVerifiedAppGraphOptions = {}
): Promise<TopoGraph | undefined> => {
  let committed: BlockedLockRead | CommittedLock | null;
  try {
    committed = await readCommittedLock(rootDir, {
      enforceAppLocal: true,
      expectedAppId: options.expectedAppId,
      requireAppScope: options.requireAppScope ?? false,
    });
  } catch (error) {
    if (
      !(error instanceof ValidationError) &&
      !isTopoArtifactRegenerationError(error)
    ) {
      throw error;
    }
    return;
  }
  if (committed === null || isBlockedLockRead(committed)) {
    return;
  }
  return committed.graph;
};

/**
 * Say why an app's committed lock cannot be trusted, or return `undefined`.
 *
 * A lock that is missing or stale is still honest evidence, so neither counts.
 * An unreadable lock, one that fails its own hash or summary, and one that
 * belongs to a different app do.
 */
export const invalidAppLockReason = async (
  rootDir: string,
  expectedAppId: string
): Promise<string | undefined> => {
  try {
    const committed = await readCommittedLock(rootDir, {
      enforceAppLocal: true,
      expectedAppId,
      requireAppScope: true,
    });
    return isBlockedLockRead(committed)
      ? committed.drift.blockedReason
      : undefined;
  } catch (error) {
    if (error instanceof ValidationError) {
      return error.message;
    }
    throw error;
  }
};

/**
 * Name the overlay namespaces whose committed facts drifted from the freshly
 * derived facts. Compares canonical JSON per namespace across the union of
 * committed and current namespaces; returns a sorted list.
 */
const collectDriftedOverlayNamespaces = (
  graph: TopoGraph | null,
  topo: Topo,
  options: CheckDriftOptions
): readonly string[] => {
  const committed = graph?.overlays;
  const current = collectTopoGraphOverlays(topo, options.overlays);
  const namespaces = new Set([
    ...Object.keys(committed ?? {}),
    ...Object.keys(current ?? {}),
  ]);
  return [...namespaces]
    .filter(
      (namespace) =>
        JSON.stringify(committed?.[namespace]) !==
        JSON.stringify(current?.[namespace])
    )
    .toSorted();
};

/**
 * Format a stale drift result into one human-readable sentence.
 *
 * Names the drifted overlay namespaces when the drift check identified them,
 * and always points at `trails compile` as the remediation.
 *
 * @example
 * ```ts
 * import { staleDriftMessage } from './drift.js';
 *
 * staleDriftMessage({
 *   committedHash: 'aaa',
 *   currentHash: 'bbb',
 *   driftedOverlayNamespaces: ['surfaces'],
 *   stale: true,
 * });
 * // => 'trails.lock is stale — drifted overlay namespaces: surfaces (regenerate with `trails compile`)'
 * ```
 */
export const staleDriftMessage = (drift: DriftResult): string => {
  const namespaces = drift.driftedOverlayNamespaces;
  const detail =
    namespaces !== undefined && namespaces.length > 0
      ? ` — drifted overlay namespaces: ${namespaces.join(', ')}`
      : '';
  return `trails.lock is stale${detail} (regenerate with \`trails compile\`)`;
};

/**
 * Check whether the committed trails.lock is stale compared to the current topology.
 *
 * When no topo is provided, returns a clean result (no drift detectable without runtime info).
 * When a topo is provided, `options.overlays` carries the app-module overlay
 * registrations so the fresh comparison graph embeds the same namespaced
 * facts the compile path writes into the committed lock.
 */
export const checkDrift = async (
  rootDir: string,
  topo?: Topo | undefined,
  options?: CheckDriftOptions | undefined
): Promise<DriftResult> => {
  try {
    const committed = await readCommittedLock(
      rootDir,
      options?.expectedAppId === undefined
        ? undefined
        : {
            enforceAppLocal: true,
            expectedAppId: options.expectedAppId,
            requireAppScope: true,
          }
    );
    if (isBlockedLockRead(committed)) {
      return committed.drift;
    }
    const graph = committed?.graph ?? null;
    const committedHash = committed?.contractHash ?? null;
    const readStoredHash = (): string | undefined => {
      try {
        return createTopoStore({ rootDir }).exports.get()?.topoGraphHash;
      } catch (error) {
        if (error instanceof NotFoundError) {
          return;
        }
        throw error;
      }
    };
    const currentHash =
      topo === undefined
        ? (readStoredHash() ?? 'unknown')
        : deriveTopoGraphHash(deriveTopoGraph(topo, options));
    const stale =
      committedHash !== null &&
      currentHash !== 'unknown' &&
      committedHash !== currentHash;
    const driftedOverlayNamespaces =
      stale && topo !== undefined && options !== undefined
        ? collectDriftedOverlayNamespaces(graph, topo, options)
        : undefined;

    return {
      committedHash,
      currentHash,
      ...(driftedOverlayNamespaces === undefined ||
      driftedOverlayNamespaces.length === 0
        ? {}
        : { driftedOverlayNamespaces }),
      stale,
    };
  } catch (error) {
    if (
      !(error instanceof ValidationError) &&
      !isTopoArtifactRegenerationError(error)
    ) {
      throw error;
    }

    return blockedDrift(error.message);
  }
};
