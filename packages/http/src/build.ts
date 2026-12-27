/**
 * Build framework-agnostic HTTP route definitions from a Trails topo.
 *
 * Each route definition describes the path, method, input source, and an
 * `execute` function that validates input, composes layers, and runs the
 * implementation -- all without referencing any HTTP framework types.
 */

import {
  AuthError,
  Result,
  ValidationError,
  buildActivationProvenanceTraceAttrs,
  collectAttachedTypedLayers,
  createResources,
  createTrailContext,
  deriveSurfaceTrailVersionRenderings,
  executeTrail,
  filterSurfaceTrails,
  isTrailAvailableForSurface,
  getActivationWherePredicate,
  getTraceSink,
  matchesTrailPattern,
  renderLayerInputField,
  resolveTrailVersion,
  TRACE_CONTEXT_KEY,
  traceContextFromRecord,
  validateInput,
  validateWebhookSource,
  validateSurfaceTopo,
  verifyWebhookRequest,
  writeActivationTraceRecord,
  withActivationProvenance,
  withSurfaceLayerNames,
  zodToJsonSchema,
} from '@ontrails/core';
import {
  reconcilePermit,
  resolveSurfaceAuthorization,
  withoutSeededPermit,
} from '@ontrails/permits';
import type {
  SurfaceAuthorization,
  SurfaceContextFactory,
} from '@ontrails/permits';
import type {
  ActivationEntry,
  ActivationProvenance,
  ActivationSource,
  AttachedTypedLayer,
  BasePermit,
  BaseSurfaceOptions,
  Layer,
  ResourceOverrideMap,
  SurfaceTrailVersionRendering,
  TraceContext,
  Topo,
  Trail,
  TrailVersionReference,
  TrailContextInit,
  WebhookSource,
  WebhookVerifyRequest,
} from '@ontrails/core';

import {
  deriveHttpInputSource,
  deriveHttpMethod,
  deriveHttpPath,
} from './method.js';
import type { HttpMethod, InputSource } from './method.js';
import {
  coercingQueryFields,
  preservedLayerQueryFields as collectPreservedLayerQueryFields,
  recordQueryLayerCoercion,
} from './query-coercion.js';

export type { HttpMethod, InputSource } from './method.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Options for which routes `deriveHttpRoutes` builds and how they run trails.
 */
export interface DeriveHttpRoutesOptions extends BaseSurfaceOptions {
  readonly basePath?: string | undefined;
  readonly createContext?:
    | (() => TrailContextInit | Promise<TrailContextInit>)
    | undefined;
  readonly layers?: readonly Layer[] | undefined;
  readonly resources?: ResourceOverrideMap | undefined;
  readonly resolvePermit?: ResolveHttpPermit | undefined;
  /**
   * Where callers reach these routes from.
   *
   * `host` (the default) is the in-process posture used by the test harness
   * and library callers: a `createContext` permit is the host's own policy.
   * `network` is what every HTTP entry point sets (the fetch kernel, Bun,
   * Hono, Workers): identity enters only through `resolvePermit`, a
   * `createContext` permit is discarded at runtime with a diagnostic, a
   * presented credential with no resolver is an `AuthError`, and protected
   * trails without a resolver are refused at build time.
   */
  readonly credentialPosture?: HttpCredentialPosture | undefined;
}

/** See {@link DeriveHttpRoutesOptions.credentialPosture}. */
export type HttpCredentialPosture = 'host' | 'network';

/** Request headers, given as a `Headers` object or a plain record. */
export type HttpHeaderSource =
  | Headers
  | Readonly<Record<string, string | readonly string[] | undefined>>;

/**
 * Request headers, trail version, dry-run choice and OAuth callbacks passed to
 * a route's `execute`.
 */
export interface HttpExecutionContext {
  readonly oauth?:
    | {
        readonly metadataUrl: () => string | undefined;
        readonly onChallenge: (
          challenge: Extract<SurfaceAuthorization, { kind: 'challenge' }>
        ) => void;
        readonly onPermit: () => void;
      }
    | undefined;
  readonly headers?: HttpHeaderSource | undefined;
  readonly version?: TrailVersionReference | undefined;
  /** Whether the caller asked for a run that makes no change. */
  readonly dryRun?: boolean | undefined;
}

/**
 * Unverified credentials and headers passed to a `ResolveHttpPermit` function.
 */
export interface ResolveHttpPermitInput {
  /** Candidate from x-api-key; the configured resolver decides whether to trust it. */
  readonly apiKey?: string | undefined;
  /** Candidate from x-auth-token; no verification is implied. */
  readonly authToken?: string | undefined;
  readonly authorization?: string | undefined;
  readonly bearerToken?: string | undefined;
  readonly headers?: HttpHeaderSource | undefined;
  readonly requestId?: string | undefined;
}

/** Host function that verifies a request's credentials and returns a permit. */
export type ResolveHttpPermit = (
  input: ResolveHttpPermitInput
) =>
  | Promise<Result<BasePermit | null | undefined, Error>>
  | Result<BasePermit | null | undefined, Error>;

/** An HTTP route derived from a trail, ready for a server adapter to mount. */
export interface HttpRouteDefinition {
  readonly method: HttpMethod;
  readonly path: string;
  readonly trailId: string;
  readonly inputSource: InputSource;
  readonly trail: Trail<unknown, unknown, unknown>;
  readonly versions?: readonly SurfaceTrailVersionRendering[] | undefined;
  /**
   * JSON Schema for the merged request input (trail input + rendered layer
   * input fields). Empty/undefined when the trail declares no input and no
   * typed layer is attached. Surface adapters and OpenAPI generators read
   * this to build the published request shape.
   *
   * @see TRL-474.
   */
  readonly inputSchema?: Record<string, unknown> | undefined;
  /**
   * Per-layer renderings describing the parameter names the route accepts
   * for typed layers and the routing target back onto each layer's input
   * schema. Empty when the trail has no typed layer attached.
   *
   * Surface adapters use this to partition the parsed request into
   * `{ trailInput, layerInputs }` before invoking `execute`. The `execute`
   * function published below performs the same partitioning for callers
   * that pass the full merged record straight through.
   *
   * @see TRL-474.
   */
  readonly layerInputRenderings?: readonly HttpLayerInputRendering[];
  readonly parseWebhookInput?:
    | ((rawPayload: unknown) => Result<unknown, Error>)
    | undefined;
  readonly verifyWebhook?:
    | ((request: WebhookVerifyRequest) => Promise<Result<void, Error>>)
    | undefined;
  readonly recordWebhookInvalid?:
    | ((errorCategory?: string | undefined) => Promise<void>)
    | undefined;
  readonly webhookSource?: WebhookSource | undefined;
  /** Every consumer exposed by this webhook route, including merged fan-out. */
  readonly webhookTrails?:
    | readonly Trail<unknown, unknown, unknown>[]
    | undefined;
  /**
   * Validate input, compose layers, and run the trail implementation.
   *
   * The caller is responsible for parsing raw input from the request and
   * mapping the Result to an HTTP response. This function is framework-agnostic.
   *
   * @param abortSignal - Optional AbortSignal from the HTTP request. When provided,
   *   it takes final precedence over any context factory signal, allowing
   *   client-initiated cancellation to propagate into trail execution.
   * @param context - Optional request context such as headers. When supplied,
   *   HTTP Bearer credentials can be resolved into `ctx.permit`.
   */
  readonly execute: (
    input: unknown,
    requestId?: string | undefined,
    abortSignal?: AbortSignal | undefined,
    context?: HttpExecutionContext | undefined
  ) => Promise<Result<unknown, Error>>;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Derive HTTP method from trail intent. */
const deriveMethod = (trail: Trail<unknown, unknown, unknown>): HttpMethod =>
  deriveHttpMethod(trail.intent);

/** Build per-request context overrides with the HTTP surface marker. */
const withHttpSurface = (
  requestId: string | undefined,
  layers: readonly Layer[]
): Partial<TrailContextInit> =>
  withSurfaceLayerNames(
    'http',
    layers,
    requestId === undefined ? {} : { requestId }
  );

const readHeader = (
  headers: HttpHeaderSource | undefined,
  name: string
): string | undefined => {
  if (headers === undefined) {
    return undefined;
  }
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }
  const needle = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== needle || value === undefined) {
      continue;
    }
    return typeof value === 'string' ? value : value[0];
  }
  return undefined;
};

const parseBearerAuthorization = (
  authorization: string | undefined
): Result<string | undefined, Error> => {
  if (authorization === undefined || authorization.length === 0) {
    return Result.ok();
  }
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (token === undefined || token.length === 0) {
    return Result.err(
      new AuthError('Malformed Authorization header; expected Bearer token', {
        context: { code: 'invalid_authorization_header' },
      })
    );
  }
  return Result.ok(token);
};

/** Permit resolvers always see `Headers`, whichever header source the route received. */
const toHeaders = (
  source: HttpHeaderSource | undefined
): Headers | undefined => {
  if (source === undefined || source instanceof Headers) {
    return source;
  }
  const headers = new Headers();
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) {
      continue;
    }
    if (typeof value === 'string') {
      headers.set(key, value);
    } else {
      for (const item of value) {
        headers.append(key, item);
      }
    }
  }
  return headers;
};

const SEEDED_PERMIT_DIAGNOSTIC =
  '[ontrails:http] A createContext permit was discarded on a network HTTP surface. Identity enters a network surface only through resolvePermit; move the credential into a verifier (see the @ontrails/http changelog for TRL-1560).';

/**
 * The context factory the surface hands to the pipeline.
 *
 * On the network posture a seeded permit is discarded, so an anonymous caller
 * never inherits host identity. The host posture keeps the seed for in-process
 * callers.
 */
const surfaceContextFactory = (
  options: DeriveHttpRoutesOptions
): SurfaceContextFactory | undefined =>
  options.credentialPosture === 'network'
    ? withoutSeededPermit(options.createContext, SEEDED_PERMIT_DIAGNOSTIC)
    : options.createContext;

/** Correlation id for a resolver when the route received none; never a fire id. */
const fallbackRequestId = (): string =>
  `http_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;

const HTTP_MISSING_VERIFIER_MESSAGE =
  'A credential was presented but this HTTP surface has no permit resolver; configure resolvePermit with a verifier.';

const resolveHttpPermit = async (
  graph: Topo,
  options: DeriveHttpRoutesOptions,
  request: HttpExecutionContext | undefined,
  requestId: string | undefined,
  requiresPermit: boolean
): Promise<Result<BasePermit | undefined, Error>> => {
  const authorization = readHeader(request?.headers, 'authorization');
  // Keep legacy protected-route header errors when no custom policy exists.
  if (options.resolvePermit === undefined && requiresPermit) {
    const parsed = parseBearerAuthorization(authorization);
    if (parsed.isErr()) {
      return parsed;
    }
  }
  // Bearer parsing derives a credential candidate; it is not an authentication gate.
  // Preserve raw Authorization so the selected adapter owns its scheme policy.
  const token = parseBearerAuthorization(authorization);
  const candidate = {
    apiKey: readHeader(request?.headers, 'x-api-key'),
    authToken: readHeader(request?.headers, 'x-auth-token'),
    authorization,
    bearerToken: token.isOk() ? token.value : undefined,
    headers: toHeaders(request?.headers),
  };
  const resolve = options.resolvePermit;
  return await reconcilePermit({
    candidates: { credential: { ...candidate, label: 'A credential' } },
    graph,
    missingVerifierMessage: HTTP_MISSING_VERIFIER_MESSAGE,
    posture: options.credentialPosture === 'network' ? 'network' : 'in-process',
    requestId: requestId ?? fallbackRequestId(),
    surface: 'http',
    verifierName: 'resolvePermit',
    verify:
      resolve === undefined
        ? undefined
        : async () => {
            const resolved = await resolve({ ...candidate, requestId });
            return resolved.isErr()
              ? resolved
              : Result.ok(resolved.value ?? null);
          },
  });
};

const createWebhookActivationFireId = (): string => {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (typeof randomUUID === 'function') {
    return randomUUID.call(globalThis.crypto);
  }
  return `webhook_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
};

const webhookActivationProvenance = (
  source: WebhookSource,
  fireId: string
): ActivationProvenance => ({
  fireId,
  rootFireId: fireId,
  source: {
    id: source.id,
    kind: 'webhook',
    ...(source.meta === undefined ? {} : { meta: source.meta }),
  },
});

const webhookActivationTraceAttrs = (
  source: WebhookSource,
  activation: ActivationProvenance,
  trailId: string
): Readonly<Record<string, unknown>> => ({
  ...buildActivationProvenanceTraceAttrs(activation),
  'trails.activation.target_trail.id': trailId,
  'trails.activation.webhook.method': source.method,
  'trails.activation.webhook.path': source.path,
});

const recordWebhookActivationTrace = async (
  graph: Topo,
  source: WebhookSource,
  activation: ActivationProvenance,
  trailId: string,
  name: 'activation.webhook' | 'activation.webhook.invalid',
  status: 'err' | 'ok',
  errorCategory?: string | undefined
): Promise<TraceContext | undefined> => {
  const record = await writeActivationTraceRecord(
    name,
    webhookActivationTraceAttrs(source, activation, trailId),
    status,
    errorCategory,
    undefined,
    graph.observe?.trace ?? getTraceSink()
  );
  return record === undefined ? undefined : traceContextFromRecord(record);
};

/**
 * Internal recorder signature for webhook invalid traces.
 *
 * Unlike the public `HttpRouteDefinition['recordWebhookInvalid']`, this
 * accepts an `activationFireId` so a single inbound failed request can share
 * one activation fire ID across every consumer fan-out — letting
 * observability correlate sibling consumers' invalid records as one
 * activation root, mirroring the success path.
 */
type WebhookInvalidConsumerRecorder = (
  errorCategory: string | undefined,
  activationFireId: string
) => Promise<void>;

const createWebhookInvalidRecorder =
  (
    graph: Topo,
    source: WebhookSource,
    trailId: string
  ): WebhookInvalidConsumerRecorder =>
  async (errorCategory, activationFireId) => {
    const activation = webhookActivationProvenance(source, activationFireId);
    await recordWebhookActivationTrace(
      graph,
      source,
      activation,
      trailId,
      'activation.webhook.invalid',
      'err',
      errorCategory ?? 'validation'
    );
  };

/**
 * Wrap a single-consumer invalid recorder as the public `recordWebhookInvalid`
 * function. Generates one activation fire ID per inbound failed request,
 * matching the fan-out behavior so single and merged routes share the same
 * observability shape.
 */
const createWebhookInvalidPublicRecorder =
  (
    consumerRecorder: WebhookInvalidConsumerRecorder
  ): NonNullable<HttpRouteDefinition['recordWebhookInvalid']> =>
  async (errorCategory = 'validation') =>
    await consumerRecorder(errorCategory, createWebhookActivationFireId());

const withWebhookActivation = (
  activation: ActivationProvenance,
  requestId: string | undefined,
  traceContext: TraceContext | undefined,
  layers: readonly Layer[]
): Partial<TrailContextInit> => {
  const ctx = withActivationProvenance(
    withHttpSurface(requestId, layers),
    activation
  );
  return traceContext === undefined
    ? ctx
    : {
        ...ctx,
        extensions: {
          ...ctx.extensions,
          [TRACE_CONTEXT_KEY]: traceContext,
        },
      };
};

// ---------------------------------------------------------------------------
// Layer input rendering (TRL-474)
// ---------------------------------------------------------------------------

/**
 * Per-layer rendering onto an HTTP route's request input.
 *
 * `routing` maps the parameter name a consumer sees on the request (a query
 * key for `intent: 'read'`, a body field for write/destroy) to the authored
 * field name on the layer's input schema. When no rename was required the
 * two are the same; on collision the parameter name carries the layer
 * prefix while the routing target preserves the original field.
 */
export interface HttpLayerInputRendering {
  readonly layerName: string;
  /** parameterName → originalFieldName for this layer. */
  readonly routing: ReadonlyMap<string, string>;
  /** Fragment merged into the route's `inputSchema.properties`. */
  readonly properties: Readonly<Record<string, unknown>>;
  /** Field names appended to the route's `inputSchema.required` list. */
  readonly required: readonly string[];
}

const isJsonObjectSchema = (
  value: unknown
): value is { properties?: Record<string, unknown>; required?: string[] } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readRequiredFields = (value: unknown): readonly string[] => {
  if (!isJsonObjectSchema(value) || !Array.isArray(value.required)) {
    return [];
  }
  return value.required.every((field) => typeof field === 'string')
    ? value.required
    : [];
};

const renderHttpLayerInput = (
  layer: Layer,
  claimedNames: Set<string>
): HttpLayerInputRendering => {
  if (layer.input === undefined) {
    return {
      layerName: layer.name,
      properties: {},
      required: [],
      routing: new Map(),
    };
  }

  const layerSchema = zodToJsonSchema(layer.input);
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  const routing = new Map<string, string>();

  if (
    !isJsonObjectSchema(layerSchema) ||
    layerSchema.properties === undefined
  ) {
    return {
      layerName: layer.name,
      properties,
      required,
      routing,
    };
  }

  const requiredSet = new Set<string>(layerSchema.required);
  for (const [fieldName, fieldSchema] of Object.entries(
    layerSchema.properties
  )) {
    const rendering = renderLayerInputField(
      layer.name,
      fieldName,
      claimedNames
    );
    properties[rendering.claimedName] = fieldSchema;
    if (requiredSet.has(fieldName)) {
      required.push(rendering.claimedName);
    }
    routing.set(rendering.claimedName, rendering.routingTarget);
  }

  recordQueryLayerCoercion(layer.input, routing);

  return { layerName: layer.name, properties, required, routing };
};

interface HttpInputRendering {
  readonly schema: Record<string, unknown> | undefined;
  readonly renderings: readonly HttpLayerInputRendering[];
}

const renderHttpInputSchema = (
  trail: Trail<unknown, unknown, unknown>,
  attachedLayers: readonly AttachedTypedLayer[]
): HttpInputRendering => {
  const baseSchema = zodToJsonSchema(trail.input);
  if (attachedLayers.length === 0) {
    return { renderings: [], schema: baseSchema };
  }

  const baseProperties =
    isJsonObjectSchema(baseSchema) && baseSchema.properties !== undefined
      ? baseSchema.properties
      : undefined;
  const baseRequired =
    isJsonObjectSchema(baseSchema) && Array.isArray(baseSchema.required)
      ? baseSchema.required
      : [];

  const claimedNames = new Set<string>(
    baseProperties === undefined ? [] : Object.keys(baseProperties)
  );

  const mergedProperties: Record<string, unknown> = {
    ...baseProperties,
  };
  const mergedRequired = [...baseRequired];
  const renderings: HttpLayerInputRendering[] = [];

  for (const { layer } of attachedLayers) {
    const rendering = renderHttpLayerInput(layer, claimedNames);
    if (rendering.routing.size === 0) {
      continue;
    }
    Object.assign(mergedProperties, rendering.properties);
    mergedRequired.push(...rendering.required);
    renderings.push(rendering);
  }

  if (renderings.length === 0) {
    return { renderings: [], schema: baseSchema };
  }

  const mergedSchema: Record<string, unknown> = isJsonObjectSchema(baseSchema)
    ? { ...baseSchema, properties: mergedProperties, type: 'object' }
    : { properties: mergedProperties, type: 'object' };
  if (mergedRequired.length > 0) {
    mergedSchema['required'] = mergedRequired;
  } else if ('required' in mergedSchema) {
    delete mergedSchema['required'];
  }

  return { renderings, schema: mergedSchema };
};

const mergeHttpInputSchemas = (
  left: Record<string, unknown> | undefined,
  right: Record<string, unknown> | undefined
): Record<string, unknown> | undefined => {
  if (left === undefined) {
    return right;
  }
  if (right === undefined) {
    return left;
  }
  const leftProperties =
    isJsonObjectSchema(left) && left.properties !== undefined
      ? left.properties
      : undefined;
  const rightProperties =
    isJsonObjectSchema(right) && right.properties !== undefined
      ? right.properties
      : undefined;
  const merged: Record<string, unknown> = {
    ...left,
    ...right,
    properties: {
      ...leftProperties,
      ...rightProperties,
    },
    type: 'object',
  };
  const required = [
    ...new Set([...readRequiredFields(left), ...readRequiredFields(right)]),
  ];
  if (required.length > 0) {
    merged['required'] = required;
  } else {
    delete merged['required'];
  }
  return merged;
};

const TRAIL_VERSION_INPUT_FIELD = 'trailVersion';
const TRAILS_VERSION_HEADERS = ['x-trails-version', 'x-trail-version'];

const versionInputSchema = (): Record<string, unknown> => ({
  properties: {
    [TRAIL_VERSION_INPUT_FIELD]: {
      description: 'Live trail version number or marker prefix',
      type: 'string',
    },
  },
  type: 'object',
});

const addVersionInputSchema = (
  trail: Trail<unknown, unknown, unknown>,
  schema: Record<string, unknown> | undefined
): Record<string, unknown> | undefined =>
  trail.version === undefined
    ? schema
    : mergeHttpInputSchemas(schema, versionInputSchema());

/**
 * The request shape a trail's route publishes: the trail input merged with
 * the typed input of every layer attached at topo, surface or trail scope,
 * plus the version field of a versioned trail. Route definitions and the
 * OpenAPI derivation both read it, so the two cannot disagree.
 */
export const deriveHttpInputSchema = (
  graph: Topo,
  trail: Trail<unknown, unknown, unknown>,
  surfaceLayers?: readonly Layer[] | undefined
): Record<string, unknown> | undefined =>
  addVersionInputSchema(
    trail,
    renderHttpInputSchema(
      trail,
      collectAttachedTypedLayers(graph, trail, surfaceLayers)
    ).schema
  );

const readVersionFromHeaders = (
  headers: HttpHeaderSource | undefined
): TrailVersionReference | undefined => {
  for (const name of TRAILS_VERSION_HEADERS) {
    const value = readHeader(headers, name);
    if (value !== undefined && value.length > 0) {
      return value;
    }
  }
  return undefined;
};

const splitHttpSurfaceVersion = (
  input: unknown,
  context: HttpExecutionContext | undefined,
  supportsVersions: boolean
): {
  readonly input: unknown;
  readonly version: TrailVersionReference | undefined;
} => {
  if (!supportsVersions) {
    return { input, version: undefined };
  }

  const headerVersion =
    context?.version ?? readVersionFromHeaders(context?.headers);
  if (!isJsonObjectSchema(input)) {
    return { input, version: headerVersion };
  }

  const record = input as Record<string, unknown>;
  const { [TRAIL_VERSION_INPUT_FIELD]: fieldVersion, ...rest } = record;
  const version =
    headerVersion ??
    (typeof fieldVersion === 'string' || typeof fieldVersion === 'number'
      ? fieldVersion
      : undefined);
  return { input: rest, version };
};

/**
 * Read which trail version a query request selects, before its input is
 * parsed. Omitted from the package barrel.
 *
 * @internal
 */
export const readHttpQueryVersion = (
  route: HttpRouteDefinition,
  url: URL,
  headers: HttpHeaderSource
): TrailVersionReference | undefined => {
  const [value, ...rest] = url.searchParams.getAll(TRAIL_VERSION_INPUT_FIELD);
  return splitHttpSurfaceVersion(
    rest.length > 0 ? {} : { [TRAIL_VERSION_INPUT_FIELD]: value },
    { headers },
    route.versions !== undefined
  ).version;
};

interface ResolvedHttpQueryInput {
  readonly inputSchema: Readonly<Record<string, unknown>> | undefined;
  readonly preserveRawFields: ReadonlySet<string>;
}

const preservedLayerQueryFields = (
  route: HttpRouteDefinition
): ReadonlySet<string> =>
  collectPreservedLayerQueryFields(route.layerInputRenderings ?? []);

const resolvedHttpQueryInput = (
  route: HttpRouteDefinition,
  inputSchema?: Readonly<Record<string, unknown>>,
  authoredSchema?: unknown
): ResolvedHttpQueryInput => ({
  inputSchema,
  preserveRawFields: new Set([
    ...preservedLayerQueryFields(route),
    ...coercingQueryFields(authoredSchema),
  ]),
});

/**
 * Resolve query conversion ownership using the same version selector precedence
 * as execution. JSON Schema supplies surface shape, while the authored Zod
 * schema preserves coercion semantics that JSON Schema cannot represent.
 *
 * Used by the shared Fetch kernel and omitted from the package barrel.
 *
 * @internal
 */
export const resolveHttpQueryInput = (
  route: HttpRouteDefinition,
  input: unknown,
  context: HttpExecutionContext | undefined
): ResolvedHttpQueryInput => {
  if (route.versions === undefined) {
    return resolvedHttpQueryInput(route, route.inputSchema, route.trail.input);
  }
  const selected = splitHttpSurfaceVersion(input, context, true);
  const resolved = resolveTrailVersion(route.trail, selected.version);
  if (resolved.isErr()) {
    return resolvedHttpQueryInput(route);
  }
  if (resolved.value.current) {
    return resolvedHttpQueryInput(route, route.inputSchema, route.trail.input);
  }

  const authoredSchema = resolved.value.entry.input;
  const historical = zodToJsonSchema(authoredSchema);
  const historicalProperties = isJsonObjectSchema(historical)
    ? historical.properties
    : undefined;
  let merged = historical;

  for (const rendering of route.layerInputRenderings ?? []) {
    if (
      Object.keys(rendering.properties).some((name) =>
        Object.hasOwn(historicalProperties ?? {}, name)
      )
    ) {
      return resolvedHttpQueryInput(route, undefined, authoredSchema);
    }
    merged = mergeHttpInputSchemas(merged, {
      properties: rendering.properties,
      required: rendering.required,
      type: 'object',
    }) ?? { type: 'object' };
  }

  return resolvedHttpQueryInput(
    route,
    addVersionInputSchema(route.trail, merged),
    authoredSchema
  );
};

export const resolveHttpQueryInputSchema = (
  route: HttpRouteDefinition,
  input: unknown,
  context: HttpExecutionContext | undefined
): Readonly<Record<string, unknown>> | undefined =>
  resolveHttpQueryInput(route, input, context).inputSchema;

/**
 * Partition a parsed request input into the trail input plus per-layer
 * inputs, using each layer's routing table.
 *
 * Layer-rendered parameter names are stripped from the trail input so the
 * trail's schema validation only ever sees its own fields. A layer that
 * received no parameters is omitted from `layerInputs` so consumers can
 * cleanly assert which layers were activated by the request.
 */
const partitionHttpInput = (
  input: unknown,
  renderings: readonly HttpLayerInputRendering[]
): {
  readonly trailInput: unknown;
  readonly layerInputs: Record<string, unknown>;
} => {
  if (renderings.length === 0 || !isJsonObjectSchema(input)) {
    return { layerInputs: {}, trailInput: input };
  }
  const record = input as Record<string, unknown>;
  const claimedKeys = new Set<string>();
  const layerInputs: Record<string, unknown> = {};
  for (const rendering of renderings) {
    const layerInput: Record<string, unknown> = {};
    let received = false;
    for (const [paramName, fieldName] of rendering.routing) {
      claimedKeys.add(paramName);
      const value = record[paramName];
      if (value === undefined) {
        continue;
      }
      layerInput[fieldName] = value;
      received = true;
    }
    if (received) {
      layerInputs[rendering.layerName] = layerInput;
    }
  }
  const trailInput: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (claimedKeys.has(key)) {
      continue;
    }
    trailInput[key] = value;
  }
  return { layerInputs, trailInput };
};

// ---------------------------------------------------------------------------
// Execute factory
// ---------------------------------------------------------------------------

/** Resolve credentials and OAuth presentation before application execution. */
const resolveHttpExecutionPermit = async (
  graph: Topo,
  t: Trail<unknown, unknown, unknown>,
  options: DeriveHttpRoutesOptions,
  request: HttpExecutionContext | undefined,
  requestId: string | undefined
): Promise<Result<BasePermit | undefined, Error>> => {
  const permitResolution = await resolveHttpPermit(
    graph,
    options,
    request,
    requestId,
    t.permit !== undefined
  );
  const oauth = request?.oauth;
  if (
    oauth !== undefined &&
    (permitResolution.isErr() ||
      (t.permit !== undefined && t.permit !== 'public'))
  ) {
    const metadataUrl = oauth.metadataUrl();
    if (metadataUrl !== undefined) {
      const authorization = resolveSurfaceAuthorization({
        permit: permitResolution,
        resourceMetadataUrl: metadataUrl,
        trail: t,
      });
      if (authorization.isErr()) {
        return authorization;
      }
      if (authorization.value.kind === 'challenge') {
        oauth.onChallenge(authorization.value);
        return Result.err(authorization.value.error);
      }
    }
  }
  if (permitResolution.isErr()) {
    return permitResolution;
  }
  const permit = permitResolution.value;
  if (permit !== undefined) {
    oauth?.onPermit();
  }
  return permitResolution;
};

/**
 * Create an `execute` function for a single trail.
 *
 * Delegates to the centralized `executeTrail` pipeline in core.
 * The returned function returns a `Result` and never throws.
 */
const createExecute =
  (
    graph: Topo,
    t: Trail<unknown, unknown, unknown>,
    layers: readonly Layer[],
    options: DeriveHttpRoutesOptions,
    layerRenderings: readonly HttpLayerInputRendering[]
  ): HttpRouteDefinition['execute'] =>
  async (input, requestId, abortSignal, request) => {
    const versionedInput = splitHttpSurfaceVersion(
      input,
      request,
      t.version !== undefined
    );
    const { trailInput, layerInputs } = partitionHttpInput(
      versionedInput.input,
      layerRenderings
    );
    const permitResolution = await resolveHttpExecutionPermit(
      graph,
      t,
      options,
      request,
      requestId
    );
    if (permitResolution.isErr()) {
      return permitResolution;
    }
    const permit = permitResolution.value;
    return await executeTrail(t, trailInput, {
      abortSignal,
      configValues: options.configValues,
      createContext: surfaceContextFactory(options),
      ctx: withHttpSurface(requestId, layers),
      dryRun: request?.dryRun,
      ...(Object.keys(layerInputs).length === 0 ? {} : { layerInputs }),
      ...(permit === undefined ? {} : { permit }),
      resources: options.resources,
      surfaceLayers: layers,
      topo: graph,
      topoLayers: graph.layers,
      ...(versionedInput.version === undefined
        ? {}
        : { version: versionedInput.version }),
    });
  };

/**
 * Internal executor signature used for shared webhook source fan-out.
 *
 * Unlike the public `HttpRouteDefinition['execute']`, this accepts an
 * `activationFireId` so a single inbound request can share one activation
 * fire ID across every consumer fan-out — letting observability correlate
 * sibling consumers as one activation root.
 */
type WebhookConsumerExecute = (
  input: unknown,
  requestId: string | undefined,
  abortSignal: AbortSignal | undefined,
  request: HttpExecutionContext | undefined,
  activationFireId: string
) => Promise<Result<unknown, Error>>;

const createWebhookConsumerExecute =
  (
    graph: Topo,
    t: Trail<unknown, unknown, unknown>,
    activationEntry: ActivationEntry,
    source: WebhookSource,
    layers: readonly Layer[],
    options: DeriveHttpRoutesOptions,
    layerRenderings: readonly HttpLayerInputRendering[]
  ): WebhookConsumerExecute =>
  async (input, requestId, abortSignal, request, activationFireId) => {
    const predicate = getActivationWherePredicate(activationEntry.where);
    if (predicate !== undefined) {
      let shouldRun = false;
      try {
        shouldRun = await predicate(input);
      } catch (error) {
        return Result.err(
          new ValidationError(
            `Webhook source "${source.id}" activation predicate failed`,
            { cause: error instanceof Error ? error : new Error(String(error)) }
          )
        );
      }
      if (!shouldRun) {
        return Result.ok();
      }
    }

    const activation = webhookActivationProvenance(source, activationFireId);
    const traceContext = await recordWebhookActivationTrace(
      graph,
      source,
      activation,
      t.id,
      'activation.webhook',
      'ok'
    );
    const versionedInput = splitHttpSurfaceVersion(
      input,
      request,
      t.version !== undefined
    );
    const { trailInput, layerInputs } = partitionHttpInput(
      versionedInput.input,
      layerRenderings
    );
    const permitResolution = await resolveHttpExecutionPermit(
      graph,
      t,
      options,
      request,
      requestId
    );
    if (permitResolution.isErr()) {
      return permitResolution;
    }
    const permit = permitResolution.value;
    return await executeTrail(t, trailInput, {
      abortSignal,
      configValues: options.configValues,
      createContext: surfaceContextFactory(options),
      ctx: withWebhookActivation(activation, requestId, traceContext, layers),
      ...(Object.keys(layerInputs).length === 0 ? {} : { layerInputs }),
      ...(permit === undefined ? {} : { permit }),
      resources: options.resources,
      surfaceLayers: layers,
      topo: graph,
      topoLayers: graph.layers,
      ...(versionedInput.version === undefined
        ? {}
        : { version: versionedInput.version }),
    });
  };

/**
 * Wrap a single-consumer webhook executor as the public `execute` function.
 *
 * Generates one activation fire ID per inbound request, matching the fan-out
 * behavior so single and merged routes share the same observability shape.
 */
const createWebhookExecute =
  (consumerExecute: WebhookConsumerExecute): HttpRouteDefinition['execute'] =>
  async (input, requestId, abortSignal, request) =>
    await consumerExecute(
      input,
      requestId,
      abortSignal,
      request,
      createWebhookActivationFireId()
    );

// ---------------------------------------------------------------------------
// Builder helpers
// ---------------------------------------------------------------------------

/** Filter topo items to eligible trails. */
const eligibleTrails = (
  graph: Topo,
  options: DeriveHttpRoutesOptions
): Trail<unknown, unknown, unknown>[] =>
  filterSurfaceTrails(graph.list(), {
    exclude: options.exclude,
    include: options.include,
    intent: options.intent,
    surface: 'http',
  });

const isInternalTrail = (trail: Trail<unknown, unknown, unknown>): boolean =>
  trail.visibility === 'internal' || trail.meta?.['internal'] === true;

const matchesAnyPattern = (
  trailId: string,
  patterns: readonly string[] | undefined
): boolean =>
  patterns !== undefined &&
  patterns.some((pattern) => matchesTrailPattern(trailId, pattern));

const passesIncludeFilter = (
  trailId: string,
  include: readonly string[] | undefined
): boolean =>
  include === undefined ||
  include.length === 0 ||
  matchesAnyPattern(trailId, include);

const eligibleWebhookTrails = (
  graph: Topo,
  options: DeriveHttpRoutesOptions
): Trail<unknown, unknown, unknown>[] =>
  graph.list().filter((trail) => {
    if (
      !trail.activationSources.some(({ source }) => source.kind === 'webhook')
    ) {
      return false;
    }
    if (!isTrailAvailableForSurface(trail, 'http')) {
      return false;
    }
    if (isInternalTrail(trail) && !options.include?.includes(trail.id)) {
      return false;
    }
    if (matchesAnyPattern(trail.id, options.exclude)) {
      return false;
    }
    if (!passesIncludeFilter(trail.id, options.include)) {
      return false;
    }
    return (
      options.intent === undefined ||
      options.intent.length === 0 ||
      options.intent.includes(trail.intent)
    );
  });

/** Build a single route definition from a trail. */
const buildRoute = (
  graph: Topo,
  trail: Trail<unknown, unknown, unknown>,
  basePath: string,
  layers: readonly Layer[],
  options: DeriveHttpRoutesOptions
): HttpRouteDefinition => {
  const method = deriveMethod(trail);
  const path = deriveHttpPath(basePath, trail.id);
  const attachedLayers = collectAttachedTypedLayers(
    graph,
    trail,
    options.layers
  );
  const inputRendering = renderHttpInputSchema(trail, attachedLayers);
  const inputSchema = addVersionInputSchema(trail, inputRendering.schema);
  const versions = deriveSurfaceTrailVersionRenderings(trail);
  return {
    execute: createExecute(
      graph,
      trail,
      layers,
      options,
      inputRendering.renderings
    ),
    ...(inputSchema === undefined ? {} : { inputSchema }),
    inputSource: deriveHttpInputSource(method),
    ...(inputRendering.renderings.length === 0
      ? {}
      : { layerInputRenderings: inputRendering.renderings }),
    method,
    path,
    trail,
    trailId: trail.id,
    ...(versions === undefined ? {} : { versions }),
  };
};

const normalizeSourcePath = (basePath: string, sourcePath: string): string => {
  const base = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
  return `${base}${sourcePath}`;
};

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

type ZodSchemaInput = Parameters<typeof validateInput>[0];

const isZodSchema = (value: unknown): value is ZodSchemaInput =>
  isObjectRecord(value) && typeof value['safeParse'] === 'function';

const parseOutputSchema = (
  parse: WebhookSource['parse'] | undefined
): ZodSchemaInput | undefined => {
  if (isZodSchema(parse)) {
    return parse;
  }
  if (isObjectRecord(parse) && isZodSchema(parse['output'])) {
    return parse['output'];
  }
  return undefined;
};

const webhookValidationMessage = (
  source: ActivationSource,
  issues: ReturnType<typeof validateWebhookSource>
): string =>
  `Webhook source "${source.id}" is invalid: ${issues.map((issue) => `${issue.field}: ${issue.message}`).join('; ')}`;

const toWebhookSource = (
  source: ActivationSource
): Result<WebhookSource, Error> => {
  const issues = validateWebhookSource(source);
  if (issues.length > 0) {
    return Result.err(
      new ValidationError(webhookValidationMessage(source, issues), {
        context: { issues },
      })
    );
  }
  const webhookSource = source as WebhookSource;
  const method = (source.method ?? 'POST').trim().toUpperCase();
  const path = source.path?.trim();
  if (method === webhookSource.method && path === webhookSource.path) {
    return Result.ok(webhookSource);
  }
  return Result.ok(
    Object.freeze({
      ...webhookSource,
      method,
      path,
    }) as WebhookSource
  );
};

const createWebhookInputParser =
  (source: WebhookSource): HttpRouteDefinition['parseWebhookInput'] =>
  (rawPayload) => {
    const schema = parseOutputSchema(source.parse);
    if (schema === undefined) {
      return Result.err(
        new ValidationError(
          `Webhook source "${source.id}" does not expose a parse output schema`
        )
      );
    }
    const parsed = validateInput(schema, rawPayload);
    if (parsed.isErr()) {
      return Result.err(
        new ValidationError(
          `Webhook source "${source.id}" payload is invalid: ${parsed.error.message}`,
          {
            cause: parsed.error,
            ...(parsed.error.context === undefined
              ? {}
              : { context: parsed.error.context }),
          }
        )
      );
    }
    return parsed;
  };

const WEBHOOK_CONSUMERS = Symbol('webhookConsumers');
const WEBHOOK_INVALID_RECORDERS = Symbol('webhookInvalidRecorders');

type WebhookInvalidRecorder = NonNullable<
  HttpRouteDefinition['recordWebhookInvalid']
>;

type MergeableWebhookRoute = HttpRouteDefinition & {
  readonly [WEBHOOK_CONSUMERS]?: readonly WebhookConsumerExecute[];
  readonly [WEBHOOK_INVALID_RECORDERS]?: readonly WebhookInvalidConsumerRecorder[];
};

/**
 * Wrap a webhook source's `verify` for the route boundary.
 *
 * Sources that declare `resources` get a resource-capable context: the
 * declared resources are resolved (honoring surface overrides and config
 * values) for the duration of the verification and released afterwards,
 * so signature checks can reach stores holding per-endpoint secrets.
 */
const createWebhookVerifier =
  (
    source: WebhookSource,
    options: DeriveHttpRoutesOptions
  ): ((request: WebhookVerifyRequest) => Promise<Result<void, Error>>) =>
  async (request) => {
    const declared = source.resources ?? [];
    if (source.verify === undefined || declared.length === 0) {
      return await verifyWebhookRequest(source, request);
    }

    // The verifier's context goes through the same posture filter as the
    // consumer's: a seeded permit never reaches `verify` on a network surface.
    const factory = surfaceContextFactory(options);
    const seed = factory === undefined ? undefined : await factory();
    const scope = await createResources(
      { resources: declared },
      createTrailContext(seed),
      options.resources,
      options.configValues
    );
    if (scope.isErr()) {
      return scope;
    }
    const verified = await verifyWebhookRequest(
      source,
      request,
      scope.value.ctx
    );
    try {
      await scope.value.release();
    } catch (error: unknown) {
      if (verified.isErr()) {
        return verified;
      }
      return Result.err(
        error instanceof Error ? error : new Error(String(error))
      );
    }
    return verified;
  };

const buildWebhookRoute = (
  graph: Topo,
  trail: Trail<unknown, unknown, unknown>,
  activation: ActivationEntry,
  basePath: string,
  layers: readonly Layer[],
  options: DeriveHttpRoutesOptions
): Result<HttpRouteDefinition, Error> => {
  const source = toWebhookSource(activation.source);
  if (source.isErr()) {
    return source;
  }
  const attachedLayers = collectAttachedTypedLayers(
    graph,
    trail,
    options.layers
  );
  const inputRendering = renderHttpInputSchema(trail, attachedLayers);
  const inputSchema = addVersionInputSchema(trail, inputRendering.schema);
  const versions = deriveSurfaceTrailVersionRenderings(trail);
  const consumerExecute = createWebhookConsumerExecute(
    graph,
    trail,
    activation,
    source.value,
    layers,
    options,
    inputRendering.renderings
  );
  const consumerInvalidRecorder = createWebhookInvalidRecorder(
    graph,
    source.value,
    trail.id
  );
  const route: MergeableWebhookRoute = {
    [WEBHOOK_CONSUMERS]: [consumerExecute],
    [WEBHOOK_INVALID_RECORDERS]: [consumerInvalidRecorder],
    execute: createWebhookExecute(consumerExecute),
    ...(inputSchema === undefined ? {} : { inputSchema }),
    inputSource: 'webhook',
    ...(inputRendering.renderings.length === 0
      ? {}
      : { layerInputRenderings: inputRendering.renderings }),
    method: source.value.method,
    parseWebhookInput: createWebhookInputParser(source.value),
    path: normalizeSourcePath(basePath, source.value.path),
    recordWebhookInvalid: createWebhookInvalidPublicRecorder(
      consumerInvalidRecorder
    ),
    trail,
    trailId: trail.id,
    verifyWebhook: createWebhookVerifier(source.value, options),
    ...(versions === undefined ? {} : { versions }),
    webhookSource: source.value,
    webhookTrails: [trail],
  };
  return Result.ok(route);
};

// ---------------------------------------------------------------------------
// Collision detection
// ---------------------------------------------------------------------------

/** Derive the lookup key for (method, path) collision detection. */
const routeKey = (route: HttpRouteDefinition): `${string} ${string}` =>
  `${route.method} ${route.path}`;

const isSameWebhookSourceLocation = (
  left: HttpRouteDefinition,
  right: HttpRouteDefinition
): boolean =>
  left.inputSource === 'webhook' &&
  right.inputSource === 'webhook' &&
  left.webhookSource !== undefined &&
  right.webhookSource !== undefined &&
  left.webhookSource.id === right.webhookSource.id &&
  left.webhookSource.method === right.webhookSource.method &&
  left.webhookSource.path === right.webhookSource.path;

/**
 * Two webhook source routes can only merge when they declare the same
 * verifier identity. Reference equality on `verify` matches the rendering
 * model used elsewhere — a shared source object always passes, while two
 * separately-declared verifier functions are treated as distinct policies
 * even when their bodies look equivalent.
 */
const hasMatchingWebhookVerifier = (
  left: HttpRouteDefinition,
  right: HttpRouteDefinition
): boolean => left.webhookSource?.verify === right.webhookSource?.verify;

/**
 * Two webhook source routes can only merge when they declare the same parse
 * contract identity. Reference equality on `parse` mirrors the verifier rule:
 * a shared source object always passes, while two separately-declared parse
 * schemas (or handlers) are treated as distinct contracts even when their
 * shapes look equivalent. Without this check the merged route silently keeps
 * whichever parser registered first, so payloads valid for later consumers
 * could be rejected and unintended shapes could be passed downstream.
 */
const hasMatchingWebhookParse = (
  left: HttpRouteDefinition,
  right: HttpRouteDefinition
): boolean => left.webhookSource?.parse === right.webhookSource?.parse;

/**
 * Envelope facts must agree before merging: the merged route delivers one
 * envelope shape, so diverging `rawBody`/`headers` declarations would
 * silently drop a consumer's declared fields.
 */
const hasMatchingWebhookEnvelope = (
  left: HttpRouteDefinition,
  right: HttpRouteDefinition
): boolean =>
  (left.webhookSource?.rawBody === true) ===
    (right.webhookSource?.rawBody === true) &&
  JSON.stringify(left.webhookSource?.headers ?? null) ===
    JSON.stringify(right.webhookSource?.headers ?? null);

const webhookConsumers = (
  route: MergeableWebhookRoute
): readonly WebhookConsumerExecute[] | undefined => route[WEBHOOK_CONSUMERS];

const webhookInvalidRecorders = (
  route: MergeableWebhookRoute
): readonly WebhookInvalidConsumerRecorder[] =>
  route[WEBHOOK_INVALID_RECORDERS] ?? [];

type MergeWebhookOutcome =
  | { readonly kind: 'merged'; readonly route: HttpRouteDefinition }
  | { readonly kind: 'verifier-mismatch'; readonly error: ValidationError }
  | { readonly kind: 'parse-mismatch'; readonly error: ValidationError }
  | { readonly kind: 'not-mergeable' };

const mergeWebhookRoutes = (
  existing: HttpRouteDefinition,
  route: HttpRouteDefinition
): MergeWebhookOutcome => {
  if (!isSameWebhookSourceLocation(existing, route)) {
    return { kind: 'not-mergeable' };
  }
  if (!hasMatchingWebhookVerifier(existing, route)) {
    return {
      error: new ValidationError(
        `HTTP route collision: trails "${existing.trailId}" and "${route.trailId}" share webhook source "${existing.webhookSource?.id}" on ${route.method} ${route.path} but declare a mismatched webhook verifier policy. Reuse the same WebhookSource object so both consumers run under one verifier.`
      ),
      kind: 'verifier-mismatch',
    };
  }
  if (!hasMatchingWebhookParse(existing, route)) {
    return {
      error: new ValidationError(
        `HTTP route collision: trails "${existing.trailId}" and "${route.trailId}" share webhook source "${existing.webhookSource?.id}" on ${route.method} ${route.path} but declare a mismatched webhook parse contract. Reuse the same WebhookSource object so both consumers parse payloads under one contract.`
      ),
      kind: 'parse-mismatch',
    };
  }
  if (!hasMatchingWebhookEnvelope(existing, route)) {
    return {
      error: new ValidationError(
        `HTTP route collision: trails "${existing.trailId}" and "${route.trailId}" share webhook source "${existing.webhookSource?.id}" on ${route.method} ${route.path} but declare mismatched rawBody/headers envelope facts. Reuse the same WebhookSource object so both consumers receive one envelope shape.`
      ),
      kind: 'parse-mismatch',
    };
  }

  const existingConsumers = webhookConsumers(existing as MergeableWebhookRoute);
  const incomingConsumers = webhookConsumers(route as MergeableWebhookRoute);
  if (existingConsumers === undefined || incomingConsumers === undefined) {
    return { kind: 'not-mergeable' };
  }
  const consumers: readonly WebhookConsumerExecute[] = [
    ...existingConsumers,
    ...incomingConsumers,
  ];

  const recorders = [
    ...webhookInvalidRecorders(existing as MergeableWebhookRoute),
    ...webhookInvalidRecorders(route as MergeableWebhookRoute),
  ] as const;

  // Fan-out: every consumer's recorder must fire on parse/verify failures so
  // each trail emits its own activation.webhook.invalid trace record. A
  // single activation fire ID is generated per inbound failed request and
  // shared across all recorders so observability can correlate the sibling
  // invalid records as one activation root, mirroring the success path. A
  // recorder failure must not prevent the remaining recorders from running.
  const recordWebhookInvalidFanOut: WebhookInvalidRecorder | undefined =
    recorders.length === 0
      ? undefined
      : async (errorCategory) => {
          const activationFireId = createWebhookActivationFireId();
          await Promise.all(
            recorders.map(async (record) => {
              try {
                await record(errorCategory, activationFireId);
              } catch {
                // Recorder failures must never short-circuit the fan-out;
                // sink errors are already swallowed inside writeToSink.
              }
            })
          );
        };

  const merged: MergeableWebhookRoute = {
    ...existing,
    [WEBHOOK_CONSUMERS]: consumers,
    [WEBHOOK_INVALID_RECORDERS]: recorders,
    inputSchema: mergeHttpInputSchemas(existing.inputSchema, route.inputSchema),
    layerInputRenderings: [
      ...(existing.layerInputRenderings ?? []),
      ...(route.layerInputRenderings ?? []),
    ],
    webhookTrails: [
      ...(existing.webhookTrails ?? [existing.trail]),
      ...(route.webhookTrails ?? [route.trail]),
    ],
    ...(recordWebhookInvalidFanOut === undefined
      ? {}
      : { recordWebhookInvalid: recordWebhookInvalidFanOut }),
    async execute(input, requestId, abortSignal, request) {
      // One activation fire ID per inbound webhook request, shared across every
      // fan-out consumer so observability can correlate them as siblings of a
      // single activation root.
      const activationFireId = createWebhookActivationFireId();

      // Fan-out: every consumer must get its attempt even when an earlier
      // consumer fails. Remember the first error, run the rest, and only
      // surface ok when every consumer succeeded.
      const values: unknown[] = [];
      let firstError: Result<unknown, Error> | undefined;
      let firstChallenge:
        | Extract<SurfaceAuthorization, { kind: 'challenge' }>
        | undefined;
      for (const consumerExecute of consumers) {
        let consumerChallenge:
          | Extract<SurfaceAuthorization, { kind: 'challenge' }>
          | undefined;
        const consumerRequest =
          request?.oauth === undefined
            ? request
            : {
                ...request,
                oauth: {
                  ...request.oauth,
                  onChallenge: (
                    challenge: Extract<
                      SurfaceAuthorization,
                      { kind: 'challenge' }
                    >
                  ) => {
                    consumerChallenge = challenge;
                  },
                },
              };
        const result = await consumerExecute(
          input,
          requestId,
          abortSignal,
          consumerRequest,
          activationFireId
        );
        if (result.isErr()) {
          if (firstError === undefined) {
            firstError = result;
            firstChallenge = consumerChallenge;
          }
          continue;
        }
        values.push(result.value);
      }
      if (firstError !== undefined) {
        if (firstChallenge !== undefined) {
          request?.oauth?.onChallenge(firstChallenge);
        }
        return firstError;
      }
      return Result.ok(values);
    },
  };
  return { kind: 'merged', route: merged };
};

/** Register a route, checking for (path, method) collisions. */
const registerRoute = (
  route: HttpRouteDefinition,
  seenRoutes: Map<string, HttpRouteDefinition>,
  routes: HttpRouteDefinition[]
): Result<void, Error> => {
  const key = routeKey(route);
  const existing = seenRoutes.get(key);
  if (existing !== undefined) {
    const outcome = mergeWebhookRoutes(existing, route);
    if (outcome.kind === 'merged') {
      seenRoutes.set(key, outcome.route);
      const routeIndex = routes.indexOf(existing);
      if (routeIndex !== -1) {
        routes[routeIndex] = outcome.route;
      }
      return Result.ok();
    }
    if (
      outcome.kind === 'verifier-mismatch' ||
      outcome.kind === 'parse-mismatch'
    ) {
      return Result.err(outcome.error);
    }
    return Result.err(
      new ValidationError(
        `HTTP route collision: trails "${existing.trailId}" and "${route.trailId}" both derive ${route.method} ${route.path}`
      )
    );
  }
  seenRoutes.set(key, route);
  routes.push(route);
  return Result.ok();
};

/** Accumulate route definitions, returning early on the first collision. */
const accumulateRoutes = (
  graph: Topo,
  trails: Trail<unknown, unknown, unknown>[],
  webhookTrails: Trail<unknown, unknown, unknown>[],
  basePath: string,
  layers: readonly Layer[],
  options: DeriveHttpRoutesOptions
): Result<HttpRouteDefinition[], Error> => {
  const routes: HttpRouteDefinition[] = [];
  const seenRoutes = new Map<string, HttpRouteDefinition>();

  for (const trail of trails) {
    const route = buildRoute(graph, trail, basePath, layers, options);
    const registered = registerRoute(route, seenRoutes, routes);
    if (registered.isErr()) {
      return registered;
    }
  }

  for (const trail of webhookTrails) {
    for (const activation of trail.activationSources) {
      if (activation.source.kind !== 'webhook') {
        continue;
      }
      const route = buildWebhookRoute(
        graph,
        trail,
        activation,
        basePath,
        layers,
        options
      );
      if (route.isErr()) {
        return route;
      }
      const registered = registerRoute(route.value, seenRoutes, routes);
      if (registered.isErr()) {
        return registered;
      }
    }
  }

  return Result.ok(routes);
};

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

const validateNetworkVerifier = (
  trails: readonly Trail<unknown, unknown, unknown>[],
  options: DeriveHttpRoutesOptions
): Result<void, Error> => {
  if (
    options.credentialPosture !== 'network' ||
    options.resolvePermit !== undefined
  ) {
    return Result.ok();
  }
  const protectedIds = trails
    .filter((t) => t.permit !== undefined && t.permit !== 'public')
    .map((t) => t.id);
  if (protectedIds.length === 0) {
    return Result.ok();
  }
  return Result.err(
    new ValidationError(
      `HTTP network surface exposes protected trails without a permit resolver: ${protectedIds.join(', ')}. Configure resolvePermit with a verifier, or exclude those trails from this surface. A createContext permit is not an identity source on a network surface.`,
      {
        context: {
          code: 'network_surface_missing_verifier',
          trailIds: protectedIds,
        },
      }
    )
  );
};

/**
 * Build HTTP route definitions from a topo.
 *
 * Each trail becomes an HttpRouteDefinition with:
 * - An HTTP method derived from intent (read -> GET, write -> POST, destroy -> DELETE)
 * - A path derived from the trail ID (dots become slashes)
 * - An input source derived from the method (GET -> query, others -> body)
 * - An `execute` function that validates, layers, and runs the implementation
 *
 * Returns `Result.err(ValidationError)` if two trails derive the same
 * (method, path) pair. Returns `Result.ok(routes)` on success.
 *
 * @example
 * ```ts
 * import { deriveHttpRoutes } from '@ontrails/http';
 *
 * const routes = deriveHttpRoutes(graph, { basePath: '/api' });
 * if (routes.isErr()) throw routes.error;
 *
 * for (const route of routes.value) {
 *   console.log(`${route.method} ${route.path}`);
 * }
 * ```
 */
export const deriveHttpRoutes = (
  graph: Topo,
  options: DeriveHttpRoutesOptions = {}
): Result<HttpRouteDefinition[], Error> => {
  const validated = validateSurfaceTopo(graph, options);
  if (validated.isErr()) {
    return validated;
  }
  const trails = eligibleTrails(graph, options);
  // Webhook consumers are activated trails, excluded from `eligibleTrails`,
  // but their routes still enforce the consumer's permit on every delivery.
  const verifier = validateNetworkVerifier(
    [...trails, ...eligibleWebhookTrails(graph, options)],
    options
  );
  if (verifier.isErr()) {
    return verifier;
  }

  const basePath = (options.basePath ?? '').replace(/\/+$/, '');
  const layers = options.layers ?? [];
  return accumulateRoutes(
    graph,
    trails,
    eligibleWebhookTrails(graph, options),
    basePath,
    layers,
    options
  );
};
