/**
 * Config provenance — show which source won for each config field.
 *
 * Used for debugging: answers "where did this value come from?"
 */

import type { z } from 'zod';

import { collectConfigMeta } from './collect.js';
import { deepMerge } from './merge.js';
import { applyEnvOverrides } from './resolve.js';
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

/**
 * Whether merged values decide a path. A value of another kind in place of an
 * object around the path decides the path as well.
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

/** Whether parsing the value ends in a `.catch()` fallback of the schema. */
const fallsBack = (schema: z.ZodType, value: unknown): boolean => {
  const def = zodDef(schema);
  if (def['type'] === 'pipe') {
    const input = def['in'] as z.ZodType;
    const parsed = input.safeParse(value);
    return (
      fallsBack(input, value) ||
      (parsed.success && fallsBack(def['out'] as z.ZodType, parsed.data))
    );
  }
  if (def['type'] === 'union') {
    const accepting = (def['options'] as readonly z.ZodType[]).find(
      (option) => option.safeParse(value).success
    );
    return accepting !== undefined && fallsBack(accepting, value);
  }
  const inner = def['innerType'] as z.ZodType | undefined;
  if (inner === undefined || (def['type'] === 'nullable' && value === null)) {
    return false;
  }
  return (
    (def['type'] === 'catch' && !inner.safeParse(value).success) ||
    fallsBack(inner, value)
  );
};

/** One step of the merge: the values so far, and the paths this layer set. */
interface MergeStep {
  readonly merged: Record<string, unknown>;
  readonly name: ProvenanceEntry['source'];
  readonly sets: (path: string) => boolean;
}

/** Repeat the merge that `deriveConfig()` does, keeping every step. */
const replayMerge = (
  schema: z.ZodObject<Record<string, z.ZodType>>,
  options: DeriveConfigProvenanceOptions<z.ZodType>
): readonly MergeStep[] => {
  const steps: MergeStep[] = [];
  let merged: Record<string, unknown> = {};
  const addLayer = (
    name: ProvenanceEntry['source'],
    values: Record<string, unknown> | undefined
  ): void => {
    merged = deepMerge(merged, values ?? {});
    steps.push({ merged, name, sets: (path) => setsPath(values, path) });
  };

  addLayer('base', options.base);
  addLayer('profile', options.profile);
  addLayer('local', options.local);

  const envVars = options.env ?? {};
  const envMap = buildEnvMap(schema);
  const skipped = buildSkippedEnvContainerSet(schema, envMap);
  merged = applyEnvOverrides(merged, schema, envVars) ?? {};
  steps.push({
    merged,
    name: 'env',
    sets: (path) => {
      const envVar = skipped.has(path) ? undefined : envMap.get(path);
      return (
        envVar !== undefined &&
        readEnvValue(envVars, envVar, getSchemaAtPath(schema, path)) !==
          undefined
      );
    },
  });

  addLayer('flags', options.flags);
  return steps;
};

/** Determine which source provided the winning value for a given path. */
const determineSource = (
  path: string,
  schema: z.ZodType,
  steps: readonly MergeStep[]
): ProvenanceEntry['source'] => {
  let source: ProvenanceEntry['source'] = 'default';
  for (const step of steps) {
    if (step.sets(path)) {
      source = step.name;
    } else if (!setsPath(step.merged, path)) {
      // This layer rebuilt an object that an earlier one had replaced.
      source = 'default';
    }
  }
  const fieldSchema = getSchemaAtPath(schema, path);
  const supplied = getAtPath(steps.at(-1)?.merged ?? {}, path);
  return source !== 'default' &&
    supplied !== undefined &&
    fieldSchema !== undefined &&
    fallsBack(fieldSchema, supplied)
    ? 'default'
    : source;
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
  const sensitivePaths = collectSensitivePaths(objSchema);
  const steps = replayMerge(objSchema, options);

  const paths = collectLeafPaths(objSchema, '');

  return paths.map((path) => {
    const source = determineSource(path, objSchema, steps);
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
