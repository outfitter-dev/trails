import {
  deriveSurfaceTrailVersionRenderings,
  resolveTrailVersion,
  zodToJsonSchema,
} from '@ontrails/core';
import type {
  AnyTrail,
  BasePermit,
  Result,
  TrailVersionReference,
} from '@ontrails/core';

import type { McpToolDefinition, McpToolResult } from './build.js';

/** Canonical output facts and the compatibility rendering, derived together. */
export interface McpOutputRendering {
  /** Accepts the output of every version that the tool can run. */
  readonly schema: Record<string, unknown>;
  readonly legacySchema: Record<string, unknown>;
  /** Whether the selected version's output goes under `data` for a legacy client. */
  readonly legacyWrapAsData: (version?: TrailVersionReference) => boolean;
}

/** Internal runtime values may be any structured JSON value on the modern era. */
export interface McpRuntimeResult extends Omit<
  McpToolResult,
  'structuredContent'
> {
  readonly structuredContent?: unknown;
}

export interface McpRuntimeTool extends Omit<McpToolDefinition, 'handler'> {
  readonly handler: (
    args: Record<string, unknown>,
    extra: Parameters<McpToolDefinition['handler']>[1]
  ) => Promise<McpRuntimeResult>;
}

/** Which protocol era a tool or resource is rendered for. */
export type McpProtocolView = 'legacy' | 'modern';

/** Package-private views share one authored execution and schema derivation. */
export interface McpToolRecord {
  readonly legacy: McpToolDefinition;
  readonly modern: McpRuntimeTool;
  /**
   * Run the trail behind a direct tool with an already resolved permit, and
   * return its output as plain JSON values. Absent on trailhead tools.
   */
  readonly execute?:
    | ((
        input: Readonly<Record<string, unknown>>,
        call: {
          readonly abortSignal: AbortSignal | undefined;
          readonly permit: BasePermit | undefined;
        }
      ) => Promise<Result<unknown, Error>>)
    | undefined;
}

const wrapsAsData = (schema: Record<string, unknown>): boolean =>
  schema['type'] !== 'object';

const legacyOutputSchema = (
  schema: Record<string, unknown>
): Record<string, unknown> =>
  wrapsAsData(schema)
    ? { properties: { data: schema }, required: ['data'], type: 'object' }
    : schema;

/** The output schema of each version a call can select, current one first. */
const outputSchemasByVersion = (
  trail: AnyTrail,
  currentOutput: Parameters<typeof zodToJsonSchema>[0]
): ReadonlyMap<number | undefined, Record<string, unknown>> => {
  const schemas = new Map([[trail.version, zodToJsonSchema(currentOutput)]]);
  for (const { version } of deriveSurfaceTrailVersionRenderings(trail) ?? []) {
    const output = trail.versions?.[version]?.output;
    if (output !== undefined) {
      schemas.set(version, zodToJsonSchema(output));
    }
  }
  return schemas;
};

const uniqueSchemas = (
  schemas: Iterable<Record<string, unknown>>
): readonly Record<string, unknown>[] => [
  ...new Map(
    [...schemas].map((schema) => [JSON.stringify(schema), schema])
  ).values(),
];

/**
 * Derive a tool's output schema. A client checks each result against it, so
 * versions whose outputs differ become alternatives in one schema.
 */
export const deriveMcpOutputRendering = (
  trail: AnyTrail
): McpOutputRendering | undefined => {
  if (trail.output === undefined) {
    return undefined;
  }
  const byVersion = outputSchemasByVersion(trail, trail.output);
  const schemas = uniqueSchemas(byVersion.values());
  const [only] = schemas;
  const single = schemas.length === 1 ? only : undefined;
  return {
    legacySchema:
      single === undefined
        ? { anyOf: schemas.map(legacyOutputSchema), type: 'object' }
        : legacyOutputSchema(single),
    legacyWrapAsData: (reference) => {
      const selected = resolveTrailVersion(trail, reference);
      const version = selected.isOk() ? selected.value.version : trail.version;
      const schema = byVersion.get(version);
      return schema !== undefined && wrapsAsData(schema);
    },
    schema: single ?? { anyOf: schemas },
  };
};

export const renderLegacyMcpResult = (
  result: McpRuntimeResult,
  wrapAsData = false
): McpToolResult => {
  if (result.isError === true) {
    const { structuredContent: _omitted, ...error } = result;
    return error;
  }
  const value = result.structuredContent;
  let structuredContent: Record<string, unknown> | undefined;
  if (wrapAsData) {
    structuredContent = { data: value };
  } else if (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  ) {
    structuredContent = value as Record<string, unknown>;
  }
  return { ...result, structuredContent };
};
