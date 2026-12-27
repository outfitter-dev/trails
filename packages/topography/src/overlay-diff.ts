/**
 * Semantic diffing of the namespaced overlays on a topo graph.
 *
 * Every namespace is compared the same way, so an overlay this package has
 * never heard of is still diffed. Nothing here may branch on a namespace.
 */

import { deriveStableHash } from './hash.js';
import type { DiffEntry, TopoGraph } from './types.js';

const MAX_VALUE_LENGTH = 120;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Serialize with sorted object keys. Array order can carry meaning, so keep it. */
const canonicalJson = (value: unknown): string | undefined =>
  JSON.stringify(value, (_key, nested: unknown) =>
    isRecord(nested)
      ? Object.fromEntries(
          Object.entries(nested).toSorted(([a], [b]) => (a < b ? -1 : 1))
        )
      : nested
  );

/** Show a short value as it is, and a long one by its hash. */
const describeValue = (json: string): string =>
  json.length <= MAX_VALUE_LENGTH
    ? json
    : `value with hash ${deriveStableHash(json).slice(0, 12)}`;

const ownValue = (
  record: Readonly<Record<string, unknown>>,
  key: string
): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);

const collectFactChanges = (
  prev: unknown,
  curr: unknown,
  path: readonly string[],
  details: string[]
): void => {
  const before = canonicalJson(prev);
  const after = canonicalJson(curr);
  if (before === after) {
    return;
  }
  if (isRecord(prev) && isRecord(curr)) {
    const keys = [...new Set([...Object.keys(prev), ...Object.keys(curr)])];
    for (const key of keys.toSorted()) {
      collectFactChanges(
        ownValue(prev, key),
        ownValue(curr, key),
        [...path, key],
        details
      );
    }
    return;
  }

  const subject =
    path.length === 0 ? 'Overlay facts' : `Overlay fact "${path.join('.')}"`;
  if (before === undefined && after !== undefined) {
    details.push(`${subject} added: ${describeValue(after)}`);
  } else if (before !== undefined && after === undefined) {
    details.push(`${subject} removed: ${describeValue(before)}`);
  } else if (before !== undefined && after !== undefined) {
    details.push(
      `${subject} changed: ${describeValue(before)} -> ${describeValue(after)}`
    );
  }
};

const diffNamespace = (
  id: string,
  prev: unknown,
  curr: unknown
): DiffEntry | undefined => {
  if (prev === undefined && curr === undefined) {
    return undefined;
  }
  if (prev === undefined) {
    return {
      change: 'added',
      details: [`Overlay "${id}" added`],
      id,
      kind: 'overlay',
      severity: 'info',
    };
  }
  if (curr === undefined) {
    return {
      change: 'removed',
      details: [`Overlay "${id}" removed`],
      id,
      kind: 'overlay',
      severity: 'warning',
    };
  }
  const details: string[] = [];
  collectFactChanges(prev, curr, [], details);
  return details.length === 0
    ? undefined
    : { change: 'modified', details, id, kind: 'overlay', severity: 'warning' };
};

/**
 * Compare the overlays of two topo graphs, one entry for each namespace that
 * changed.
 *
 * A removed or changed overlay is a warning, never breaking. Its owner alone
 * knows what the facts mean, so neither their bytes nor their absence proves
 * that a caller breaks.
 */
export const diffOverlays = (prev: TopoGraph, curr: TopoGraph): DiffEntry[] => {
  const before = prev.overlays ?? {};
  const after = curr.overlays ?? {};
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .toSorted()
    .flatMap((id) => {
      const entry = diffNamespace(
        id,
        ownValue(before, id),
        ownValue(after, id)
      );
      return entry === undefined ? [] : [entry];
    });
};
