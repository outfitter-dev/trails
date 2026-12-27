/**
 * Derive an OpenAPI 3.1 specification from a Topo.
 *
 * Converts each trail into an HTTP operation, deriving paths, methods,
 * parameters, and response schemas from the trail contract.
 */

import {
  ValidationError,
  deriveSurfaceTrailVersionDescription,
  filterSurfaceTrails,
  isDeprecatedTrailVersionEntry,
  offersDryRun,
  renderErrorClassSurface,
  validateSurfaceTopo,
  zodToJsonSchema,
} from '@ontrails/core';
import type {
  Layer,
  SurfaceSelectionOptions,
  SurfaceValidationOptions,
  Topo,
  Trail,
} from '@ontrails/core';

import { isBlobOutputSchema } from './blob-output.js';
import { deriveHttpInputSchema } from './build.js';
import {
  HTTP_DEPRECATED_HEADER,
  HTTP_DRY_RUN_HEADER,
  HTTP_DRY_RUN_PARAM,
} from './protocol.js';
import { deriveHttpOperationMethod } from './method.js';

type JsonSchema = Readonly<Record<string, unknown>>;

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** A server URL listed in the OpenAPI spec, with an optional description. */
export interface OpenApiServer {
  readonly url: string;
  readonly description?: string | undefined;
}

/** Options for the metadata, paths and trails in a derived OpenAPI spec. */
export interface OpenApiOptions
  extends SurfaceSelectionOptions, SurfaceValidationOptions {
  /** Default: `graph.name` */
  readonly title?: string | undefined;
  /** Default: `'1.0.0'` */
  readonly version?: string | undefined;
  readonly description?: string | undefined;
  readonly servers?: readonly OpenApiServer[] | undefined;
  /** Prefix for all paths. Default: `''` */
  readonly basePath?: string | undefined;
  /**
   * The surface-scope layers the HTTP surface is built with. Their typed
   * input joins each operation's request shape, as it does on the routes.
   */
  readonly layers?: readonly Layer[] | undefined;
}

/** Minimal OpenAPI 3.1 spec shape — intentionally plain objects, no heavy library. */
export interface OpenApiSpec {
  readonly openapi: '3.1.0';
  readonly info: {
    readonly title: string;
    readonly version: string;
    readonly description?: string | undefined;
  };
  readonly servers?: readonly OpenApiServer[] | undefined;
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: { readonly schemas: Record<string, unknown> };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** `entity.show` → `/entity/show` */
const trailIdToPath = (id: string, basePath: string): string =>
  `${basePath}/${id.split('.').join('/')}`;

/** First segment of a dotted ID, used as an OpenAPI tag. */
const tagFromId = (id: string): string => id.split('.')[0] ?? id;

/** Convert a Zod schema to JSON Schema via the core helper. */
const toJsonSchema = (
  schema: Parameters<typeof zodToJsonSchema>[0]
): JsonSchema => zodToJsonSchema(schema) as JsonSchema;

/** Build query parameters from a JSON Schema `properties` object. */
const buildQueryParameters = (
  jsonSchema: JsonSchema
): Record<string, unknown>[] => {
  const properties = jsonSchema['properties'] as
    | Record<string, Record<string, unknown>>
    | undefined;
  if (!properties) {
    return [];
  }

  const required = new Set(
    Array.isArray(jsonSchema['required'])
      ? (jsonSchema['required'] as string[])
      : []
  );

  return Object.entries(properties).map(([name, schema]) => ({
    in: 'query',
    name,
    required: required.has(name),
    schema,
  }));
};

/** Map a single error example to a status code entry, or undefined if not mappable. */
const errorExampleToEntry = (
  errorName: string,
  seen: Set<number>
): [string, { description: string }] | undefined => {
  const rendering = renderErrorClassSurface('http', errorName);
  if (rendering === undefined) {
    return undefined;
  }

  const { code } = rendering;
  if (seen.has(code)) {
    return undefined;
  }
  seen.add(code);
  return [String(code), { description: errorName }];
};

/** Extract error status codes from trail examples that have an `error` field. */
const errorResponsesFromExamples = (
  examples: readonly { error?: string | undefined }[]
): Record<string, { description: string }> => {
  const responses: Record<string, { description: string }> = {};
  const seen = new Set<number>();

  for (const ex of examples) {
    if (!ex.error) {
      continue;
    }
    const entry = errorExampleToEntry(ex.error, seen);
    if (entry) {
      const [code, value] = entry;
      responses[code] = value;
    }
  }

  return responses;
};

// ---------------------------------------------------------------------------
// Operation builder — split into focused helpers
// ---------------------------------------------------------------------------

/**
 * True when an empty object satisfies the schema's required fields. A union
 * accepts it when any branch does. A schema that names neither a type nor
 * branches is treated as not accepting it.
 */
const acceptsEmptyObject = (schema: JsonSchema): boolean => {
  const { anyOf, required, type } = schema;
  if (Array.isArray(required) && required.length > 0) {
    return false;
  }
  if (type !== undefined && type !== 'object') {
    return false;
  }
  return Array.isArray(anyOf)
    ? (anyOf as JsonSchema[]).some(acceptsEmptyObject)
    : type === 'object';
};

/** True when the body is required: the route reads an absent body as `{}`. */
const isBodyRequired = (schema: JsonSchema): boolean =>
  !acceptsEmptyObject(schema);

/** Build the input portion of an operation (parameters or requestBody). */
const buildInputSpec = (
  graph: Topo,
  t: Trail<unknown, unknown, unknown>,
  method: string,
  layers: readonly Layer[] | undefined
): Record<string, unknown> => {
  if (!t.input) {
    return {};
  }
  // The route's own input schema, so typed layer fields and the version
  // field appear exactly as the route accepts them.
  const inputSchema: JsonSchema | undefined = deriveHttpInputSchema(
    graph,
    t,
    layers
  );
  if (inputSchema === undefined) {
    return {};
  }

  if (method === 'get') {
    const params = buildQueryParameters(inputSchema);
    return params.length > 0 ? { parameters: params } : {};
  }

  const properties = inputSchema['properties'] as
    | Record<string, unknown>
    | undefined;
  if (properties !== undefined && Object.keys(properties).length === 0) {
    return {};
  }

  return {
    requestBody: {
      content: { 'application/json': { schema: inputSchema } },
      required: isBodyRequired(inputSchema),
    },
  };
};

/** Wrap a raw output schema in the `{ data: ... }` envelope the HTTP adapter uses. */
const wrapInDataEnvelope = (outputSchema: JsonSchema): JsonSchema => ({
  properties: { data: outputSchema },
  required: ['data'],
  type: 'object',
});

/** Shared error response body schema: `{ error: { message, code, category } }`. */
const errorResponseSchema: JsonSchema = {
  properties: {
    error: {
      properties: {
        category: { type: 'string' },
        code: { type: 'string' },
        message: { type: 'string' },
      },
      required: ['message', 'code', 'category'],
      type: 'object',
    },
  },
  required: ['error'],
  type: 'object',
};

/** Document the deprecation header where a call can select such a version. */
const deprecatedResponseHeaders = (
  t: Trail<unknown, unknown, unknown>
): Record<string, unknown> =>
  Object.values(t.versions ?? {}).some(isDeprecatedTrailVersionEntry)
    ? {
        headers: {
          [HTTP_DEPRECATED_HEADER]: {
            description:
              'Set when the request selected a deprecated version. Names it and the version to use instead, as in `version=1, successor=3`.',
            schema: { type: 'string' },
          },
        },
      }
    : {};

/** Build the 200 response entry. */
const buildSuccessResponse = (
  t: Trail<unknown, unknown, unknown>
): Record<string, unknown> => {
  if (!t.output) {
    return {
      '200': { description: 'Success', ...deprecatedResponseHeaders(t) },
    };
  }
  if (isBlobOutputSchema(t.output)) {
    // BlobRef routes stream raw bytes at runtime (`fetch.ts` serves the
    // blob's declared mimeType and Content-Length), so the spec documents
    // a binary body instead of the JSON data envelope. The concrete
    // Content-Type is per-blob runtime data, hence the `*/*` range.
    return {
      '200': {
        content: {
          '*/*': { schema: { format: 'binary', type: 'string' } },
        },
        description:
          "Binary content: raw blob bytes served with the blob's declared mimeType",
        ...deprecatedResponseHeaders(t),
      },
    };
  }
  const outputSchema = toJsonSchema(t.output);
  return {
    '200': {
      content: {
        'application/json': { schema: wrapInDataEnvelope(outputSchema) },
      },
      description: 'Success',
      ...deprecatedResponseHeaders(t),
    },
  };
};

/** Build the default 400 validation error response. */
const validationErrorResponse: Record<
  string,
  { content: Record<string, unknown>; description: string }
> = {
  '400': {
    content: { 'application/json': { schema: errorResponseSchema } },
    description: 'Validation error',
  },
};

/** Build all responses (success + error) for a trail. */
const buildResponses = (
  t: Trail<unknown, unknown, unknown>
): Record<string, unknown> => {
  const examples = (t.examples ?? []) as readonly {
    error?: string | undefined;
  }[];
  return {
    ...buildSuccessResponse(t),
    ...errorResponsesFromExamples(examples),
    ...validationErrorResponse,
  };
};

const operationIdFromTrailId = (trailId: string): string =>
  trailId.replaceAll('.', '_');

const dryRunParameter: Record<string, unknown> = {
  description: `Run without making any change. The response carries \`${HTTP_DRY_RUN_HEADER}: true\`.`,
  in: 'query',
  name: HTTP_DRY_RUN_PARAM,
  required: false,
  schema: { type: 'boolean' },
};

/** The header form of the version field, which wins when a request has both. */
const versionHeaderParameters = (
  t: Trail<unknown, unknown, unknown>
): readonly Record<string, unknown>[] => {
  const description = deriveSurfaceTrailVersionDescription(t);
  return description === undefined
    ? []
    : [
        {
          description: `${description} Takes precedence over the \`trailVersion\` field.`,
          in: 'header',
          name: 'X-Trail-Version',
          required: false,
          schema: { type: 'string' },
        },
      ];
};

/** The input's query parameters, then the ones the HTTP surface reads itself. */
const buildParameters = (
  graph: Topo,
  t: Trail<unknown, unknown, unknown>,
  inputSpec: Record<string, unknown>
): Record<string, unknown> => {
  const parameters = [
    ...((inputSpec['parameters'] as Record<string, unknown>[] | undefined) ??
      []),
    ...(offersDryRun(t, graph) ? [dryRunParameter] : []),
    ...versionHeaderParameters(t),
  ];
  return parameters.length === 0 ? {} : { parameters };
};

/** Build a complete OpenAPI operation for a trail. */
const buildOperation = (
  graph: Topo,
  t: Trail<unknown, unknown, unknown>,
  method: string,
  layers: readonly Layer[] | undefined
): Record<string, unknown> => {
  const inputSpec = buildInputSpec(graph, t, method, layers);
  return {
    operationId: operationIdFromTrailId(t.id),
    responses: buildResponses(t),
    tags: [tagFromId(t.id)],
    ...(t.description ? { summary: t.description } : {}),
    ...inputSpec,
    ...buildParameters(graph, t, inputSpec),
  };
};

// ---------------------------------------------------------------------------
// Path collection
// ---------------------------------------------------------------------------

/** Collect all paths from public trails in the graph. */
const collectPaths = (
  graph: Topo,
  basePath: string,
  options?: OpenApiOptions
): Record<string, Record<string, unknown>> => {
  const paths: Record<string, Record<string, unknown>> = {};
  const seenRoutes = new Map<string, string>();
  const seenOperationIds = new Map<string, string>();

  for (const t of filterSurfaceTrails(graph.list(), {
    exclude: options?.exclude,
    include: options?.include,
    intent: options?.intent,
    surface: 'http',
  })) {
    const method = deriveHttpOperationMethod(t.intent);
    const path = trailIdToPath(t.id, basePath);
    const routeKey = `${method.toUpperCase()} ${path}`;
    const existingId = seenRoutes.get(routeKey);
    if (existingId !== undefined) {
      throw new ValidationError(
        `HTTP route collision: trails "${existingId}" and "${t.id}" both derive ${routeKey}`
      );
    }
    seenRoutes.set(routeKey, t.id);

    const operationId = operationIdFromTrailId(t.id);
    const existingOperationId = seenOperationIds.get(operationId);
    if (existingOperationId !== undefined) {
      throw new ValidationError(
        `OpenAPI operationId collision: trails "${existingOperationId}" and "${t.id}" both derive operationId "${operationId}"`
      );
    }
    seenOperationIds.set(operationId, t.id);

    paths[path] ??= {};
    paths[path][method] = buildOperation(graph, t, method, options?.layers);
  }

  return paths;
};

/** Build the info object from options and graph name. */
const buildInfo = (
  graphName: string,
  options?: OpenApiOptions
): OpenApiSpec['info'] => ({
  title: options?.title ?? graphName,
  version: options?.version ?? '1.0.0',
  ...(options?.description ? { description: options.description } : {}),
});

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Derive an OpenAPI 3.1 specification from a Topo.
 *
 * Iterates all trails, skipping signals and internal trails, and produces
 * paths, operations, parameters, and response schemas derived from
 * the trail contract.
 *
 * @example
 * ```ts
 * import { deriveOpenApiSpec } from '@ontrails/http';
 *
 * const spec = deriveOpenApiSpec(graph, {
 *   basePath: '/api',
 *   title: 'Demo API',
 * });
 * ```
 */
export const deriveOpenApiSpec = (
  graph: Topo,
  options?: OpenApiOptions
): OpenApiSpec => {
  const validated = validateSurfaceTopo(graph, options);
  if (validated.isErr()) {
    throw validated.error;
  }

  return {
    components: { schemas: {} },
    info: buildInfo(graph.name, options),
    openapi: '3.1.0',
    paths: collectPaths(
      graph,
      (options?.basePath ?? '').replace(/\/+$/, ''),
      options
    ),
    ...(options?.servers && options.servers.length > 0
      ? { servers: options.servers }
      : {}),
  };
};
