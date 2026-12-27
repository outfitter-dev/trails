/**
 * Config provenance — show which source won for each config field.
 *
 * Used for debugging: answers "where did this value come from?"
 */

import type { z } from 'zod';

import { collectConfigMeta } from './collect.js';
import { collectSensitivePaths } from './sensitive-fields.js';
import type { ObjectWalk } from './zod-utils.js';
import {
  enterObject,
  getAtPath,
  getSchemaAtPath,
  isZodContainer,
  readEnvValue,
  startObjectWalk,
  zodDef,
} from './zod-utils.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Provenance entry describing the source of a resolved config value. */
export interface ProvenanceEntry {
  readonly path: string;
  readonly value: unknown;
  /** The highest layer that set the field. */
  readonly source: 'default' | 'base' | 'profile' | 'local' | 'env' | 'flags';
  readonly redacted: boolean;
}

/** Options for explaining config provenance. */
export interface DeriveConfigProvenanceOptions<T extends z.ZodType> {
  readonly schema: T;
  readonly base?: Record<string, unknown>;
  readonly profile?: Record<string, unknown>;
  readonly local?: Record<string, unknown>;
  readonly env?: Record<string, string | undefined>;
  /** Explicit invocation overrides, as passed to `deriveConfig()`. */
  readonly flags?: Record<string, unknown>;
  readonly resolved: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Helpers (defined before consumers)
// ---------------------------------------------------------------------------

/** Build a map of path → env var name from config metadata. */
const buildEnvMap = (
  schema: z.ZodObject<Record<string, z.ZodType>>
): Map<string, string> => {
  const meta = collectConfigMeta(schema);
  const result = new Map<string, string>();
  for (const [path, fieldMeta] of meta) {
    if (fieldMeta.env) {
      result.set(path, fieldMeta.env);
    }
  }
  return result;
};

/** Build a set of env-backed container paths that env overlay skips. */
const buildSkippedEnvContainerSet = (
  schema: z.ZodObject<Record<string, z.ZodType>>,
  envMap: Map<string, string>
): Set<string> => {
  const result = new Set<string>();
  for (const path of envMap.keys()) {
    const fieldSchema = getSchemaAtPath(schema, path);
    if (fieldSchema && isZodContainer(fieldSchema)) {
      result.add(path);
    }
  }
  return result;
};

/** A config layer and the values it supplied. */
type SourceEntry = readonly [
  name: ProvenanceEntry['source'],
  values: Record<string, unknown> | undefined,
];

/** Compare JSON-shaped config values. */
const areConfigValuesEqual = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) {
    return true;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!(Array.isArray(left) && Array.isArray(right))) {
      return false;
    }
    return (
      left.length === right.length &&
      left.every((value, index) => areConfigValuesEqual(value, right[index]))
    );
  }
  if (
    typeof left !== 'object' ||
    left === null ||
    typeof right !== 'object' ||
    right === null
  ) {
    return false;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key) =>
        Object.hasOwn(rightRecord, key) &&
        areConfigValuesEqual(leftRecord[key], rightRecord[key])
    )
  );
};

/**
 * Whether a layer sets a path. A layer that replaces an object around the path
 * with another kind of value decides the path as well.
 */
const setsPath = (
  values: Record<string, unknown> | undefined,
  path: string
): boolean => {
  let current: unknown = values;
  for (const part of path.split('.')) {
    if (current === undefined) {
      return false;
    }
    if (typeof current !== 'object' || current === null) {
      return true;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current !== undefined;
};

/** Whether the schema's own `.catch()` value may replace a supplied one. */
const canFallBack = (schema: z.ZodType | undefined): boolean => {
  let current = schema;
  while (current !== undefined) {
    const def = zodDef(current);
    if (def['type'] === 'catch') {
      return true;
    }
    current = def['innerType'] as z.ZodType | undefined;
  }
  return false;
};

/** Determine which source provided the winning value for a given path. */
const determineSource = (
  path: string,
  schema: z.ZodType,
  options: DeriveConfigProvenanceOptions<z.ZodType>,
  envMap: Map<string, string>,
  skippedEnvContainers: Set<string>
): ProvenanceEntry['source'] => {
  if (setsPath(options.flags, path)) {
    return 'flags';
  }

  const fieldSchema = getSchemaAtPath(schema, path);
  const envVar = skippedEnvContainers.has(path) ? undefined : envMap.get(path);
  if (
    options.env &&
    envVar &&
    readEnvValue(options.env, envVar, fieldSchema) !== undefined
  ) {
    return 'env';
  }

  const layers: readonly SourceEntry[] = [
    ['local', options.local],
    ['profile', options.profile],
    ['base', options.base],
  ];
  // The schema may trim, convert or merge what a layer supplied, so the
  // resolved value need not equal it.
  const winner = layers.find(([, values]) => setsPath(values, path));
  if (winner === undefined) {
    return 'default';
  }
  const [name, values] = winner;
  return canFallBack(fieldSchema) &&
    !areConfigValuesEqual(
      getAtPath(values ?? {}, path),
      getAtPath(options.resolved, path)
    )
    ? 'default'
    : name;
};

// ---------------------------------------------------------------------------
// Schema walking
// ---------------------------------------------------------------------------

/** Entry for iterative schema walk. */
interface WalkEntry extends ObjectWalk {
  readonly prefix: string;
}

/** Collect all leaf field paths from an object schema. */
const collectLeafPaths = (schema: z.ZodType, prefix: string): string[] => {
  const paths: string[] = [];
  const queue: WalkEntry[] = [{ ...startObjectWalk(schema), prefix }];

  for (let entry = queue.pop(); entry; entry = queue.pop()) {
    const shape = zodDef(entry.schema)['shape'] as Record<string, z.ZodType>;
    for (const [key, fieldSchema] of Object.entries(shape)) {
      const path = entry.prefix ? `${entry.prefix}.${key}` : key;
      const nested = enterObject(fieldSchema, entry);
      if (nested) {
        queue.push({ ...nested, prefix: path });
      } else {
        paths.push(path);
      }
    }
  }

  return paths;
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Show which source won for each config field.
 *
 * Used for debugging — answers "where did this value come from?" The source is
 * the highest layer that set the field, in the order that `deriveConfig()`
 * applies them. A field that merges several layers, such as a record, names the
 * highest of them.
 */
export const deriveConfigProvenance = <T extends z.ZodType>(
  options: DeriveConfigProvenanceOptions<T>
): readonly ProvenanceEntry[] => {
  const objSchema = options.schema as unknown as z.ZodObject<
    Record<string, z.ZodType>
  >;
  const envMap = buildEnvMap(objSchema);
  const sensitivePaths = collectSensitivePaths(objSchema);
  const skippedEnvContainers = buildSkippedEnvContainerSet(objSchema, envMap);

  const paths = collectLeafPaths(objSchema, '');

  return paths.map((path) => {
    const source = determineSource(
      path,
      objSchema,
      options,
      envMap,
      skippedEnvContainers
    );
    const isSecret = sensitivePaths.has(path);
    const rawValue = getAtPath(options.resolved, path);

    return {
      path,
      redacted: isSecret,
      source,
      value: isSecret ? '[REDACTED]' : rawValue,
    };
  });
};
