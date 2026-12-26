/**
 * One answer to "may this config value be shown?", shared by every report and
 * generated file.
 */

import { globalRegistry } from 'zod';
import type { z } from 'zod';

import { isLikelySecret } from './secret-heuristics.js';
import { enterObject, startObjectWalk, zodDef } from './zod-utils.js';

const isSchema = (value: unknown): value is z.ZodType =>
  typeof value === 'object' && value !== null && '_zod' in value;

/** Def entries that hold a single child schema. */
const CHILD_KEYS = [
  'innerType',
  'element',
  'rest',
  'keyType',
  'valueType',
  'left',
  'right',
  'in',
  'out',
  'catchall',
] as const;

/** Child schemas of any container, wrapper, pipe, or lazy schema. */
const childSchemas = (schema: z.ZodType): readonly z.ZodType[] => {
  const def = zodDef(schema);
  const candidates: unknown[] = CHILD_KEYS.map((key) => def[key]);
  for (const list of [def['items'], def['options']]) {
    if (Array.isArray(list)) {
      candidates.push(...list);
    }
  }
  if (def['type'] === 'object') {
    candidates.push(
      ...Object.values(def['shape'] as Record<string, z.ZodType>)
    );
  }
  if (def['type'] === 'lazy') {
    candidates.push((def['getter'] as () => unknown)());
  }
  return candidates.filter(isSchema);
};

const hasSecretMeta = (schema: z.ZodType): boolean => {
  const meta = globalRegistry.get(schema) as
    | Record<string, unknown>
    | undefined;
  return (
    meta?.['secret'] === true ||
    (typeof meta?.['env'] === 'string' && isLikelySecret(meta['env']))
  );
};

/**
 * Whether the field itself is marked `secret()` or bound to a secret-looking
 * environment variable, on any of its wrappers.
 */
export const isDeclaredSecret = (schema: z.ZodType): boolean => {
  let current: unknown = schema;
  while (isSchema(current)) {
    if (hasSecretMeta(current)) {
      return true;
    }
    current = zodDef(current)['innerType'];
  }
  return false;
};

/** Enough for any config, and a stop for a schema that never ends. */
const MAX_LAZY_SCHEMAS = 200;

/**
 * Whether the field is secret or holds a secret anywhere inside it.
 *
 * A recursive `z.lazy()` can build new schemas each time it is read, so the
 * search goes level by level and stops after opening enough of them.
 */
export const isSensitive = (schema: z.ZodType): boolean => {
  // A Set keeps insertion order and also visits what is added during the loop.
  const found = new Set<z.ZodType>([schema]);
  let lazySchemas = 0;
  for (const entry of found) {
    if (hasSecretMeta(entry)) {
      return true;
    }
    if (zodDef(entry)['type'] === 'lazy') {
      lazySchemas += 1;
      if (lazySchemas > MAX_LAZY_SCHEMAS) {
        continue;
      }
    }
    for (const child of childSchemas(entry)) {
      found.add(child);
    }
  }
  return false;
};

/**
 * Collect the leaf paths whose values must not be shown.
 *
 * A leaf is sensitive when it or an enclosing object is secret, or when it is
 * a container (array, record, tuple, union) with a secret inside. Containers
 * are reported as one value, so they are withheld whole.
 */
export const collectSensitivePaths = (
  schema: z.ZodType
): ReadonlySet<string> => {
  const paths = new Set<string>();
  const queue = [
    {
      ...startObjectWalk(schema),
      prefix: '',
      secret: isDeclaredSecret(schema),
    },
  ];
  for (let entry = queue.pop(); entry; entry = queue.pop()) {
    const shape = zodDef(entry.schema)['shape'] as
      | Record<string, z.ZodType>
      | undefined;
    for (const [key, field] of Object.entries(shape ?? {})) {
      const path = entry.prefix ? `${entry.prefix}.${key}` : key;
      const nested = enterObject(field, entry);
      if (nested) {
        queue.push({
          ...nested,
          prefix: path,
          secret: entry.secret || isDeclaredSecret(field),
        });
      } else if (entry.secret || isSensitive(field)) {
        paths.add(path);
      }
    }
  }
  return paths;
};
