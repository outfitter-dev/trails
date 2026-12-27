/**
 * Build MCP tool definitions from a Trails graph.
 *
 * Iterates the topo, generates McpToolDefinition[] with handlers that
 * validate input, compose layers, execute the implementation, and map
 * Results to MCP responses.
 */

import type {
  AudioContent,
  EmbeddedResource,
  ImageContent,
  TextContent,
} from '@modelcontextprotocol/server';
import {
  InternalError,
  Result,
  ValidationError,
  collectAttachedTypedLayers,
  deriveMcpTrailheadDescription,
  deriveSurfaceTrailVersionDeprecation,
  deriveSurfaceTrailVersionDescription,
  deriveSurfaceTrailVersionRenderings,
  deriveStructuredTrailExamples,
  executeTrail,
  expandMcpSurfaceBindings,
  filterSurfaceTrails,
  isBlobRef,
  isTrailsError,
  LAYER_FIELD_RESERVED_NAMES,
  matchesTrailPattern,
  offersDryRun,
  renderLayerFieldName,
  renderPublicSurfaceError,
  resolveSurfaceOverlayBindings,
  toBlobRefDescriptor,
  trailDeclaresInputField,
  validateSurfaceTopo,
  withSurfaceLayerNames,
  zodToJsonSchema,
} from '@ontrails/core';
import type {
  AttachedTypedLayer,
  BasePermit,
  BaseSurfaceOptions,
  BlobRef,
  Layer,
  McpSurfaceBindingExpansion,
  OverlayEnvelopeLike,
  ResourceOverrideMap,
  StructuredTrailExample,
  SurfaceErrorRendering,
  SurfaceTrailVersionRendering,
  Topo,
  Trail,
  TrailContextInit,
  TrailVersionReference,
} from '@ontrails/core';

import type { AssertedKindsPolicy } from '@ontrails/permits';

import type { McpRequestAdmission } from './request-admission.js';
import type { McpAnnotations } from './annotations.js';
import { deriveAnnotations } from './annotations.js';
import {
  resolveMcpPermit,
  surfaceContextFactory,
} from './permit-resolution.js';
import { hasLaunchCredentials } from './launch-credentials.js';
import type { McpLaunchCredentials } from './launch-credentials.js';
import { createMcpProgressCallback } from './progress.js';
import { deriveToolName } from './tool-name.js';
import {
  deriveMcpOutputRendering,
  renderLegacyMcpResult,
} from './output-rendering.js';
import type {
  McpProtocolView,
  McpRuntimeResult,
  McpToolRecord,
} from './output-rendering.js';

/**
 * Metadata key used for structured trail examples on derived MCP tools.
 *
 * @example
 * ```ts
 * import { MCP_TOOL_EXAMPLES_META_KEY } from '@ontrails/mcp';
 *
 * const examples = tool._meta?.[MCP_TOOL_EXAMPLES_META_KEY];
 * ```
 */
export const MCP_TOOL_EXAMPLES_META_KEY = 'ontrails/examples';

/**
 * Metadata key used for public Trails error renderings on MCP tool errors.
 *
 * @example
 * ```ts
 * import { MCP_TOOL_ERROR_META_KEY } from '@ontrails/mcp';
 *
 * const error = result._meta?.[MCP_TOOL_ERROR_META_KEY];
 * ```
 */
export const MCP_TOOL_ERROR_META_KEY = 'ontrails/error';

/**
 * Metadata key used to identify MCP tools derived from surface trailheads.
 *
 * Surface trailheads preserve member trail identity rather than merging member
 * contracts. The metadata names the trailhead and its member trail IDs so clients
 * can inspect the grouped entry before choosing a selected trail.
 *
 * @example
 * ```ts
 * import { MCP_TOOL_TRAILHEAD_META_KEY } from '@ontrails/mcp';
 *
 * const trailhead = tool._meta?.[MCP_TOOL_TRAILHEAD_META_KEY];
 * ```
 */
export const MCP_TOOL_TRAILHEAD_META_KEY = 'ontrails/trailhead';

/**
 * Metadata key used as a compatibility hint for clients that support
 * deferred MCP tool loading.
 *
 * @example
 * ```ts
 * import { MCP_TOOL_DEFERRED_META_KEY } from '@ontrails/mcp';
 *
 * const isDeferred = tool._meta?.[MCP_TOOL_DEFERRED_META_KEY] === true;
 * ```
 */
export const MCP_TOOL_DEFERRED_META_KEY = 'ontrails/deferred';

/**
 * Metadata key set to `true` on the result of a call that asked for a dry run.
 *
 * A server that predates dry run ignores the `dryRun` argument and changes
 * things for real, so a result without this key is not proof of a dry run.
 *
 * @example
 * ```ts
 * import { MCP_TOOL_DRY_RUN_META_KEY } from '@ontrails/mcp';
 *
 * const wasDryRun = result._meta?.[MCP_TOOL_DRY_RUN_META_KEY] === true;
 * ```
 */
export const MCP_TOOL_DRY_RUN_META_KEY = 'ontrails/dryRun';

/**
 * Result metadata key set when the call selected a deprecated trail version.
 * Its value names that version and the guidance the trail records: the
 * successor version, migration steps, a note.
 *
 * @example
 * ```ts
 * import { MCP_TOOL_DEPRECATION_META_KEY } from '@ontrails/mcp';
 *
 * const deprecation = result._meta?.[MCP_TOOL_DEPRECATION_META_KEY];
 * // { version: 1, successor: 3 }
 * ```
 */
export const MCP_TOOL_DEPRECATION_META_KEY = 'ontrails/deprecation';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Options for which tools `deriveMcpTools` builds and how they run trails. */
export interface DeriveMcpToolsOptions extends BaseSurfaceOptions {
  /**
   * Seeds execution context (logger, extensions). It never supplies identity:
   * a permit it returns is discarded. Use `launchCredentials` instead.
   */
  readonly createContext?:
    | (() => TrailContextInit | Promise<TrailContextInit>)
    | undefined;
  /**
   * App-authored overlay envelopes (the same collection compile embeds in
   * `trails.lock`). The `surfaces` overlay's `mcp` bindings are the authored,
   * lockable default: list bindings become grouped trailhead tools and scalar
   * bindings become tool synonyms.
   */
  readonly overlays?: readonly OverlayEnvelopeLike[] | undefined;
  /**
   * Call-site trailhead map. Override-in-context by design: when both this
   * map and overlay `mcp` list bindings are present, the call-site map wins
   * at runtime.
   */
  readonly trailheads?: McpSurfaceTrailheadMap | undefined;
  readonly layers?: readonly Layer[] | undefined;
  readonly resources?: ResourceOverrideMap | undefined;
  readonly resolvePermit?: ResolveMcpPermit | undefined;
  /**
   * Where callers reach this surface from.
   *
   * `host` (the default) is the in-process posture: the launching process is
   * the caller, so `launchCredentials` and a host-supplied `extra.permit` are
   * accepted as the host's own policy. `network` is the posture the
   * fetch-shaped entry sets: identity enters only through `resolvePermit`,
   * `launchCredentials` are refused at build time, `extra.permit` is ignored, a presented bearer with no resolver is an
   * `AuthError`, and protected trails without a resolver are refused at
   * build time. A `createContext` permit is discarded with a diagnostic on
   * both postures.
   */
  readonly credentialPosture?: McpCredentialPosture | undefined;
  /**
   * Credentials the stdio host read from its own launch (see
   * `readMcpLaunchCredentials`): an inline permit, the development permit, or
   * a token.
   * They are reconciled once, on the `in-process` posture of the shared
   * reconciliation, into the permit a request falls back to when it carries
   * no verified identity of its own. Refused on the `network` posture.
   */
  readonly launchCredentials?: McpLaunchCredentials | undefined;
  /**
   * Host policy for asserted launch kinds (the inline and development permits). The
   * launcher does not control it. When omitted it is derived from the topo:
   * allowed with no `auth` resource, denied once one is declared.
   */
  readonly assertedKinds?: AssertedKindsPolicy | undefined;
}

/** See {@link DeriveMcpToolsOptions.credentialPosture}. */
export type McpCredentialPosture = 'host' | 'network';

/** Trail IDs or ID patterns that choose the members of an MCP trailhead. */
export type McpSurfaceTrailheadTrailSelector = string | readonly string[];

/** Surface-side grouped entry over existing trails. */
export interface McpSurfaceTrailheadDefinition {
  readonly trails: McpSurfaceTrailheadTrailSelector;
  readonly description: string;
  readonly visibility?: 'public' | 'internal' | undefined;
  readonly visibilityWideningAccepted?: true | undefined;
  readonly mcp?:
    | {
        readonly loading?: 'deferred' | undefined;
      }
    | undefined;
}

/** Trailhead definitions for an MCP surface, keyed by trailhead ID. */
export type McpSurfaceTrailheadMap = Readonly<
  Record<string, McpSurfaceTrailheadDefinition>
>;

/** Untrusted request credential candidates; the configured resolver owns verification. */
export interface ResolveMcpPermitInput {
  readonly _meta?: Readonly<Record<string, unknown>> | undefined;
  readonly authorization?: string | undefined;
  readonly bearerToken?: string | undefined;
}

/**
 * Host function that verifies an MCP request's credentials and returns a
 * permit.
 */
export type ResolveMcpPermit = (
  input: ResolveMcpPermitInput
) =>
  | Promise<Result<BasePermit | null | undefined, Error>>
  | Result<BasePermit | null | undefined, Error>;

/**
 * An MCP tool derived from a trail, or from a trailhead that groups several.
 */
export interface McpToolDefinition {
  readonly _meta?: Record<string, unknown> | undefined;
  readonly annotations: McpAnnotations | undefined;
  readonly description: string | undefined;
  readonly trailheadId?: string | undefined;
  readonly handler: (
    args: Record<string, unknown>,
    extra: McpExtra
  ) => Promise<McpToolResult>;
  readonly inputSchema: Record<string, unknown>;
  readonly memberTrailIds?: readonly string[] | undefined;
  readonly name: string;
  readonly outputSchema?: Record<string, unknown> | undefined;
  /** The trail ID this tool was derived from. */
  readonly trailId?: string | undefined;
  readonly versions?: readonly SurfaceTrailVersionRendering[] | undefined;
}

/**
 * Request metadata, credentials and callbacks passed to an MCP tool handler.
 */
export interface McpExtra extends McpRequestAdmission {
  /** Application metadata from this request, never proof of identity by itself. */
  readonly _meta?: Readonly<Record<string, unknown>> | undefined;
  readonly authorization?: string | undefined;
  /** The protocol version agreed with the client, when the host knows it. */
  readonly protocolVersion?: string | undefined;
  readonly progressToken?: string | number | undefined;
  /** Report progress to the caller; `total` is absent while it is unknown. */
  readonly sendProgress?:
    | ((
        current: number,
        total?: number | undefined,
        message?: string | undefined
      ) => Promise<void>)
    | undefined;
  readonly abortSignal?: AbortSignal | undefined;
  readonly permit?: BasePermit | undefined;
}

/** Content, structured output and error status returned by an MCP tool. */
export interface McpToolResult {
  readonly _meta?: Record<string, unknown> | undefined;
  readonly content: readonly McpContent[];
  readonly isError?: boolean | undefined;
  readonly structuredContent?: Record<string, unknown> | undefined;
}

/** Trails error details in the metadata of a failed MCP tool result. */
export type McpToolErrorMeta = Omit<SurfaceErrorRendering, 'surface'> & {
  readonly surface: 'mcp';
};

/** MCP content emitted from trail results, validated by the SDK wire boundary. */
export type McpContent =
  | AudioContent
  | EmbeddedResource
  | ImageContent
  | TextContent;

// ---------------------------------------------------------------------------
// Internal helpers (defined before use)
// ---------------------------------------------------------------------------

/** Concatenate an array of Uint8Array chunks into a single Uint8Array. */
const concatChunks = (
  chunks: Uint8Array[],
  totalLength: number
): Uint8Array => {
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
};

/** Collect a ReadableStream into a single Uint8Array. */
const collectStream = async (
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array> => {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value);
      totalLength += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  return concatChunks(chunks, totalLength);
};

/** Resolve BlobRef data to Uint8Array (handles ReadableStream). */
const resolveBlobData = (blob: BlobRef): Promise<Uint8Array> | Uint8Array => {
  if (blob.data instanceof ReadableStream) {
    return collectStream(blob.data);
  }
  return blob.data;
};

type BlobDataResolver = (blob: BlobRef) => Promise<Uint8Array> | Uint8Array;

const uint8ArrayToBase64 = (bytes: Uint8Array): string => {
  // Use btoa with manual conversion for runtime-agnostic base64
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return btoa(binary);
};

/** The one supported protocol version from before `audio` content existed. */
const PROTOCOL_WITHOUT_AUDIO = '2024-11-05';

const blobToContent = async (
  blob: BlobRef,
  protocolVersion: string | undefined,
  resolveData: BlobDataResolver = resolveBlobData
): Promise<McpContent> => {
  const bytes = await resolveData(blob);
  const data = uint8ArrayToBase64(bytes);
  const { mimeType } = blob;
  if (mimeType.startsWith('image/')) {
    return { data, mimeType, type: 'image' };
  }
  if (
    mimeType.startsWith('audio/') &&
    protocolVersion !== PROTOCOL_WITHOUT_AUDIO
  ) {
    return { data, mimeType, type: 'audio' };
  }

  return {
    resource: { blob: data, mimeType, uri: `blob://${blob.name}` },
    type: 'resource',
  };
};

type BlobContentResolver = (blob: BlobRef) => Promise<McpContent>;

const createBlobContentResolver = (
  protocolVersion: string | undefined
): BlobContentResolver => {
  const contentByBlob = new WeakMap<BlobRef, Promise<McpContent>>();
  const dataByStream = new WeakMap<
    ReadableStream<Uint8Array>,
    Promise<Uint8Array>
  >();

  const resolveData: BlobDataResolver = (blob) => {
    if (!(blob.data instanceof ReadableStream)) {
      return blob.data;
    }

    let data = dataByStream.get(blob.data);
    if (data === undefined) {
      data = collectStream(blob.data);
      dataByStream.set(blob.data, data);
    }
    return data;
  };

  return (blob) => {
    let content = contentByBlob.get(blob);
    if (content === undefined) {
      content = blobToContent(blob, protocolVersion, resolveData);
      contentByBlob.set(blob, content);
    }
    return content;
  };
};

const containsBlobRef = (
  value: unknown,
  path = new WeakSet<object>()
): boolean => {
  if (isBlobRef(value)) {
    return true;
  }
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (path.has(value)) {
    return false;
  }
  path.add(value);

  try {
    if (Array.isArray(value)) {
      return value.some((item) => containsBlobRef(item, path));
    }

    return Object.values(value as Record<string, unknown>).some((item) =>
      containsBlobRef(item, path)
    );
  } finally {
    path.delete(value);
  }
};

const toStructuredValue = (
  value: unknown,
  path = new WeakSet<object>()
): unknown => {
  if (isBlobRef(value)) {
    return toBlobRefDescriptor(value);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (path.has(value)) {
    return undefined;
  }
  path.add(value);

  try {
    if (Array.isArray(value)) {
      return value.map((item) => toStructuredValue(item, path));
    }

    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        toStructuredValue(item, path),
      ])
    );
  } finally {
    path.delete(value);
  }
};

const collectBlobRefs = (
  value: unknown,
  path = new WeakSet<object>()
): BlobRef[] => {
  if (isBlobRef(value)) {
    return [value];
  }
  if (value === null || typeof value !== 'object') {
    return [];
  }
  if (path.has(value)) {
    return [];
  }
  path.add(value);

  try {
    const items = Array.isArray(value)
      ? value
      : Object.values(value as Record<string, unknown>);
    return items.flatMap((item) => collectBlobRefs(item, path));
  } finally {
    path.delete(value);
  }
};

const collectBlobContents = async (
  value: unknown,
  resolveContent: BlobContentResolver
): Promise<McpContent[]> =>
  Promise.all(collectBlobRefs(value).map(resolveContent));

/** Separate blob fields from non-blob fields in an object. */
const separateBlobFields = async (
  obj: Record<string, unknown>,
  protocolVersion: string | undefined
): Promise<{
  blobContents: McpContent[];
  hasBlobFields: boolean;
  textFields: Record<string, unknown>;
}> => {
  const resolveContent = createBlobContentResolver(protocolVersion);
  const blobContents: McpContent[] = [];
  const textFields: Record<string, unknown> = {};
  let hasBlobFields = false;
  for (const [key, val] of Object.entries(obj)) {
    if (isBlobRef(val)) {
      hasBlobFields = true;
      blobContents.push(await resolveContent(val));
    } else if (containsBlobRef(val)) {
      hasBlobFields = true;
      blobContents.push(...(await collectBlobContents(val, resolveContent)));
      textFields[key] = toStructuredValue(val);
    } else {
      textFields[key] = val;
    }
  }
  return { blobContents, hasBlobFields, textFields };
};

/** Serialize a mixed blob/text object to MCP content. */
const serializeMixedObject = async (
  obj: Record<string, unknown>,
  protocolVersion: string | undefined
): Promise<readonly McpContent[] | undefined> => {
  const { blobContents, hasBlobFields, textFields } = await separateBlobFields(
    obj,
    protocolVersion
  );
  if (!hasBlobFields) {
    return undefined;
  }
  if (Object.keys(textFields).length > 0) {
    blobContents.unshift({ text: JSON.stringify(textFields), type: 'text' });
  }
  return blobContents;
};

const serializeBlobArray = async (
  value: readonly unknown[],
  protocolVersion: string | undefined
): Promise<readonly McpContent[] | undefined> => {
  if (!containsBlobRef(value)) {
    return undefined;
  }
  const blobContents = await collectBlobContents(
    value,
    createBlobContentResolver(protocolVersion)
  );
  return [
    { text: JSON.stringify(toStructuredValue(value)), type: 'text' },
    ...blobContents,
  ];
};

const serializeOutput = async (
  value: unknown,
  protocolVersion: string | undefined
): Promise<readonly McpContent[]> => {
  if (isBlobRef(value)) {
    return [await blobToContent(value, protocolVersion)];
  }
  if (Array.isArray(value)) {
    const mixed = await serializeBlobArray(value, protocolVersion);
    if (mixed) {
      return mixed;
    }
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const mixed = await serializeMixedObject(
      value as Record<string, unknown>,
      protocolVersion
    );
    if (mixed) {
      return mixed;
    }
  }
  return [{ text: JSON.stringify(value), type: 'text' }];
};

// ---------------------------------------------------------------------------
// Layer input rendering (TRL-474)
// ---------------------------------------------------------------------------

/**
 * Per-layer rendering onto an MCP tool's input schema.
 *
 * `routing` maps the parameter name a consumer sees on the tool to the
 * authored field name on the layer's input schema. When no rename was
 * required the two are the same; on collision the parameter name carries
 * the layer prefix while the routing target preserves the original field.
 */
interface McpLayerInputRendering {
  readonly layerName: string;
  /** parameterName → originalFieldName for this layer. */
  readonly routing: ReadonlyMap<string, string>;
  /** Fragment merged into the top-level input schema's `properties`. */
  readonly properties: Readonly<Record<string, unknown>>;
  /** Field names appended to the top-level `required` list. */
  readonly required: readonly string[];
}

/**
 * Build the camelCase rename target for a layer field collision.
 *
 * The CLI rendering uses `kebab-case` (`<layerName>-<field>`); MCP exposes
 * fields as JSON properties so the corresponding shape is camelCase
 * (`<layerName><FieldCapitalized>`). The shared collision policy lives in
 * `renderLayerFieldName`; this helper just supplies the surface-specific
 * fallback name.
 */
const buildMcpRenameTarget = (
  layerName: string,
  originalName: string
): string => {
  if (originalName.length === 0) {
    return layerName;
  }
  const [head, ...rest] = originalName;
  if (head === undefined) {
    return layerName;
  }
  return `${layerName}${head.toUpperCase()}${rest.join('')}`;
};

const isJsonObjectSchema = (
  value: unknown
): value is { properties?: Record<string, unknown>; required?: string[] } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Render a single layer's input schema into MCP-shaped property and
 * required fragments, applying the deterministic collision rename rule.
 */
const renderMcpLayerInput = (
  layer: Layer,
  claimedNames: Set<string>
): McpLayerInputRendering => {
  if (layer.input === undefined) {
    return {
      layerName: layer.name,
      properties: {},
      required: [],
      routing: new Map(),
    };
  }

  const layerSchema = zodToJsonSchema(layer.input, {
    preserveConstraints: true,
  });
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
    const renamed = buildMcpRenameTarget(layer.name, fieldName);
    const rendering = renderLayerFieldName(
      layer.name,
      fieldName,
      fieldName,
      renamed,
      claimedNames,
      LAYER_FIELD_RESERVED_NAMES
    );
    properties[rendering.claimedName] = fieldSchema;
    if (requiredSet.has(fieldName)) {
      required.push(rendering.claimedName);
    }
    routing.set(rendering.claimedName, rendering.routingTarget);
  }

  return { layerName: layer.name, properties, required, routing };
};

interface McpInputRendering {
  readonly schema: Record<string, unknown>;
  readonly renderings: readonly McpLayerInputRendering[];
}

/**
 * Merge typed layer input schemas into the trail's input schema.
 *
 * Returns the merged input schema published on the MCP tool plus the
 * per-layer routing tables consumed by the handler when partitioning
 * incoming parameters.
 */
const renderMcpInputSchema = (
  trail: Trail<unknown, unknown, unknown>,
  attachedLayers: readonly AttachedTypedLayer[]
): McpInputRendering => {
  const baseSchema = zodToJsonSchema(trail.input, {
    preserveConstraints: true,
  });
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
  const renderings: McpLayerInputRendering[] = [];

  for (const { layer } of attachedLayers) {
    const rendering = renderMcpLayerInput(layer, claimedNames);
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

const TRAIL_VERSION_PARAM = 'trailVersion';

const addMcpVersionInputSchema = (
  trail: Trail<unknown, unknown, unknown>,
  schema: Record<string, unknown>
): Record<string, unknown> => {
  const description = deriveSurfaceTrailVersionDescription(trail);
  if (description === undefined) {
    return schema;
  }
  const properties =
    isJsonObjectSchema(schema) && schema.properties !== undefined
      ? schema.properties
      : undefined;
  return {
    ...schema,
    properties: {
      ...properties,
      [TRAIL_VERSION_PARAM]: { description, type: 'string' },
    },
    type: 'object',
  };
};

const splitMcpSurfaceVersion = (
  args: Record<string, unknown>
): {
  readonly args: Record<string, unknown>;
  readonly version: TrailVersionReference | undefined;
} => {
  const { [TRAIL_VERSION_PARAM]: rawVersion, ...rest } = args;
  return {
    args: rest,
    version:
      typeof rawVersion === 'string' || typeof rawVersion === 'number'
        ? rawVersion
        : undefined,
  };
};

/** Only a versioned trail gives the version argument its meaning. */
const splitTrailVersion = (
  trail: Trail<unknown, unknown, unknown>,
  args: Record<string, unknown>
): ReturnType<typeof splitMcpSurfaceVersion> =>
  trail.version === undefined
    ? { args, version: undefined }
    : splitMcpSurfaceVersion(args);

const DRY_RUN_PARAM = 'dryRun';

/** Offer `dryRun` on a tool that changes something and supports it. */
const addMcpDryRunInputSchema = (
  graph: Topo,
  trail: Trail<unknown, unknown, unknown>,
  schema: Record<string, unknown>
): Record<string, unknown> => {
  if (!offersDryRun(trail, graph)) {
    return schema;
  }
  return {
    ...schema,
    properties: {
      ...(isJsonObjectSchema(schema) ? schema.properties : undefined),
      [DRY_RUN_PARAM]: {
        description: 'Run without making any change',
        type: 'boolean',
      },
    },
    type: 'object',
  };
};

/**
 * Take the reserved `dryRun` argument out of a call. It is read on every tool,
 * offered or not, so that the executor refuses it instead of it being ignored.
 */
const splitMcpDryRun = (
  args: Record<string, unknown>
): Result<
  {
    readonly args: Record<string, unknown>;
    readonly dryRun: boolean | undefined;
  },
  Error
> => {
  const { [DRY_RUN_PARAM]: dryRun, ...rest } = args;
  if (dryRun !== undefined && typeof dryRun !== 'boolean') {
    return Result.err(
      new ValidationError('The "dryRun" argument must be true or false')
    );
  }
  return Result.ok({ args: rest, dryRun });
};

/**
 * Partition a parsed MCP `args` record into the trail input plus per-layer
 * inputs, using each layer's routing table.
 *
 * Layer-rendered parameter names are stripped from the trail input so the
 * trail's schema validation only ever sees its own fields. A layer that
 * received no parameters is omitted from `layerInputs` so consumers can
 * cleanly assert which layers were activated by the request.
 */
const partitionMcpArgs = (
  args: Record<string, unknown>,
  renderings: readonly McpLayerInputRendering[]
): {
  readonly trailInput: Record<string, unknown>;
  readonly layerInputs: Record<string, unknown>;
} => {
  if (renderings.length === 0) {
    return { layerInputs: {}, trailInput: { ...args } };
  }
  const claimedKeys = new Set<string>();
  const layerInputs: Record<string, unknown> = {};
  for (const rendering of renderings) {
    const layerInput: Record<string, unknown> = {};
    let received = false;
    for (const [paramName, fieldName] of rendering.routing) {
      claimedKeys.add(paramName);
      const value = args[paramName];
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
  for (const [key, value] of Object.entries(args)) {
    if (claimedKeys.has(key)) {
      continue;
    }
    trailInput[key] = value;
  }
  return { layerInputs, trailInput };
};

// ---------------------------------------------------------------------------
// Handler factory
// ---------------------------------------------------------------------------

const buildMcpErrorMeta = (
  error: Error,
  rendering: SurfaceErrorRendering
): Record<string, McpToolErrorMeta> | undefined => {
  if (!isTrailsError(error)) {
    return undefined;
  }
  return {
    [MCP_TOOL_ERROR_META_KEY]: {
      ...rendering,
      surface: 'mcp',
    },
  };
};

const mergeMeta = (
  ...entries: readonly (Record<string, unknown> | undefined)[]
): Record<string, unknown> | undefined => {
  const merged = Object.assign(
    {},
    ...(entries.filter(Boolean) as Record<string, unknown>[])
  );
  return Object.keys(merged).length > 0 ? merged : undefined;
};

/** Marks the result of a call that ran as a dry run. */
const DRY_RUN_EVIDENCE: Record<string, unknown> = {
  [MCP_TOOL_DRY_RUN_META_KEY]: true,
};

/** Create an error result for MCP responses. */
const mcpError = (
  error: Error,
  evidence?: Record<string, unknown> | undefined
): McpToolResult => {
  const rendering = renderPublicSurfaceError('mcp', error);
  const meta = mergeMeta(buildMcpErrorMeta(error, rendering), evidence);
  return {
    ...(meta === undefined ? {} : { _meta: meta }),
    content: [{ text: rendering.message, type: 'text' }],
    isError: true,
  };
};

/** Add the MCP surface marker while preserving any existing context extras. */
const withMcpSurface = (
  progressCb: TrailContextInit['progress'],
  layers: readonly Layer[]
): Partial<TrailContextInit> =>
  withSurfaceLayerNames(
    'mcp',
    layers,
    progressCb === undefined ? {} : { progress: progressCb }
  );

/** Execution options every run of a trail on this server shares. */
const trailRunOptions = (
  graph: Topo,
  layers: readonly Layer[],
  options: DeriveMcpToolsOptions,
  call: {
    readonly permit: BasePermit | undefined;
    readonly progress?: TrailContextInit['progress'];
  }
) => ({
  configValues: options.configValues,
  createContext: surfaceContextFactory(options),
  ctx: withMcpSurface(call.progress, layers),
  ...(call.permit === undefined ? {} : { permit: call.permit }),
  resources: options.resources,
  surfaceLayers: layers,
  topo: graph,
  topoLayers: graph.layers,
});

/** What a result says about the call that made it, whether or not it failed. */
const callEvidence = (
  trail: Trail<unknown, unknown, unknown>,
  version: TrailVersionReference | undefined,
  dryRun?: boolean | undefined
): Record<string, unknown> | undefined => {
  const deprecation = deriveSurfaceTrailVersionDeprecation(trail, version);
  return mergeMeta(
    dryRun === true ? DRY_RUN_EVIDENCE : undefined,
    deprecation === undefined
      ? undefined
      : { [MCP_TOOL_DEPRECATION_META_KEY]: deprecation }
  );
};

/** Execution options that the arguments of one call carry beside its input. */
const callOptions = (
  layerInputs: Record<string, unknown>,
  version: TrailVersionReference | undefined
) => ({
  ...(Object.keys(layerInputs).length === 0 ? {} : { layerInputs }),
  ...(version === undefined ? {} : { version }),
});

const createHandler =
  (
    graph: Topo,
    t: Trail<unknown, unknown, unknown>,
    layers: readonly Layer[],
    options: DeriveMcpToolsOptions,
    layerRenderings: readonly McpLayerInputRendering[]
  ): ((
    args: Record<string, unknown>,
    extra: McpExtra
  ) => Promise<McpRuntimeResult>) =>
  async (args, extra): Promise<McpRuntimeResult> => {
    const versionedArgs = splitTrailVersion(t, args);
    // A `dryRun` field in the selected version's own input wins.
    const split = trailDeclaresInputField(
      t,
      DRY_RUN_PARAM,
      versionedArgs.version
    )
      ? Result.ok({ args: versionedArgs.args, dryRun: undefined })
      : splitMcpDryRun(versionedArgs.args);
    if (split.isErr()) {
      return mcpError(split.error, callEvidence(t, versionedArgs.version));
    }
    const { args: callArgs, dryRun } = split.value;
    const evidence = callEvidence(t, versionedArgs.version, dryRun);
    const progressCb = createMcpProgressCallback(extra);
    const { trailInput, layerInputs } = partitionMcpArgs(
      callArgs,
      layerRenderings
    );
    const permitResolution = await resolveMcpPermit(
      { ...options, graph },
      extra
    );
    if (permitResolution.isErr()) {
      return mcpError(permitResolution.error, evidence);
    }
    const result = await executeTrail(t, trailInput, {
      ...trailRunOptions(graph, layers, options, {
        permit: permitResolution.value,
        progress: progressCb,
      }),
      abortSignal: extra.abortSignal,
      dryRun,
      ...callOptions(layerInputs, versionedArgs.version),
    });
    if (result.isOk()) {
      let structuredContent: unknown;
      if (t.output !== undefined) {
        structuredContent = containsBlobRef(result.value)
          ? toStructuredValue(result.value)
          : result.value;
      }
      return {
        ...(evidence === undefined ? {} : { _meta: evidence }),
        content: await serializeOutput(result.value, extra.protocolVersion),
        structuredContent,
      };
    }
    return mcpError(result.error, evidence);
  };

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

/**
 * Build MCP tool definitions from a graph's topology.
 *
 * Each trail in the topo becomes an McpToolDefinition with:
 * - A derived tool name (topo-name-prefixed, underscore-delimited)
 * - JSON Schema input from zodToJsonSchema
 * - MCP annotations from trail meta
 * - A handler that validates, composes layers, executes, and maps results
 */

const buildDescription = (
  trail: Trail<unknown, unknown, unknown>
): string | undefined => trail.description;

const buildMeta = (
  trail: Trail<unknown, unknown, unknown>
): Record<string, unknown> | undefined => {
  const examples = deriveStructuredTrailExamples(trail.examples);
  if (examples === undefined) {
    return undefined;
  }
  return { [MCP_TOOL_EXAMPLES_META_KEY]: examples };
};

/** Derive one authored trail's shared execution and protocol renderings. */
const buildToolRecord = (
  graph: Topo,
  trail: Trail<unknown, unknown, unknown>,
  layers: readonly Layer[],
  options: DeriveMcpToolsOptions
): McpToolRecord => {
  const rawAnnotations = deriveAnnotations(trail);
  const annotations =
    Object.keys(rawAnnotations).length > 0 ? rawAnnotations : undefined;
  const rendering = deriveMcpOutputRendering(trail);
  const attachedLayers = collectAttachedTypedLayers(
    graph,
    trail,
    options.layers
  );
  const inputRendering = renderMcpInputSchema(trail, attachedLayers);
  // The trail's own `dryRun` field wins over the argument.
  const ownsDryRun = trailDeclaresInputField(trail, DRY_RUN_PARAM);
  const versionedSchema = addMcpVersionInputSchema(
    trail,
    inputRendering.schema
  );
  const inputSchema = ownsDryRun
    ? versionedSchema
    : addMcpDryRunInputSchema(graph, trail, versionedSchema);
  const versions = deriveSurfaceTrailVersionRenderings(trail);
  const common = {
    _meta: buildMeta(trail),
    annotations,
    description: buildDescription(trail),
    inputSchema,
    name: deriveToolName(graph.name, trail.id),
    trailId: trail.id,
    ...(versions === undefined ? {} : { versions }),
  };
  const execute = createHandler(
    graph,
    trail,
    layers,
    options,
    inputRendering.renderings
  );
  return {
    execute: async (input, { abortSignal, permit }) => {
      const { args, version } = splitTrailVersion(trail, { ...input });
      const { layerInputs, trailInput } = partitionMcpArgs(
        args,
        inputRendering.renderings
      );
      const result = await executeTrail(trail, trailInput, {
        ...trailRunOptions(graph, layers, options, { permit }),
        abortSignal,
        ...callOptions(layerInputs, version),
      });
      return result.map((value) =>
        containsBlobRef(value) ? toStructuredValue(value) : value
      );
    },
    legacy: {
      ...common,
      handler: async (args, extra) =>
        renderLegacyMcpResult(
          await execute(args, extra),
          rendering?.legacyWrapAsData(splitTrailVersion(trail, args).version) ??
            false
        ),
      outputSchema: rendering?.legacySchema,
    },
    modern: { ...common, handler: execute, outputSchema: rendering?.schema },
  };
};

type ToolRecordFor = (trail: Trail<unknown, unknown, unknown>) => McpToolRecord;

const trailheadSelectors = (
  selector: McpSurfaceTrailheadTrailSelector
): readonly string[] => (typeof selector === 'string' ? [selector] : selector);

const matchesTrailheadSelector = (
  trailId: string,
  selector: McpSurfaceTrailheadTrailSelector
): boolean =>
  trailheadSelectors(selector).some((pattern) =>
    matchesTrailPattern(trailId, pattern)
  );

interface TrailheadMemberTool {
  readonly record: McpToolRecord;
  readonly trail: Trail<unknown, unknown, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const buildTrailheadInputSchema = (
  members: readonly TrailheadMemberTool[]
): Record<string, unknown> => ({
  anyOf: members.map(({ record, trail }) => ({
    properties: {
      input: record.legacy.inputSchema,
      trail: { const: trail.id },
    },
    required: ['trail', 'input'],
    type: 'object',
  })),
  properties: {
    input: { type: 'object' },
    trail: {
      enum: members.map(({ trail }) => trail.id),
      type: 'string',
    },
  },
  required: ['trail', 'input'],
  type: 'object',
});

const buildTrailheadOutputSchema = (
  members: readonly TrailheadMemberTool[],
  view: McpProtocolView
): Record<string, unknown> => {
  const outputSchemas = members.map(
    ({ record }) => record[view].outputSchema ?? {}
  );
  return {
    properties: {
      output:
        outputSchemas.length === 1
          ? (outputSchemas[0] ?? {})
          : { anyOf: outputSchemas },
      trail: {
        enum: members.map(({ trail }) => trail.id),
        type: 'string',
      },
    },
    required: ['trail', 'output'],
    type: 'object',
  };
};

const parseJsonTextContent = (
  content: readonly McpContent[]
): unknown | undefined => {
  const text = content.find((item) => item.type === 'text')?.text;
  if (text === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

const wrapTrailheadResult = (
  trailId: string,
  result: McpRuntimeResult
): McpToolResult => {
  if (result.isError === true) {
    return renderLegacyMcpResult(result);
  }
  const output =
    result.structuredContent === undefined
      ? (parseJsonTextContent(result.content) ?? null)
      : result.structuredContent;
  const envelope = { output, trail: trailId };
  return {
    ...(result._meta === undefined ? {} : { _meta: result._meta }),
    content: [
      { text: JSON.stringify(envelope), type: 'text' },
      ...result.content.filter((item) => item.type !== 'text'),
    ],
    structuredContent: envelope,
  };
};

const createTrailheadHandler = (
  trailheadId: string,
  members: readonly TrailheadMemberTool[],
  view: McpProtocolView
): McpToolDefinition['handler'] => {
  const byTrailId = new Map(
    members.map((member) => [member.trail.id, member.record[view]])
  );

  return async (args, extra): Promise<McpToolResult> => {
    const trailId = typeof args['trail'] === 'string' ? args['trail'] : '';
    const tool = byTrailId.get(trailId);
    if (tool === undefined) {
      return mcpError(
        new ValidationError(
          `MCP trailhead "${trailheadId}" received unknown trail selector "${trailId || '(missing)'}"`
        )
      );
    }

    // Ignored here, a request for a dry run would become a real call.
    if (Object.hasOwn(args, DRY_RUN_PARAM)) {
      return mcpError(
        new ValidationError(
          `MCP trailhead "${trailheadId}" takes "${DRY_RUN_PARAM}" inside "input", not beside it`
        )
      );
    }

    const { input } = args;
    if (!isRecord(input)) {
      return mcpError(
        new ValidationError(
          `MCP trailhead "${trailheadId}" expects an object input for trail "${trailId}"`
        )
      );
    }

    return wrapTrailheadResult(trailId, await tool.handler(input, extra));
  };
};

const deriveTrailheadIntent = (
  members: readonly TrailheadMemberTool[]
): Pick<Trail<unknown, unknown, unknown>, 'intent'>['intent'] => {
  if (members.every(({ trail }) => trail.intent === 'read')) {
    return 'read';
  }
  if (members.some(({ trail }) => trail.intent === 'destroy')) {
    return 'destroy';
  }
  return 'write';
};

const deriveTrailheadAnnotations = (
  definition: McpSurfaceTrailheadDefinition,
  members: readonly TrailheadMemberTool[]
): McpAnnotations | undefined => {
  const annotations = deriveAnnotations({
    description: definition.description,
    idempotent: false,
    intent: deriveTrailheadIntent(members),
  } as Pick<
    Trail<unknown, unknown, unknown>,
    'description' | 'idempotent' | 'intent'
  >);
  return Object.keys(annotations).length > 0 ? annotations : undefined;
};

/** Wrap a member's example value the way the trailhead tool wraps the call. */
const memberExampleValue = (
  key: 'expected' | 'expectedMatch',
  trailId: string,
  value: unknown
): Record<string, unknown> =>
  value === undefined ? {} : { [key]: { output: value, trail: trailId } };

/** Member examples in the `{ trail, input }` form that the tool accepts. */
const buildTrailheadExamples = (
  members: readonly TrailheadMemberTool[]
): readonly StructuredTrailExample[] =>
  members.flatMap(({ trail }) =>
    (deriveStructuredTrailExamples(trail.examples) ?? []).map((example) => ({
      ...example,
      ...memberExampleValue('expected', trail.id, example.expected),
      ...memberExampleValue('expectedMatch', trail.id, example.expectedMatch),
      input: { input: example.input, trail: trail.id },
    }))
  );

const buildTrailheadMeta = (
  trailheadId: string,
  definition: McpSurfaceTrailheadDefinition,
  memberTrailIds: readonly string[],
  examples: readonly StructuredTrailExample[]
): Record<string, unknown> | undefined =>
  mergeMeta(
    examples.length === 0
      ? undefined
      : { [MCP_TOOL_EXAMPLES_META_KEY]: examples },
    {
      [MCP_TOOL_TRAILHEAD_META_KEY]: {
        id: trailheadId,
        memberTrailIds,
      },
    },
    definition.mcp?.loading === 'deferred'
      ? { [MCP_TOOL_DEFERRED_META_KEY]: true }
      : undefined
  );

const buildTrailheadToolRecord = (
  graph: Topo,
  trailheadId: string,
  definition: McpSurfaceTrailheadDefinition,
  members: readonly TrailheadMemberTool[]
): McpToolRecord => {
  const memberTrailIds = members.map(({ trail }) => trail.id);
  const common = {
    _meta: buildTrailheadMeta(
      trailheadId,
      definition,
      memberTrailIds,
      buildTrailheadExamples(members)
    ),
    annotations: deriveTrailheadAnnotations(definition, members),
    description: definition.description,
    inputSchema: buildTrailheadInputSchema(members),
    memberTrailIds,
    name: deriveToolName(graph.name, trailheadId),
    trailheadId,
  };
  return {
    legacy: {
      ...common,
      handler: createTrailheadHandler(trailheadId, members, 'legacy'),
      outputSchema: buildTrailheadOutputSchema(members, 'legacy'),
    },
    modern: {
      ...common,
      handler: createTrailheadHandler(trailheadId, members, 'modern'),
      outputSchema: buildTrailheadOutputSchema(members, 'modern'),
    },
  };
};

/** Register a trail as an MCP tool, checking for name collisions. */
const registerTool = (
  graph: Topo,
  trailItem: Trail<unknown, unknown, unknown>,
  recordFor: ToolRecordFor,
  nameToSourceId: Map<string, string>,
  tools: McpToolRecord[]
): Result<void, Error> => {
  const toolName = deriveToolName(graph.name, trailItem.id);
  const existingId = nameToSourceId.get(toolName);
  if (existingId !== undefined) {
    return Result.err(
      new ValidationError(
        `MCP tool-name collision: "${existingId}" and "trail:${trailItem.id}" both derive the tool name "${toolName}"`
      )
    );
  }
  nameToSourceId.set(toolName, `trail:${trailItem.id}`);
  tools.push(recordFor(trailItem));
  return Result.ok();
};

const toolNameCollision = (
  existing: string,
  incoming: string,
  toolName: string
): Result<never, Error> =>
  Result.err(
    new ValidationError(
      `MCP tool-name collision: "${existing}" and "${incoming}" both use the tool name "${toolName}"`
    )
  );

const trailheadOverlap = (
  trailId: string,
  first: string,
  second: string
): Result<never, Error> =>
  Result.err(
    new ValidationError(
      `MCP trailhead overlap: trail "${trailId}" is selected by trailheads "${first}" and "${second}"`
    )
  );

/** Filter topo items to eligible trails. */
const eligibleTrails = (
  graph: Topo,
  options: DeriveMcpToolsOptions
): Trail<unknown, unknown, unknown>[] =>
  filterSurfaceTrails(graph.list(), {
    exclude: options.exclude,
    include: options.include,
    intent: options.intent,
    surface: 'mcp',
  });

const requiresVerifiedPermit = (
  trailItem: Trail<unknown, unknown, unknown>
): boolean => trailItem.permit !== undefined && trailItem.permit !== 'public';

/**
 * A network surface with protected trails and no verifier would fail every
 * protected call at runtime; refuse at build time so the gap teaches.
 */
const validateNetworkVerifier = (
  graph: Topo,
  options: DeriveMcpToolsOptions
): Result<void, Error> => {
  if (
    options.credentialPosture !== 'network' ||
    options.resolvePermit !== undefined
  ) {
    return Result.ok();
  }
  const protectedIds = eligibleTrails(graph, options)
    .filter((trailItem) => requiresVerifiedPermit(trailItem))
    .map((trailItem) => trailItem.id);
  if (protectedIds.length === 0) {
    return Result.ok();
  }
  return Result.err(
    new ValidationError(
      `MCP network surface exposes protected trails without a permit resolver: ${protectedIds.join(', ')}. Configure resolvePermit with a verifier, or exclude those trails from this surface. A createContext permit is not an identity source on a network surface.`,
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
 * Launch credentials belong to an in-process host; a network surface has no
 * launcher it can trust, so refuse them at build time.
 */
const validateNetworkLaunchCredentials = (
  options: DeriveMcpToolsOptions
): Result<void, Error> => {
  if (
    options.credentialPosture !== 'network' ||
    !hasLaunchCredentials(options.launchCredentials)
  ) {
    return Result.ok();
  }
  return Result.err(
    new ValidationError(
      'MCP network surface was given launch credentials (an inline permit, the development permit or a launch token). Launch credentials are accepted only by an in-process (stdio) surface; identity enters a network surface only through resolvePermit.',
      { context: { code: 'network_surface_launch_credentials' } }
    )
  );
};

const validateToolBuild = (
  graph: Topo,
  options: DeriveMcpToolsOptions
): Result<void, Error> => {
  const validated = validateSurfaceTopo(graph, options);
  if (validated.isErr()) {
    return validated;
  }
  const launch = validateNetworkLaunchCredentials(options);
  if (launch.isErr()) {
    return launch;
  }
  return validateNetworkVerifier(graph, options);
};

const collectTrailheadMembers = (
  definition: McpSurfaceTrailheadDefinition,
  availableTrails: readonly Trail<unknown, unknown, unknown>[],
  recordFor: ToolRecordFor
): readonly TrailheadMemberTool[] =>
  availableTrails
    .filter((trailItem) =>
      matchesTrailheadSelector(trailItem.id, definition.trails)
    )
    .map((trailItem) => ({
      record: recordFor(trailItem),
      trail: trailItem,
    }));

const registerTrailhead = (
  graph: Topo,
  trailheadId: string,
  definition: McpSurfaceTrailheadDefinition,
  members: readonly TrailheadMemberTool[],
  nameToSourceId: Map<string, string>,
  tools: McpToolRecord[]
): Result<void, Error> => {
  if (members.length === 0) {
    return Result.err(
      new ValidationError(
        `MCP trailhead "${trailheadId}" did not match any surface-eligible trails`
      )
    );
  }

  const toolName = deriveToolName(graph.name, trailheadId);
  const existingId = nameToSourceId.get(toolName);
  if (existingId !== undefined) {
    return Result.err(
      new ValidationError(
        `MCP tool-name collision: "${existingId}" and "trailhead:${trailheadId}" both derive the tool name "${toolName}"`
      )
    );
  }

  nameToSourceId.set(toolName, `trailhead:${trailheadId}`);
  tools.push(buildTrailheadToolRecord(graph, trailheadId, definition, members));
  return Result.ok();
};

/**
 * The trails a binding can name: everything this surface would expose with no
 * filters, plus any internal trail it includes by ID.
 *
 * Bindings are resolved here rather than against the filtered trails, so a
 * filter on one surface cannot change what an authored binding means.
 */
const bindingCatalog = (
  graph: Topo,
  availableTrails: readonly Trail<unknown, unknown, unknown>[]
): readonly Trail<unknown, unknown, unknown>[] => {
  const nameable = new Set(
    [
      ...filterSurfaceTrails(graph.list(), { surface: 'mcp' }),
      ...availableTrails,
    ].map((trailItem) => trailItem.id)
  );
  return graph.list().filter((trailItem) => nameable.has(trailItem.id));
};

/**
 * Resolve the `surfaces` overlay's `mcp` bindings against every trail they can
 * name, before this surface's filters apply.
 *
 * Framework overlay/binding validation failures are represented as
 * `Result.err` so `deriveMcpTools` keeps its no-throw contract.
 */
const resolveOverlayBindingExpansion = (
  options: DeriveMcpToolsOptions,
  catalog: readonly Trail<unknown, unknown, unknown>[]
): Result<McpSurfaceBindingExpansion | undefined, Error> => {
  try {
    const bindings = resolveSurfaceOverlayBindings(options.overlays);
    return Result.ok(
      expandMcpSurfaceBindings(
        bindings?.mcp,
        catalog.map((trailItem) => trailItem.id)
      )
    );
  } catch (error) {
    return Result.err(
      error instanceof Error
        ? error
        : new InternalError(
            `MCP surface overlay resolution failed: ${String(error)}`
          )
    );
  }
};

interface GroupClaims {
  readonly memberIds: ReadonlySet<string>;
  readonly ownerByToolName: ReadonlyMap<string, string>;
}

/**
 * Claim the names and members of authored groups.
 *
 * Refuses two groups that share a trail or a tool name, and a group that takes
 * the tool name of a trail outside every group.
 */
const claimAuthoredGroups = (
  graph: Topo,
  catalog: readonly Trail<unknown, unknown, unknown>[],
  groups: McpSurfaceBindingExpansion['groups']
): Result<GroupClaims, Error> => {
  const groupByMemberId = new Map<string, string>();
  const ownerByToolName = new Map<string, string>();
  for (const [name, memberIds] of Object.entries(groups).toSorted()) {
    for (const memberId of memberIds) {
      const previous = groupByMemberId.get(memberId);
      if (previous !== undefined) {
        return trailheadOverlap(memberId, previous, name);
      }
      groupByMemberId.set(memberId, name);
    }
    const toolName = deriveToolName(graph.name, name);
    const existing = ownerByToolName.get(toolName);
    if (existing !== undefined) {
      return toolNameCollision(existing, `trailhead:${name}`, toolName);
    }
    ownerByToolName.set(toolName, `trailhead:${name}`);
  }
  for (const trailItem of catalog) {
    const toolName = deriveToolName(graph.name, trailItem.id);
    const group = ownerByToolName.get(toolName);
    if (group !== undefined && !groupByMemberId.has(trailItem.id)) {
      return toolNameCollision(group, `trail:${trailItem.id}`, toolName);
    }
  }
  return Result.ok({
    memberIds: new Set(groupByMemberId.keys()),
    ownerByToolName,
  });
};

/**
 * Claim the names and members of a call-site map, which replaces the authored
 * groups. Registration checks the map itself.
 */
const claimCallSiteGroups = (
  graph: Topo,
  catalog: readonly Trail<unknown, unknown, unknown>[],
  trailheads: McpSurfaceTrailheadMap
): GroupClaims => {
  const definitions = Object.entries(trailheads);
  return {
    memberIds: new Set(
      catalog
        .map((trailItem) => trailItem.id)
        .filter((trailId) =>
          definitions.some(([, definition]) =>
            matchesTrailheadSelector(trailId, definition.trails)
          )
        )
    ),
    ownerByToolName: new Map(
      definitions.map(([name]) => [
        deriveToolName(graph.name, name),
        `trailhead:${name}`,
      ])
    ),
  };
};

/**
 * Check authored bindings against the whole catalog, so a filter that hides
 * one side of a collision cannot make an invalid overlay look valid.
 */
const validateAuthoredBindings = (
  graph: Topo,
  options: DeriveMcpToolsOptions,
  catalog: readonly Trail<unknown, unknown, unknown>[],
  expansion: McpSurfaceBindingExpansion
): Result<void, Error> => {
  const groups =
    options.trailheads === undefined
      ? claimAuthoredGroups(graph, catalog, expansion.groups)
      : Result.ok(claimCallSiteGroups(graph, catalog, options.trailheads));
  if (groups.isErr()) {
    return groups;
  }
  const { memberIds, ownerByToolName } = groups.value;
  const owners = new Map(ownerByToolName);
  for (const trailItem of catalog) {
    if (!memberIds.has(trailItem.id)) {
      owners.set(
        deriveToolName(graph.name, trailItem.id),
        `trail:${trailItem.id}`
      );
    }
  }
  for (const name of Object.keys(expansion.synonyms)) {
    const existing = owners.get(name);
    if (existing !== undefined) {
      return toolNameCollision(existing, `binding:${name}`, name);
    }
  }
  return Result.ok();
};

/** Drop what this surface filtered out, along with any group left empty. */
const narrowExpansion = (
  expansion: McpSurfaceBindingExpansion,
  availableTrails: readonly Trail<unknown, unknown, unknown>[]
): McpSurfaceBindingExpansion => {
  const available = new Set(availableTrails.map((trailItem) => trailItem.id));
  return {
    groups: Object.fromEntries(
      Object.entries(expansion.groups).flatMap(([name, memberIds]) => {
        const kept = memberIds.filter((memberId) => available.has(memberId));
        return kept.length === 0 ? [] : [[name, kept] as const];
      })
    ),
    synonyms: Object.fromEntries(
      Object.entries(expansion.synonyms).filter(([, trailId]) =>
        available.has(trailId)
      )
    ),
  };
};

/** Resolve, check and then narrow the overlay's bindings for this surface. */
const resolveSurfaceBindings = (
  graph: Topo,
  options: DeriveMcpToolsOptions,
  availableTrails: readonly Trail<unknown, unknown, unknown>[]
): Result<McpSurfaceBindingExpansion | undefined, Error> => {
  const catalog = bindingCatalog(graph, availableTrails);
  const expansion = resolveOverlayBindingExpansion(options, catalog);
  if (expansion.isErr() || expansion.value === undefined) {
    return expansion;
  }
  const valid = validateAuthoredBindings(
    graph,
    options,
    catalog,
    expansion.value
  );
  return valid.isErr()
    ? valid
    : Result.ok(narrowExpansion(expansion.value, availableTrails));
};

/**
 * Construct call-site-equivalent trailhead definitions from the overlay's
 * `mcp` list bindings.
 *
 * Each grouped binding becomes one definition with the expanded member trail
 * ids as exact selectors and the shared derived default description, so the
 * existing trailhead machinery builds the tool exactly as a call-site map
 * would.
 */
const trailheadDefinitionsFromOverlay = (
  expansion: McpSurfaceBindingExpansion | undefined
): McpSurfaceTrailheadMap | undefined => {
  if (expansion === undefined) {
    return undefined;
  }
  const groups = Object.entries(expansion.groups);
  if (groups.length === 0) {
    return undefined;
  }
  return Object.fromEntries(
    groups.map(([name, memberIds]) => [
      name,
      {
        description: deriveMcpTrailheadDescription(memberIds),
        trails: memberIds,
      },
    ])
  );
};

const registerTrailheads = (
  graph: Topo,
  trailheads: McpSurfaceTrailheadMap | undefined,
  recordFor: ToolRecordFor,
  availableTrails: readonly Trail<unknown, unknown, unknown>[],
  nameToSourceId: Map<string, string>,
  tools: McpToolRecord[]
): Result<ReadonlySet<string>, Error> => {
  const consumedTrailIds = new Set<string>();
  const ownerByTrailId = new Map<string, string>();

  if (trailheads === undefined || Object.keys(trailheads).length === 0) {
    return Result.ok(consumedTrailIds);
  }

  for (const [trailheadId, definition] of Object.entries(
    trailheads
  ).toSorted()) {
    const members = collectTrailheadMembers(
      definition,
      availableTrails,
      recordFor
    );
    for (const { trail: memberTrail } of members) {
      const previous = ownerByTrailId.get(memberTrail.id);
      if (previous !== undefined) {
        return trailheadOverlap(memberTrail.id, previous, trailheadId);
      }
      ownerByTrailId.set(memberTrail.id, trailheadId);
      consumedTrailIds.add(memberTrail.id);
    }

    const registered = registerTrailhead(
      graph,
      trailheadId,
      definition,
      members,
      nameToSourceId,
      tools
    );
    if (registered.isErr()) {
      return registered;
    }
  }

  return Result.ok(consumedTrailIds);
};

/**
 * Register overlay tool synonyms: additional MCP tools whose names are the
 * scalar binding names, with independently customizable schemas.
 */
const registerSynonymTools = (
  buildRecord: ToolRecordFor,
  availableTrails: readonly Trail<unknown, unknown, unknown>[],
  synonyms: Readonly<Record<string, string>>,
  nameToSourceId: Map<string, string>,
  tools: McpToolRecord[]
): Result<void, Error> => {
  const trailById = new Map(
    availableTrails.map((trailItem) => [trailItem.id, trailItem])
  );
  for (const [name, trailId] of Object.entries(synonyms)) {
    const trailItem = trailById.get(trailId);
    if (trailItem === undefined) {
      return Result.err(
        new ValidationError(
          `MCP overlay binding "${name}" targets trail "${trailId}", which is not surface-eligible`
        )
      );
    }
    const existingId = nameToSourceId.get(name);
    if (existingId !== undefined) {
      return toolNameCollision(existingId, `binding:${name}`, name);
    }
    nameToSourceId.set(name, `binding:${name}`);
    const record = buildRecord(trailItem);
    tools.push({
      legacy: { ...record.legacy, name },
      modern: { ...record.modern, name },
    });
  }
  return Result.ok();
};

const registerTools = (
  graph: Topo,
  options: DeriveMcpToolsOptions,
  layers: readonly Layer[]
): Result<McpToolRecord[], Error> => {
  const tools: McpToolRecord[] = [];
  const nameToSourceId = new Map<string, string>();
  const buildRecord: ToolRecordFor = (trail) =>
    buildToolRecord(graph, trail, layers, options);
  const recordsByTrail = new Map<string, McpToolRecord>();
  const recordFor: ToolRecordFor = (trail) => {
    const existing = recordsByTrail.get(trail.id);
    if (existing !== undefined) {
      return existing;
    }
    const record = buildRecord(trail);
    recordsByTrail.set(trail.id, record);
    return record;
  };
  const availableTrails = eligibleTrails(graph, options);
  const expansion = resolveSurfaceBindings(graph, options, availableTrails);
  if (expansion.isErr()) {
    return expansion;
  }
  // Override-in-context: the call-site trailhead map wins over the authored
  // overlay default whenever the caller supplies one.
  const trailheads =
    options.trailheads ?? trailheadDefinitionsFromOverlay(expansion.value);
  const registeredTrailheads = registerTrailheads(
    graph,
    trailheads,
    recordFor,
    availableTrails,
    nameToSourceId,
    tools
  );
  if (registeredTrailheads.isErr()) {
    return registeredTrailheads;
  }
  const consumedTrailIds = registeredTrailheads.value;

  for (const trailItem of availableTrails) {
    if (consumedTrailIds.has(trailItem.id)) {
      continue;
    }
    const registered = registerTool(
      graph,
      trailItem,
      recordFor,
      nameToSourceId,
      tools
    );
    if (registered.isErr()) {
      return registered;
    }
  }

  const registeredSynonyms = registerSynonymTools(
    buildRecord,
    availableTrails,
    expansion.value?.synonyms ?? {},
    nameToSourceId,
    tools
  );
  if (registeredSynonyms.isErr()) {
    return registeredSynonyms;
  }

  return Result.ok(tools);
};

/** Derive package-private protocol views from one canonical tool build. @internal */
export const deriveMcpToolRecords = (
  graph: Topo,
  options: DeriveMcpToolsOptions = {}
): Result<McpToolRecord[], Error> => {
  const validation = validateToolBuild(graph, options);
  if (validation.isErr()) {
    return validation;
  }
  return registerTools(graph, options, options.layers ?? []);
};

/**
 * Build MCP tool definitions from a topo without opening a transport.
 *
 * @example
 * ```ts
 * import { deriveMcpTools } from '@ontrails/mcp';
 *
 * const tools = deriveMcpTools(graph, { include: ['entity.**'] });
 * if (tools.isErr()) throw tools.error;
 *
 * for (const tool of tools.value) {
 *   console.log(tool.name);
 * }
 * ```
 */
export const deriveMcpTools = (
  graph: Topo,
  options: DeriveMcpToolsOptions = {}
): Result<McpToolDefinition[], Error> => {
  const records = deriveMcpToolRecords(graph, options);
  return records.isErr()
    ? records
    : Result.ok(records.value.map((record) => record.legacy));
};
