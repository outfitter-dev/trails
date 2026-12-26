/**
 * Semantic diffing of topo graphs.
 */

import { surfaceNames } from '@ontrails/core';

import { deriveTopoGraphForceIdentity } from './forces.js';
import { deriveTrailMetadataHash } from './hash.js';
import { deriveSchemaDiff } from './schema-diff.js';
import type { SchemaDiffSubject } from './schema-diff.js';
import type {
  DiffEntry,
  DiffResult,
  JsonSchema,
  TopoGraph,
  TopoGraphEntry,
  TopoGraphLayerReference,
  TopoGraphTrailheadEntry,
  TopoGraphForceEntry,
  TopoGraphVersionEntry,
} from './types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Severity = DiffEntry['severity'];

interface DetailAccumulator {
  /** The details that are breaking on their own. */
  readonly breaking: string[];
  readonly details: string[];
  severity: Severity;
}

const escalate = (acc: DetailAccumulator, severity: Severity): void => {
  const rank: Record<Severity, number> = { breaking: 2, info: 0, warning: 1 };
  if (rank[severity] > rank[acc.severity]) {
    acc.severity = severity;
  }
};

const emptyDetails = (): DetailAccumulator => ({
  breaking: [],
  details: [],
  severity: 'info',
});

const addDetail = (
  acc: DetailAccumulator,
  severity: Severity,
  message: string
): void => {
  acc.details.push(message);
  if (severity === 'breaking') {
    acc.breaking.push(message);
  }
  escalate(acc, severity);
};

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

const labelForKind = (kind: DiffEntry['kind']): string => {
  if (kind === 'trailhead') {
    return 'Trailhead';
  }
  if (kind === 'entity') {
    return 'Entity';
  }
  if (kind === 'resource') {
    return 'Resource';
  }
  if (kind === 'signal') {
    return 'Signal';
  }
  return 'Trail';
};

const stableStringify = (value: unknown): string =>
  JSON.stringify(value, (_key, nested) => {
    if (Array.isArray(nested)) {
      return [...nested].toSorted((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b))
      );
    }
    if (
      nested !== null &&
      typeof nested === 'object' &&
      !Array.isArray(nested)
    ) {
      return Object.fromEntries(Object.entries(nested).toSorted());
    }
    return nested;
  });

const normalizePermitForDiff = (
  permit: TopoGraphEntry['permit'] | undefined
): TopoGraphEntry['permit'] | 'undeclared' => {
  if (permit === undefined) {
    return 'undeclared';
  }
  if (permit === 'public') {
    return 'public';
  }
  return { scopes: [...new Set(permit.scopes)].toSorted() };
};

const permitScopes = (
  permit: TopoGraphEntry['permit'] | undefined
): ReadonlySet<string> | undefined =>
  permit === undefined || permit === 'public'
    ? undefined
    : new Set(permit.scopes);

const permitChangeSeverity = (
  prevPermit: TopoGraphEntry['permit'] | undefined,
  currPermit: TopoGraphEntry['permit'] | undefined
): Severity => {
  const prevScopes = permitScopes(prevPermit);
  const currScopes = permitScopes(currPermit);
  if (currScopes === undefined) {
    return 'warning';
  }
  if (prevScopes === undefined) {
    return 'breaking';
  }
  for (const scope of currScopes) {
    if (!prevScopes.has(scope)) {
      return 'breaking';
    }
  }
  return 'warning';
};

// ---------------------------------------------------------------------------
// Schema diffing
// ---------------------------------------------------------------------------

const SCHEMA_SUBJECTS = {
  entity: { label: 'entity', variance: 'invariant' },
  input: { label: 'input', variance: 'input' },
  output: { label: 'output', variance: 'output' },
  // A payload is sent by one side and read by another, so it has no safe direction.
  payload: { label: 'payload', variance: 'invariant' },
} as const satisfies Record<string, SchemaDiffSubject>;

/** Record every difference between two saved schemas, at any depth. */
const diffSchema = (
  acc: DetailAccumulator,
  subject: SchemaDiffSubject,
  prev: JsonSchema | undefined,
  curr: JsonSchema | undefined
): void => {
  for (const detail of deriveSchemaDiff(subject, prev, curr)) {
    addDetail(acc, detail.severity, detail.message);
  }
};

// ---------------------------------------------------------------------------
// Per-entry diffing
// ---------------------------------------------------------------------------

/** Diff surface additions and removals. */
const diffSurfaces = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const prevSurfaces = new Set(prev.surfaces);
  const currSurfaces = new Set(curr.surfaces);
  for (const surface of [...currSurfaces].toSorted()) {
    if (!prevSurfaces.has(surface)) {
      addDetail(acc, 'info', `Surface "${surface}" added`);
    }
  }
  for (const surface of [...prevSurfaces].toSorted()) {
    if (!currSurfaces.has(surface)) {
      addDetail(acc, 'breaking', `Surface "${surface}" removed`);
    }
  }
  const unrestrictedSurfaces = [...surfaceNames, 'library', 'tui'];
  const previousAllowed = new Set(
    prev.allowedSurfaces?.length ? prev.allowedSurfaces : unrestrictedSurfaces
  );
  const currentAllowed = new Set(
    curr.allowedSurfaces?.length ? curr.allowedSurfaces : unrestrictedSurfaces
  );
  for (const surface of [...currentAllowed].toSorted()) {
    if (!previousAllowed.has(surface)) {
      addDetail(acc, 'info', `Allowed surface "${surface}" added`);
    }
  }
  for (const surface of [...previousAllowed].toSorted()) {
    if (!currentAllowed.has(surface)) {
      addDetail(acc, 'breaking', `Allowed surface "${surface}" removed`);
    }
  }
};

/** Diff safety markers, description, and deprecation. */
const diffMetadata = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  if (prev.intent !== curr.intent) {
    addDetail(
      acc,
      'warning',
      `intent changed: ${String(prev.intent ?? 'write')} -> ${String(curr.intent ?? 'write')}`
    );
  }
  if (prev.idempotent !== curr.idempotent) {
    addDetail(
      acc,
      'warning',
      `idempotent changed: ${String(prev.idempotent ?? false)} -> ${String(curr.idempotent ?? false)}`
    );
  }
  if (prev.access !== curr.access) {
    addDetail(
      acc,
      'warning',
      `access changed: ${prev.access ?? 'unknown'} -> ${curr.access ?? 'unknown'}`
    );
  }
  if (prev.dryRunCapable !== curr.dryRunCapable) {
    addDetail(
      acc,
      'warning',
      `dryRunCapable changed: ${String(prev.dryRunCapable ?? false)} -> ${String(curr.dryRunCapable ?? false)}`
    );
  }
  const prevPermit = stableStringify(normalizePermitForDiff(prev.permit));
  const currPermit = stableStringify(normalizePermitForDiff(curr.permit));
  if (prevPermit !== currPermit) {
    addDetail(
      acc,
      permitChangeSeverity(prev.permit, curr.permit),
      `permit changed: ${prevPermit} -> ${currPermit}`
    );
  }
  if (prev.description !== curr.description) {
    addDetail(acc, 'info', 'Description updated');
  }
  if (!prev.deprecated && curr.deprecated) {
    const msg = curr.replacedBy
      ? `Deprecated (replaced by ${curr.replacedBy})`
      : 'Deprecated';
    addDetail(acc, 'warning', msg);
  } else if (prev.deprecated && !curr.deprecated) {
    addDetail(acc, 'info', 'Undeprecated');
  }
};

const diffCliPath = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const prevPath = prev.cli?.path.join(' ');
  const currPath = curr.cli?.path.join(' ');

  if (prevPath === currPath) {
    return;
  }

  // First-time CLI path recording (upgrade from a lockfile without paths)
  // is informational, not a breaking change.
  if (prevPath === undefined && currPath !== undefined) {
    addDetail(acc, 'info', `CLI path recorded: ${currPath}`);
    return;
  }

  addDetail(
    acc,
    'breaking',
    `CLI path changed: ${prevPath ?? '(none)'} -> ${currPath ?? '(none)'}`
  );
};

/** Build a composing-changed description from added/removed arrays. */
const buildComposesMessage = (added: string[], removed: string[]): string => {
  const parts: string[] = [];
  if (added.length > 0) {
    parts.push(`added "${added.join('", "')}"`);
  }
  if (removed.length > 0) {
    parts.push(`removed "${removed.join('", "')}"`);
  }
  return `Composes changed: ${parts.join(', ')}`;
};

const buildResourcesMessage = (added: string[], removed: string[]): string => {
  const parts: string[] = [];
  if (added.length > 0) {
    parts.push(`added "${added.join('", "')}"`);
  }
  if (removed.length > 0) {
    parts.push(`removed "${removed.join('", "')}"`);
  }
  return `Resources changed: ${parts.join(', ')}`;
};

const buildEntitiesMessage = (added: string[], removed: string[]): string => {
  const parts: string[] = [];
  if (added.length > 0) {
    parts.push(`added "${added.join('", "')}"`);
  }
  if (removed.length > 0) {
    parts.push(`removed "${removed.join('", "')}"`);
  }
  return `Entities changed: ${parts.join(', ')}`;
};

/** Diff composes arrays. */
const diffComposes = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const prevComposes = new Set(prev.composes);
  const currComposes = new Set(curr.composes);
  const added = [...currComposes]
    .filter((composedId) => !prevComposes.has(composedId))
    .toSorted();
  const removed = [...prevComposes]
    .filter((composedId) => !currComposes.has(composedId))
    .toSorted();
  if (added.length > 0 || removed.length > 0) {
    addDetail(acc, 'warning', buildComposesMessage(added, removed));
  }
};

/** Diff declared resource arrays on trail and resource entries. */
const diffResources = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const prevResources = new Set(prev.resources);
  const currResources = new Set(curr.resources);
  const added = [...currResources]
    .filter((resource) => !prevResources.has(resource))
    .toSorted();
  const removed = [...prevResources]
    .filter((resource) => !currResources.has(resource))
    .toSorted();
  if (added.length > 0 || removed.length > 0) {
    addDetail(acc, 'warning', buildResourcesMessage(added, removed));
  }
};

const isLiveVersionEntry = (entry: TopoGraphVersionEntry): boolean =>
  entry.status?.state !== 'archived';

const statusLabel = (
  status: TopoGraphVersionEntry['status'] | undefined
): string => status?.state ?? 'live';

const diffNumberSet = (
  acc: DetailAccumulator,
  label: string,
  previous: readonly number[] | undefined,
  current: readonly number[] | undefined,
  removedSeverity: Severity
): void => {
  const prevValues = new Set(previous);
  const currValues = new Set(current);
  const added = [...currValues]
    .filter((value) => !prevValues.has(value))
    .toSorted((left, right) => left - right);
  const removed = [...prevValues]
    .filter((value) => !currValues.has(value))
    .toSorted((left, right) => left - right);

  if (added.length > 0) {
    addDetail(acc, 'info', `${label} added: ${added.join(', ')}`);
  }
  if (removed.length > 0) {
    addDetail(acc, removedSeverity, `${label} removed: ${removed.join(', ')}`);
  }
};

const diffVersionSchemaFields = (
  acc: DetailAccumulator,
  version: string,
  prev: TopoGraphVersionEntry,
  curr: TopoGraphVersionEntry
): void => {
  const details = [
    ...deriveSchemaDiff(SCHEMA_SUBJECTS.input, prev.input, curr.input),
    ...deriveSchemaDiff(SCHEMA_SUBJECTS.output, prev.output, curr.output),
  ];
  for (const { message, severity } of details) {
    addDetail(acc, severity, `Version ${version} ${message}`);
  }
};

const diffVersionEntry = (
  acc: DetailAccumulator,
  version: string,
  prev: TopoGraphVersionEntry,
  curr: TopoGraphVersionEntry
): void => {
  if (prev.kind !== curr.kind) {
    addDetail(
      acc,
      'breaking',
      `Version ${version} kind changed: ${prev.kind} -> ${curr.kind}`
    );
  }

  const prevStatus = statusLabel(prev.status);
  const currStatus = statusLabel(curr.status);
  if (prevStatus !== currStatus) {
    addDetail(
      acc,
      currStatus === 'archived' ? 'warning' : 'info',
      `Version ${version} status changed: ${prevStatus} -> ${currStatus}`
    );
  }

  if (prev.marker !== curr.marker) {
    addDetail(
      acc,
      'info',
      `Version ${version} marker changed: ${prev.marker} -> ${curr.marker}`
    );
  }

  diffVersionSchemaFields(acc, version, prev, curr);
};

const diffVersionEntries = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  diffNumberSet(
    acc,
    'Supported versions',
    prev.supports,
    curr.supports,
    'breaking'
  );

  if (prev.version !== curr.version) {
    addDetail(
      acc,
      'info',
      `Current version changed: ${String(prev.version ?? '(none)')} -> ${String(curr.version ?? '(none)')}`
    );
  }

  if (prev.marker !== curr.marker) {
    addDetail(
      acc,
      'info',
      `Current marker changed: ${String(prev.marker ?? '(none)')} -> ${String(curr.marker ?? '(none)')}`
    );
  }

  const prevVersions = prev.versions ?? {};
  const currVersions = curr.versions ?? {};
  const versions = new Set([
    ...Object.keys(prevVersions),
    ...Object.keys(currVersions),
  ]);

  for (const version of [...versions].toSorted(
    (left, right) => Number(left) - Number(right)
  )) {
    const previous = prevVersions[version];
    const current = currVersions[version];
    if (previous === undefined && current !== undefined) {
      addDetail(
        acc,
        isLiveVersionEntry(current) ? 'warning' : 'info',
        `Version ${version} added (${statusLabel(current.status)})`
      );
      continue;
    }
    if (previous !== undefined && current === undefined) {
      addDetail(
        acc,
        isLiveVersionEntry(previous) ? 'breaking' : 'warning',
        `Version ${version} removed (${statusLabel(previous.status)})`
      );
      continue;
    }
    if (previous !== undefined && current !== undefined) {
      diffVersionEntry(acc, version, previous, current);
    }
  }
};

const diffVersionExampleCoverage = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const previousVersions = prev.versions ?? {};
  for (const [version, entry] of Object.entries(curr.versions ?? {}).toSorted(
    ([left], [right]) => Number(left) - Number(right)
  )) {
    if (!isLiveVersionEntry(entry)) {
      continue;
    }

    const previous = previousVersions[version];
    if (entry.exampleCount === 0 && previous === undefined) {
      addDetail(
        acc,
        'warning',
        `Live version ${version} added without examples`
      );
      continue;
    }

    if (
      previous !== undefined &&
      isLiveVersionEntry(previous) &&
      previous.exampleCount > 0 &&
      entry.exampleCount === 0
    ) {
      addDetail(
        acc,
        'warning',
        `Live version ${version} example coverage removed`
      );
      continue;
    }

    if (previous?.exampleCount !== entry.exampleCount) {
      addDetail(
        acc,
        'info',
        `Live version ${version} examples: ${previous?.exampleCount ?? 0} -> ${entry.exampleCount}`
      );
    }
  }
};

const diffForces = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const prevForces = new Map(
    (prev.forces ?? []).map((force) => [
      deriveTopoGraphForceIdentity(force),
      force,
    ])
  );
  const currForces = new Map(
    (curr.forces ?? []).map((force) => [
      deriveTopoGraphForceIdentity(force),
      force,
    ])
  );

  for (const [key, force] of [...currForces].toSorted(([left], [right]) =>
    left.localeCompare(right)
  )) {
    if (!prevForces.has(key)) {
      addDetail(
        acc,
        'warning',
        `Force event recorded: ${force.change} ${force.detail}`
      );
    }
  }

  for (const [key, force] of [...prevForces].toSorted(([left], [right]) =>
    left.localeCompare(right)
  )) {
    if (!currForces.has(key)) {
      addDetail(
        acc,
        'warning',
        `Force event removed: ${force.change} ${force.detail}`
      );
    }
  }
};

const forceDiffEntry = (
  force: TopoGraphForceEntry,
  direction: 'recorded' | 'removed'
): DiffEntry => ({
  change: 'modified',
  details: [`Force event ${direction}: ${force.change} ${force.detail}`],
  id: force.id,
  kind: force.kind,
  severity: 'warning',
});

const diffGraphForces = (prev: TopoGraph, curr: TopoGraph): DiffEntry[] => {
  const prevForces = new Map(
    (prev.forces ?? []).map((force) => [
      deriveTopoGraphForceIdentity(force),
      force,
    ])
  );
  const currForces = new Map(
    (curr.forces ?? []).map((force) => [
      deriveTopoGraphForceIdentity(force),
      force,
    ])
  );
  const entries: DiffEntry[] = [];

  for (const [key, force] of [...currForces].toSorted(([left], [right]) =>
    left.localeCompare(right)
  )) {
    if (!prevForces.has(key)) {
      entries.push(forceDiffEntry(force, 'recorded'));
    }
  }

  for (const [key, force] of [...prevForces].toSorted(([left], [right]) =>
    left.localeCompare(right)
  )) {
    if (!currForces.has(key)) {
      entries.push(forceDiffEntry(force, 'removed'));
    }
  }

  return entries;
};

const setDelta = (
  prevValues: readonly string[] | undefined,
  currValues: readonly string[] | undefined
): {
  readonly added: readonly string[];
  readonly removed: readonly string[];
} => {
  const prevSet = new Set(prevValues);
  const currSet = new Set(currValues);
  return {
    added: [...currSet].filter((value) => !prevSet.has(value)).toSorted(),
    removed: [...prevSet].filter((value) => !currSet.has(value)).toSorted(),
  };
};

const addSetChangeDetail = (
  acc: DetailAccumulator,
  label: string,
  previous: readonly string[] | undefined,
  current: readonly string[] | undefined,
  removedSeverity: Severity
): void => {
  const { added, removed } = setDelta(previous, current);
  if (added.length > 0) {
    addDetail(acc, 'info', `${label} added: "${added.join('", "')}"`);
  }
  if (removed.length > 0) {
    addDetail(
      acc,
      removedSeverity,
      `${label} removed: "${removed.join('", "')}"`
    );
  }
};

const diffTrailhead = (
  prev: TopoGraphTrailheadEntry,
  curr: TopoGraphTrailheadEntry
): DiffEntry | undefined => {
  const acc = emptyDetails();

  addSetChangeDetail(
    acc,
    'Trailhead member',
    prev.memberIds,
    curr.memberIds,
    'warning'
  );
  addSetChangeDetail(
    acc,
    'Trailhead surface',
    prev.surfaces,
    curr.surfaces,
    'warning'
  );

  if (prev.memberSetHash !== curr.memberSetHash) {
    addDetail(acc, 'warning', 'Trailhead member-set hash changed');
  }
  if (prev.description !== curr.description) {
    addDetail(acc, 'info', 'Description updated');
  }
  if (prev.visibility !== curr.visibility) {
    addDetail(
      acc,
      'warning',
      `visibility changed: ${String(prev.visibility ?? 'public')} -> ${String(curr.visibility ?? 'public')}`
    );
  }
  if (prev.descriptionStableThrough !== curr.descriptionStableThrough) {
    addDetail(acc, 'info', 'descriptionStableThrough updated');
  }
  if (prev.visibilityWideningAccepted !== curr.visibilityWideningAccepted) {
    addDetail(acc, 'info', 'visibilityWideningAccepted updated');
  }

  if (acc.details.length === 0) {
    return undefined;
  }

  return {
    change: 'modified',
    details: acc.details,
    id: curr.id,
    kind: 'trailhead',
    severity: acc.severity,
  };
};

const diffTrailheads = (prev: TopoGraph, curr: TopoGraph): DiffEntry[] => {
  const prevById = new Map(
    (prev.trailheads ?? []).map((trailhead) => [trailhead.id, trailhead])
  );
  const currById = new Map(
    (curr.trailheads ?? []).map((trailhead) => [trailhead.id, trailhead])
  );
  const entries: DiffEntry[] = [];

  for (const [id, trailhead] of [...currById.entries()].toSorted(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const previous = prevById.get(id);
    if (previous === undefined) {
      entries.push({
        change: 'added',
        details: [`Trailhead "${id}" added`],
        id,
        kind: 'trailhead',
        severity: 'info',
      });
      continue;
    }
    const diff = diffTrailhead(previous, trailhead);
    if (diff !== undefined) {
      entries.push(diff);
    }
  }

  for (const [id] of [...prevById.entries()].toSorted(([a], [b]) =>
    a.localeCompare(b)
  )) {
    if (!currById.has(id)) {
      entries.push({
        change: 'removed',
        details: [`Trailhead "${id}" removed`],
        id,
        kind: 'trailhead',
        severity: 'warning',
      });
    }
  }

  return entries;
};

/** Diff declared entity arrays on trail entries. */
const diffEntities = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const prevEntities = new Set(prev.entities);
  const currEntities = new Set(curr.entities);
  const added = [...currEntities]
    .filter((entity) => !prevEntities.has(entity))
    .toSorted();
  const removed = [...prevEntities]
    .filter((entity) => !currEntities.has(entity))
    .toSorted();
  if (added.length > 0 || removed.length > 0) {
    addDetail(acc, 'warning', buildEntitiesMessage(added, removed));
  }
};

const diffEntitySchema = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  diffSchema(acc, SCHEMA_SUBJECTS.entity, prev.schema, curr.schema);

  if (prev.identity !== curr.identity) {
    addDetail(
      acc,
      'breaking',
      `Entity identity changed: ${String(prev.identity ?? '(none)')} -> ${String(curr.identity ?? '(none)')}`
    );
  }
};

const referenceLabel = (reference: {
  readonly entity: string;
  readonly field: string;
  readonly identity: string;
}): string => `${reference.field}:${reference.entity}.${reference.identity}`;

const diffEntityReferences = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const prevReferences = new Set(
    (prev.references ?? []).map((reference) => referenceLabel(reference))
  );
  const currReferences = new Set(
    (curr.references ?? []).map((reference) => referenceLabel(reference))
  );
  const added = [...currReferences]
    .filter((reference) => !prevReferences.has(reference))
    .toSorted();
  const removed = [...prevReferences]
    .filter((reference) => !currReferences.has(reference))
    .toSorted();

  if (added.length > 0) {
    addDetail(
      acc,
      'warning',
      `Entity references added: "${added.join('", "')}"`
    );
  }

  if (removed.length > 0) {
    addDetail(
      acc,
      'breaking',
      `Entity references removed: "${removed.join('", "')}"`
    );
  }
};

const EMPTY_LAYER_INPUT: JsonSchema = { properties: {}, type: 'object' };

const layerKey = (reference: TopoGraphLayerReference): string =>
  JSON.stringify([reference.scope, reference.name]);

/** A layer that only changed scope still adds the same input to the trail. */
const layerInOtherScope = (
  reference: TopoGraphLayerReference,
  from: ReadonlyMap<string, TopoGraphLayerReference>,
  to: ReadonlyMap<string, TopoGraphLayerReference>
): TopoGraphLayerReference | undefined =>
  [...to].find(
    ([key, candidate]) => candidate.name === reference.name && !from.has(key)
  )?.[1];

const layersByKey = (
  entry: TopoGraphEntry
): ReadonlyMap<string, TopoGraphLayerReference> =>
  new Map(
    (entry.layers ?? []).map((reference) => [layerKey(reference), reference])
  );

/**
 * Diff the layers wrapped around a trail and the input each one adds to it.
 *
 * A layer's input is rendered beside the trail's own on every surface, so it
 * is compared as input. A layer that declares none is compared as an empty
 * object, which reports each field of an attached or detached layer by name.
 */
const diffLayers = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  const prevLayers = layersByKey(prev);
  const currLayers = layersByKey(curr);
  const keys = new Set([...prevLayers.keys(), ...currLayers.keys()]);
  for (const key of [...keys].toSorted()) {
    const before = prevLayers.get(key);
    const after = currLayers.get(key);
    const reference = after ?? before;
    if (reference === undefined) {
      continue;
    }
    const name = JSON.stringify(reference.name);
    if (before === undefined || after === undefined) {
      addDetail(
        acc,
        'warning',
        `Layer ${name} ${after === undefined ? 'detached' : 'attached'} (${reference.scope} scope)`
      );
    }
    const movedTo =
      after ?? layerInOtherScope(reference, prevLayers, currLayers);
    const movedFrom =
      before ?? layerInOtherScope(reference, currLayers, prevLayers);
    if (after === undefined && movedTo !== undefined) {
      // Compared once, where the layer is attached.
      continue;
    }
    diffSchema(
      acc,
      { label: `layer ${name} input`, variance: 'input' },
      movedFrom?.input ?? EMPTY_LAYER_INPUT,
      after?.input ?? EMPTY_LAYER_INPUT
    );
  }
};

const diffTrailEntryDetails = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry
): void => {
  diffSchema(
    acc,
    curr.kind === 'signal' ? SCHEMA_SUBJECTS.payload : SCHEMA_SUBJECTS.input,
    prev.input,
    curr.input
  );
  diffSchema(acc, SCHEMA_SUBJECTS.output, prev.output, curr.output);
  diffLayers(acc, prev, curr);
  diffCliPath(acc, prev, curr);
  diffComposes(acc, prev, curr);
  diffEntities(acc, prev, curr);
  diffResources(acc, prev, curr);
  diffVersionEntries(acc, prev, curr);
  diffVersionExampleCoverage(acc, prev, curr);
  diffForces(acc, prev, curr);

  // Breaking details become persisted force reasons, not annotations.
  if (
    acc.severity !== 'breaking' &&
    curr.kind === 'trail' &&
    prev.meta !== curr.meta &&
    deriveTrailMetadataHash(prev.meta) !== deriveTrailMetadataHash(curr.meta)
  ) {
    addDetail(acc, 'info', 'Trail metadata changed');
  }
};

type LibraryExclusions = ReadonlyMap<string, string>;

interface DiffContext {
  /** Why each trail is missing from the library surface, per saved graph. */
  readonly currExclusions: LibraryExclusions | undefined;
  readonly prevExclusions: LibraryExclusions | undefined;
}

const libraryExclusions = (graph: TopoGraph): LibraryExclusions | undefined =>
  graph.library === undefined
    ? undefined
    : new Map(
        graph.library.excluded.map((exclusion) => [
          exclusion.trailId,
          exclusion.reason,
        ])
      );

/**
 * Diff a trail's visibility.
 *
 * A trail entry does not carry its visibility. The library derivation records
 * `internal` for a trail it leaves out for that reason alone, so a trail that
 * moves between that and no exclusion changed visibility. A trail left out as
 * a draft or for its activation sources says nothing either way, and neither
 * does a graph saved without library facts.
 */
const diffVisibility = (
  acc: DetailAccumulator,
  curr: TopoGraphEntry,
  context: DiffContext
): void => {
  const { currExclusions, prevExclusions } = context;
  if (
    curr.kind !== 'trail' ||
    prevExclusions === undefined ||
    currExclusions === undefined
  ) {
    return;
  }
  const before = prevExclusions.get(curr.id);
  const after = currExclusions.get(curr.id);
  if (before === undefined && after === 'internal') {
    addDetail(acc, 'breaking', 'visibility changed: public -> internal');
  } else if (before === 'internal' && after === undefined) {
    addDetail(acc, 'info', 'visibility changed: internal -> public');
  }
};

const diffEntryDetails = (
  acc: DetailAccumulator,
  prev: TopoGraphEntry,
  curr: TopoGraphEntry,
  context: DiffContext
): void => {
  diffSurfaces(acc, prev, curr);
  diffVisibility(acc, curr, context);
  diffMetadata(acc, prev, curr);

  if (curr.kind === 'entity') {
    diffEntitySchema(acc, prev, curr);
    diffEntityReferences(acc, prev, curr);
    return;
  }

  diffTrailEntryDetails(acc, prev, curr);
};

const diffEntry = (
  prev: TopoGraphEntry,
  curr: TopoGraphEntry,
  context: DiffContext
): DiffEntry | undefined => {
  const acc = emptyDetails();

  diffEntryDetails(acc, prev, curr, context);

  if (acc.details.length === 0) {
    return undefined;
  }

  return {
    change: 'modified',
    details: acc.details,
    id: curr.id,
    kind: curr.kind,
    severity: acc.severity,
  };
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

type EntriesByKey = ReadonlyMap<string, TopoGraphEntry>;

/**
 * Key entries by kind and id. A trail may share its id with a resource or a
 * signal, and each must be matched with its own previous entry.
 */
const entriesByKey = (graph: TopoGraph): EntriesByKey =>
  new Map(
    graph.entries.map((entry) => [
      JSON.stringify([entry.kind, entry.id]),
      entry,
    ])
  );

/** Find entries added in curr that don't exist in prev. */
const findAdded = (
  prevByKey: EntriesByKey,
  currByKey: EntriesByKey
): DiffEntry[] =>
  [...currByKey.entries()]
    .filter(([key]) => !prevByKey.has(key))
    .map(([, entry]) => ({
      change: 'added' as const,
      details: [`${labelForKind(entry.kind)} "${entry.id}" added`],
      id: entry.id,
      kind: entry.kind,
      severity: 'info' as const,
    }));

/** Find entries removed from prev that don't exist in curr. */
const findRemoved = (
  prevByKey: EntriesByKey,
  currByKey: EntriesByKey
): DiffEntry[] =>
  [...prevByKey.entries()]
    .filter(([key]) => !currByKey.has(key))
    .map(([, entry]) => ({
      change: 'removed' as const,
      details: [`${labelForKind(entry.kind)} "${entry.id}" removed`],
      id: entry.id,
      kind: entry.kind,
      severity: 'breaking' as const,
    }));

/** Find entries modified between prev and curr. */
const findModified = (
  prevByKey: EntriesByKey,
  currByKey: EntriesByKey,
  context: DiffContext
): DiffEntry[] => {
  const results: DiffEntry[] = [];
  for (const [key, currEntry] of currByKey) {
    const prevEntry = prevByKey.get(key);
    if (prevEntry) {
      const diff = diffEntry(prevEntry, currEntry, context);
      if (diff) {
        results.push(diff);
      }
    }
  }
  return results;
};

const diffContext = (prev: TopoGraph, curr: TopoGraph): DiffContext => ({
  currExclusions: libraryExclusions(curr),
  prevExclusions: libraryExclusions(prev),
});

/** Collect all diff entries (added, removed, modified) between two graphs. */
const collectDiffEntries = (prev: TopoGraph, curr: TopoGraph): DiffEntry[] => {
  const prevByKey = entriesByKey(prev);
  const currByKey = entriesByKey(curr);
  return [
    ...findAdded(prevByKey, currByKey),
    ...findRemoved(prevByKey, currByKey),
    ...findModified(prevByKey, currByKey, diffContext(prev, curr)),
    ...diffGraphForces(prev, curr),
    ...diffTrailheads(prev, curr),
  ];
};

/**
 * Compare two topo graphs and rate each change as info, warning, or breaking.
 *
 * Each entry takes the highest severity among its changes. For example:
 * - `info`: new trail, optional field added, output field added, an input that
 *   accepts more, an output that may carry less, description change
 * - `warning`: safety marker change, deprecation, composing change, changed
 *   default, layer attached or detached
 * - `breaking`: trail removed or made internal, field removed, an input that
 *   accepts less (required field added, enum value or union member removed),
 *   an output that may carry more (field made optional, enum value or union
 *   member added), an entity schema or signal payload changed in either
 *   direction, an incomparable type change, surface removed
 *
 * Input, output, entity, signal payload and layer input schemas are compared
 * at every depth. A schema difference that cannot be classified is breaking,
 * and so is a change between a typed field and one the saved schema states no
 * type for.
 *
 * Entries are sorted by ID.
 */
export const deriveTopoGraphDiff = (
  prev: TopoGraph,
  curr: TopoGraph
): DiffResult => {
  const sorted = collectDiffEntries(prev, curr).toSorted((a, b) =>
    a.id.localeCompare(b.id)
  );

  const breaking = sorted.filter((e) => e.severity === 'breaking');
  const warnings = sorted.filter((e) => e.severity === 'warning');
  const info = sorted.filter((e) => e.severity === 'info');

  return {
    breaking,
    entries: sorted,
    hasBreaking: breaking.length > 0,
    info,
    warnings,
  };
};

/** One breaking difference between two topo graphs. */
export interface TopoGraphBreakingChange {
  readonly detail: string;
  readonly id: string;
  readonly kind: DiffEntry['kind'];
}

/**
 * List the differences between two topo graphs that are breaking on their own.
 *
 * An entry of `deriveTopoGraphDiff` takes its highest severity, so a breaking
 * entry can also describe harmless changes. This leaves those out.
 */
export const deriveTopoGraphBreakingChanges = (
  prev: TopoGraph,
  curr: TopoGraph
): readonly TopoGraphBreakingChange[] => {
  const prevByKey = entriesByKey(prev);
  const currByKey = entriesByKey(curr);
  const context = diffContext(prev, curr);
  return deriveTopoGraphDiff(prev, curr).breaking.flatMap(
    ({ details, id, kind }) => {
      const key = JSON.stringify([kind, id]);
      const before = prevByKey.get(key);
      const after = currByKey.get(key);
      if (before === undefined || after === undefined) {
        return details.map((detail) => ({ detail, id, kind }));
      }
      const acc = emptyDetails();
      diffEntryDetails(acc, before, after, context);
      return acc.breaking.map((detail) => ({ detail, id, kind }));
    }
  );
};
