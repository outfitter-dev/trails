/** How a fact came to be known: authored, derived, inferred, or observed. */
export type WayfinderFactCategory =
  | 'authored'
  | 'derived'
  | 'inferred'
  | 'observed';

/**
 * Kind of saved artifact that Wayfinder reads: the lock manifest, topo graph,
 * or topo store.
 */
export type WayfinderArtifactKind = 'lockManifest' | 'topoGraph' | 'topoStore';

/**
 * The saved artifact a fact was read from, with its path and schema version
 * when known.
 */
export interface WayfinderArtifactSource {
  readonly kind: WayfinderArtifactKind;
  readonly path?: string | undefined;
  readonly schemaVersion?: number | undefined;
}

/**
 * The part of a topo that a fact was derived from, optionally down to one
 * field.
 */
export interface WayfinderContractRef {
  readonly id: string;
  readonly kind:
    | 'entity'
    | 'trailhead'
    | 'resource'
    | 'signal'
    | 'topo'
    | 'trail';
  readonly field?: string | undefined;
}

/** Status when all saved artifacts are present and agree with each other. */
export interface WayfinderArtifactStatusFresh {
  readonly status: 'fresh';
}

/**
 * Status when one or more saved artifacts do not exist, with the missing ones
 * listed.
 */
export interface WayfinderArtifactStatusMissing {
  readonly artifacts: readonly WayfinderArtifactKind[];
  readonly status: 'missing';
}

/**
 * One mismatch that makes saved artifacts stale, with the expected and actual
 * values when there are any.
 */
export type WayfinderStaleReason =
  | {
      readonly actual: string;
      readonly expected: string;
      readonly reason: 'lock-manifest-hash-mismatch';
    }
  | {
      readonly actual: Readonly<Record<string, number>>;
      readonly expected: Readonly<Record<string, number>>;
      readonly reason: 'lock-manifest-summary-mismatch';
    }
  | {
      readonly reason: 'lock-manifest-topo-artifact-missing';
    }
  | {
      readonly actual: string;
      readonly expected: string;
      readonly reason: 'topo-store-hash-mismatch';
      readonly snapshotId: string;
    }
  | {
      readonly actual: string;
      readonly expected: string;
      readonly reason: 'topo-store-source-fingerprint-mismatch';
      readonly snapshotId: string;
    }
  | {
      readonly reason: 'topo-store-export-missing';
    };

/**
 * Status when saved artifacts disagree with each other or with the source, with
 * the reasons.
 */
export interface WayfinderArtifactStatusStale {
  readonly reasons: readonly WayfinderStaleReason[];
  readonly status: 'stale';
}

/**
 * Status when a saved artifact has a format this version cannot read, with a
 * recovery message.
 */
export interface WayfinderArtifactStatusSchemaVersionDrift {
  readonly artifact: WayfinderArtifactKind;
  readonly message: string;
  readonly status: 'schema-version-drift';
}

/**
 * Whether saved artifacts are fresh, missing, stale, or in an unsupported
 * format, with details.
 */
export type WayfinderArtifactStatus =
  | WayfinderArtifactStatusFresh
  | WayfinderArtifactStatusMissing
  | WayfinderArtifactStatusStale
  | WayfinderArtifactStatusSchemaVersionDrift;

/** Alias of `WayfinderArtifactStatusFresh`. */
export type WayfinderFreshnessFresh = WayfinderArtifactStatusFresh;
/** Alias of `WayfinderArtifactStatusMissing`. */
export type WayfinderFreshnessMissing = WayfinderArtifactStatusMissing;
/** Alias of `WayfinderArtifactStatusStale`. */
export type WayfinderFreshnessStale = WayfinderArtifactStatusStale;
/** Alias of `WayfinderArtifactStatusSchemaVersionDrift`. */
export type WayfinderFreshnessSchemaVersionDrift =
  WayfinderArtifactStatusSchemaVersionDrift;
/** Alias of `WayfinderArtifactStatus`. */
export type WayfinderFreshness = WayfinderArtifactStatus;

/** Whether the artifacts behind a fact are absent, aligned, or drifted. */
export type WayfinderFactDriftStatus = 'absent' | 'aligned' | 'drifted';

/**
 * Whether the artifacts behind a fact are missing or out of date, with the
 * reasons when known.
 */
export interface WayfinderFactDrift {
  readonly artifacts?: readonly WayfinderArtifactKind[] | undefined;
  readonly reasons?: readonly WayfinderStaleReason[] | undefined;
  readonly status: WayfinderFactDriftStatus;
}

/**
 * A value read by Wayfinder, with its source, category, and whether it may be
 * out of date.
 */
export interface WayfinderFact<TValue> {
  readonly artifactStatus: WayfinderArtifactStatus;
  readonly category: WayfinderFactCategory;
  readonly derivedFrom: WayfinderContractRef | null;
  readonly drift: WayfinderFactDrift;
  readonly source: WayfinderArtifactSource;
  readonly value: TValue;
}

/** Input for `wayfinderFact`, where `drift` is optional. */
export type WayfinderFactInput<TValue> = Omit<
  WayfinderFact<TValue>,
  'drift'
> & {
  readonly drift?: WayfinderFactDrift | undefined;
};

/**
 * Convert the status of saved artifacts into the drift recorded on a fact. Both
 * stale artifacts and unsupported formats become `drifted`.
 */
export const wayfinderDriftFromArtifactStatus = (
  artifactStatus: WayfinderArtifactStatus
): WayfinderFactDrift => {
  switch (artifactStatus.status) {
    case 'fresh': {
      return { status: 'aligned' };
    }
    case 'missing': {
      return {
        artifacts: artifactStatus.artifacts,
        status: 'absent',
      };
    }
    case 'schema-version-drift':
    case 'stale': {
      return {
        ...(artifactStatus.status === 'stale'
          ? { reasons: artifactStatus.reasons }
          : {}),
        status: 'drifted',
      };
    }
    default: {
      artifactStatus satisfies never;
      return { status: 'drifted' };
    }
  }
};

/**
 * Convert the status of saved artifacts into fact drift, exactly as
 * `wayfinderDriftFromArtifactStatus` does.
 */
export const wayfinderDriftFromFreshness = (
  artifactStatus: WayfinderArtifactStatus
): WayfinderFactDrift => wayfinderDriftFromArtifactStatus(artifactStatus);

/**
 * Build a Wayfinder fact, working out its drift from the artifact status when
 * you omit it.
 */
export const wayfinderFact = <TValue>(
  fact: WayfinderFactInput<TValue>
): WayfinderFact<TValue> => ({
  ...fact,
  drift: fact.drift ?? wayfinderDriftFromArtifactStatus(fact.artifactStatus),
});
