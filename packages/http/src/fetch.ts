import {
  CancelledError,
  isBlobRef,
  isTrailsError,
  matchWebhookPath,
  NotFoundError,
  parseWebhookPathParams,
  renderErrorDiagnostics,
  renderPublicSurfaceError,
  ValidationError,
} from '@ontrails/core';
import type { BlobRef, ResourceOverrideMap, Topo } from '@ontrails/core';
import { renderAuthCacheHeaders } from '@ontrails/permits';

import { isBlobOutputSchema } from './blob-output.js';
import { readHttpDryRun } from './dry-run.js';
import { HTTP_DEPRECATED_HEADER, HTTP_DRY_RUN_HEADER } from './protocol.js';
import {
  deriveHttpRoutes,
  readHttpQueryVersion,
  readHttpVersionDeprecation,
  resolveHttpQueryInput,
} from './build.js';
import { REQUEST_ID_HEADER, echoRequestId } from './request-id.js';
import type {
  DeriveHttpRoutesOptions,
  HttpExecutionContext,
  HttpRouteDefinition,
} from './build.js';
import { createHttpOAuth } from './oauth.js';
import type { HttpOAuthOptions, HttpOAuthRuntime } from './oauth.js';

/** Options for the handler of a single HTTP route. */
export interface CreateRouteHandlerOptions {
  /** Maximum JSON request body size in bytes. Defaults to 1 MiB. */
  readonly maxJsonBodyBytes?: number | undefined;
  readonly oauth?: HttpOAuthRuntime | undefined;
}

/**
 * Options for the Web Fetch kernel. It always builds on the `network`
 * credential posture (see `DeriveHttpRoutesOptions.credentialPosture`); the
 * posture is not configurable here.
 */
export interface CreateFetchHandlerOptions
  extends
    Omit<DeriveHttpRoutesOptions, 'credentialPosture' | 'resources'>,
    Omit<CreateRouteHandlerOptions, 'oauth'> {
  /** Enable OAuth protected-resource discovery and Bearer challenges. */
  readonly oauth?: HttpOAuthOptions | undefined;
  /** Called only when no HTTP method/path route matches, including webhooks. */
  readonly onUnmatched?:
    | ((request: Request) => Response | Promise<Response>)
    | undefined;
  /** A factory is called for route execution, not dispatch misses. */
  readonly resources?:
    | ResourceOverrideMap
    | (() => ResourceOverrideMap)
    | undefined;
}

interface RuntimeOptions {
  readonly maxJsonBodyBytes: number;
  readonly oauth?: HttpOAuthRuntime | undefined;
}

interface JsonObject {
  readonly [key: string]: JsonValue;
}

type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | JsonObject;
type JsonBodyReadResult =
  | JsonValue
  | typeof JSON_BODY_INVALID_CONTENT_LENGTH
  | typeof JSON_BODY_TOO_LARGE
  | typeof JSON_PARSE_ERROR;
type JsonBodyTextReadResult = string | typeof JSON_BODY_TOO_LARGE;
type InputReadResult =
  | Record<string, unknown>
  | JsonBodyReadResult
  | typeof JSON_BODY_UNSUPPORTED_MEDIA_TYPE;
type ParsedContentLength =
  | number
  | typeof JSON_BODY_INVALID_CONTENT_LENGTH
  | undefined;

const DEFAULT_MAX_JSON_BODY_BYTES = 1024 * 1024;
const CONTENT_LENGTH_DECIMAL_PATTERN = /^\d+$/;
const JSON_NUMBER_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

const JSON_PARSE_ERROR = Symbol('JSON_PARSE_ERROR');
const JSON_BODY_UNSUPPORTED_MEDIA_TYPE = Symbol(
  'JSON_BODY_UNSUPPORTED_MEDIA_TYPE'
);
const JSON_BODY_TOO_LARGE = Symbol('JSON_BODY_TOO_LARGE');
const JSON_BODY_INVALID_CONTENT_LENGTH = Symbol(
  'JSON_BODY_INVALID_CONTENT_LENGTH'
);

const LOG_UNSAFE_LABEL_CHARACTERS = /[^\w:.-]/g;
const MAX_DIAGNOSTIC_LABEL_VALUE_LENGTH = 128;

const routeKey = (method: string, path: string): `${string} ${string}` =>
  `${method.toUpperCase()} ${path}`;

const isJsonSchemaObject = (
  value: unknown
): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseQueryNumber = (value: string): number | string => {
  if (!JSON_NUMBER_PATTERN.test(value)) {
    return value;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : value;
};

type QueryScalarKind = 'boolean' | 'null' | 'number' | 'string';

interface QueryTextValues {
  /** Declared strings that would otherwise convert, such as `'2'`. */
  readonly textValues: readonly string[];
}

type QueryValueConversion = QueryTextValues &
  (
    | { readonly kind: 'array'; readonly itemKind: QueryScalarKind }
    | { readonly kind: 'scalar'; readonly scalarKind: QueryScalarKind }
  );

const queryScalarKindFromConst = (
  value: unknown
): QueryScalarKind | undefined => {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? 'number' : undefined;
  }
  if (typeof value === 'boolean') {
    return 'boolean';
  }
  return typeof value === 'string' ? 'string' : undefined;
};

const convertQueryScalar = (
  value: string,
  kind: QueryScalarKind,
  textValues: readonly string[]
): boolean | number | string => {
  if (textValues.includes(value)) {
    return value;
  }
  if (kind === 'number') {
    return parseQueryNumber(value);
  }
  if (kind === 'boolean') {
    if (value === 'true') {
      return true;
    }
    if (value === 'false') {
      return false;
    }
  }
  return value;
};

/**
 * Find the conversion for a closed set. A set that mixes strings with one other
 * kind reads as that kind, which leaves other text alone. When no conversion
 * reads every value, the first value decides.
 */
const queryScalarKindFromEnum = (
  values: readonly unknown[]
): QueryScalarKind | undefined => {
  const kinds = new Set(values.map(queryScalarKindFromConst));
  kinds.delete('null');
  const converted = [...kinds].filter((kind) => kind !== 'string');
  if (converted.length === 0) {
    return kinds.has('string') ? 'string' : undefined;
  }
  const [kind] = converted;
  return converted.length === 1 && kind !== undefined
    ? kind
    : queryScalarKindFromConst(values[0]);
};

/**
 * Strings of a closed set, or of an array's items, unless an earlier value is
 * written the same way.
 */
const queryTextValues = (schema: unknown): readonly string[] => {
  if (!isJsonSchemaObject(schema)) {
    return [];
  }
  const { anyOf, enum: values, items } = schema;
  if (Array.isArray(anyOf)) {
    return anyOf.flatMap(queryTextValues);
  }
  if (items !== undefined) {
    return queryTextValues(items);
  }
  return Array.isArray(values)
    ? values.filter(
        (value, index): value is string =>
          typeof value === 'string' &&
          values.findIndex((other) => String(other) === value) === index
      )
    : [];
};

const enumRoundTrips = (values: readonly unknown[]): boolean => {
  const kind = queryScalarKindFromEnum(values);
  const textValues = queryTextValues({ enum: values });
  return (
    kind !== undefined &&
    values.every(
      (value) =>
        value !== null &&
        convertQueryScalar(String(value), kind, textValues) === value
    )
  );
};

const queryScalarKind = (
  schema: Readonly<Record<string, unknown>>
): QueryScalarKind | undefined => {
  const { anyOf, type } = schema;
  if (type === 'number' || type === 'integer') {
    return 'number';
  }
  if (type === 'boolean' || type === 'string' || type === 'null') {
    return type;
  }
  if (Object.hasOwn(schema, 'const')) {
    return queryScalarKindFromConst(schema['const']);
  }
  if (Array.isArray(schema['enum'])) {
    return queryScalarKindFromEnum(schema['enum']);
  }

  if (!Array.isArray(anyOf) || anyOf.length === 0) {
    return undefined;
  }
  const kinds = anyOf.map((branch) =>
    isJsonSchemaObject(branch) ? queryScalarKind(branch) : undefined
  );
  if (kinds.some((kind) => kind === undefined)) {
    return undefined;
  }
  const nonNullKinds = kinds.filter((kind) => kind !== 'null');
  const [first] = nonNullKinds;
  return first !== undefined && nonNullKinds.every((kind) => kind === first)
    ? first
    : undefined;
};

const queryArrayItemKind = (
  schema: Readonly<Record<string, unknown>>
): QueryScalarKind | undefined => {
  const { anyOf, items, type } = schema;
  if (type === 'array') {
    return isJsonSchemaObject(items) ? queryScalarKind(items) : undefined;
  }
  if (!Array.isArray(anyOf) || anyOf.length === 0) {
    return undefined;
  }
  const kinds: (QueryScalarKind | undefined)[] = [];
  for (const branch of anyOf) {
    if (!isJsonSchemaObject(branch)) {
      return undefined;
    }
    kinds.push(
      queryScalarKind(branch) === 'null' ? 'null' : queryArrayItemKind(branch)
    );
  }
  if (kinds.some((kind) => kind === undefined)) {
    return undefined;
  }
  const nonNullKinds = kinds.filter((kind) => kind !== 'null');
  const [first] = nonNullKinds;
  return first !== undefined && nonNullKinds.every((kind) => kind === first)
    ? first
    : undefined;
};

const queryValueConversion = (
  schema: unknown
): QueryValueConversion | undefined => {
  if (!isJsonSchemaObject(schema)) {
    return undefined;
  }
  // Strings never convert, so their choices must not tell two fields apart.
  const textValuesFor = (kind: QueryScalarKind): readonly string[] =>
    kind === 'string' ? [] : queryTextValues(schema);
  const scalarKind = queryScalarKind(schema);
  if (scalarKind !== undefined) {
    return {
      kind: 'scalar',
      scalarKind,
      textValues: textValuesFor(scalarKind),
    };
  }
  const itemKind = queryArrayItemKind(schema);
  return itemKind === undefined
    ? undefined
    : { itemKind, kind: 'array', textValues: textValuesFor(itemKind) };
};

/**
 * Whether every allowed field value can round-trip through the query reader.
 * Null and empty arrays have no distinct URL representation.
 *
 * @example
 * ```ts
 * import { supportsHttpQueryField } from '@ontrails/http';
 * supportsHttpQueryField({ type: 'number' }); // true
 * ```
 */
export const supportsHttpQueryField = (schema: unknown): boolean => {
  if (
    !isJsonSchemaObject(schema) ||
    schema['type'] === 'null' ||
    schema['const'] === null ||
    (Array.isArray(schema['enum']) && !enumRoundTrips(schema['enum']))
  ) {
    return false;
  }
  if (
    Array.isArray(schema['anyOf']) &&
    !schema['anyOf'].every(supportsHttpQueryField)
  ) {
    return false;
  }
  return queryValueConversion(schema)?.kind === 'scalar';
};

const queryValueConversionsAgree = (
  left: QueryValueConversion | undefined,
  right: QueryValueConversion | undefined
): left is QueryValueConversion => {
  if (
    left === undefined ||
    right === undefined ||
    left.kind !== right.kind ||
    left.textValues.join('\0') !== right.textValues.join('\0')
  ) {
    return false;
  }
  if (left.kind === 'array') {
    return right.kind === 'array' && left.itemKind === right.itemKind;
  }
  return right.kind === 'scalar' && left.scalarKind === right.scalarKind;
};

const convertQueryValue = (
  value: string | string[],
  conversion: QueryValueConversion | undefined
): unknown => {
  if (conversion === undefined) {
    return value;
  }
  if (conversion.kind === 'array') {
    const items = Array.isArray(value) ? value : [value];
    return items.map((item) =>
      convertQueryScalar(item, conversion.itemKind, conversion.textValues)
    );
  }
  return Array.isArray(value)
    ? value
    : convertQueryScalar(value, conversion.scalarKind, conversion.textValues);
};

const queryRequiredFields = (
  schema: Readonly<Record<string, unknown>>
): readonly string[] | undefined => {
  const { required } = schema;
  if (required === undefined) {
    return [];
  }
  return Array.isArray(required) &&
    required.every((key) => typeof key === 'string')
    ? required
    : undefined;
};

const queryObjectBranches = (
  schema: Readonly<Record<string, unknown>>
): readonly Readonly<Record<string, unknown>>[] | undefined => {
  const { anyOf, properties, type } = schema;
  if (!Array.isArray(anyOf) || anyOf.length === 0) {
    if (type !== 'object') {
      return undefined;
    }
    return isJsonSchemaObject(properties) ? [schema] : undefined;
  }

  let sharedProperties: Readonly<Record<string, unknown>> = {};
  if (properties !== undefined) {
    if (!isJsonSchemaObject(properties)) {
      return undefined;
    }
    sharedProperties = properties;
  }
  const sharedRequired = queryRequiredFields(schema);
  if (sharedRequired === undefined) {
    return undefined;
  }

  const branches: Readonly<Record<string, unknown>>[] = [];
  for (const branch of anyOf) {
    if (!isJsonSchemaObject(branch)) {
      return undefined;
    }
    if (queryScalarKind(branch) === 'null') {
      continue;
    }
    const nested = queryObjectBranches(branch);
    if (nested === undefined) {
      return undefined;
    }
    for (const nestedBranch of nested) {
      const nestedProperties = nestedBranch['properties'];
      const nestedRequired = queryRequiredFields(nestedBranch);
      if (!isJsonSchemaObject(nestedProperties) || !nestedRequired) {
        return undefined;
      }
      const required = [...new Set([...nestedRequired, ...sharedRequired])];
      const mergedProperties = { ...nestedProperties };
      for (const [key, sharedProperty] of Object.entries(sharedProperties)) {
        if (!Object.hasOwn(nestedProperties, key)) {
          mergedProperties[key] = sharedProperty;
          continue;
        }
        const nestedProperty = nestedProperties[key];
        mergedProperties[key] = queryValueConversionsAgree(
          queryValueConversion(nestedProperty),
          queryValueConversion(sharedProperty)
        )
          ? nestedProperty
          : {};
      }
      branches.push({
        ...nestedBranch,
        properties: mergedProperties,
        ...(required.length > 0 ? { required } : {}),
        type: 'object',
      });
    }
  }
  return branches.length > 0 ? branches : undefined;
};

const branchCanAcceptPresentKeys = (
  branch: Readonly<Record<string, unknown>>,
  presentKeys: ReadonlySet<string>
): boolean => {
  const { required } = branch;
  return (
    required === undefined ||
    (Array.isArray(required) &&
      required.every((key) => typeof key === 'string' && presentKeys.has(key)))
  );
};

const queryFieldConversion = (
  inputSchema: Readonly<Record<string, unknown>> | undefined,
  key: string,
  presentKeys: ReadonlySet<string>
): QueryValueConversion | undefined => {
  if (inputSchema === undefined) {
    return undefined;
  }
  const branches = queryObjectBranches(inputSchema)?.filter((branch) =>
    branchCanAcceptPresentKeys(branch, presentKeys)
  );
  if (branches === undefined || branches.length === 0) {
    return undefined;
  }

  const conversions = branches.map((branch) => {
    const { properties } = branch;
    return isJsonSchemaObject(properties)
      ? queryValueConversion(properties[key])
      : undefined;
  });
  const [first] = conversions;
  return conversions.every((conversion) =>
    queryValueConversionsAgree(first, conversion)
  )
    ? first
    : undefined;
};

const convertQueryParams = (
  input: Readonly<Record<string, string | string[]>>,
  inputSchema: Readonly<Record<string, unknown>> | undefined,
  preserveRawFields: ReadonlySet<string>
): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  const presentKeys = new Set(Object.keys(input));

  for (const [key, value] of Object.entries(input)) {
    result[key] = preserveRawFields.has(key)
      ? value
      : convertQueryValue(
          value,
          queryFieldConversion(inputSchema, key, presentKeys)
        );
  }

  return result;
};

const parseQueryParams = (url: URL): Record<string, string | string[]> => {
  const result: Record<string, string | string[]> = {};
  const seenKeys = new Set<string>();

  for (const key of url.searchParams.keys()) {
    if (seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);
    const all = url.searchParams.getAll(key);
    const value = all.length > 1 ? all : all[0];
    if (value !== undefined) {
      result[key] = value;
    }
  }

  return result;
};

const parseContentLength = (
  contentLength: string | null | undefined
): ParsedContentLength => {
  if (contentLength === null || contentLength === undefined) {
    return undefined;
  }
  if (!CONTENT_LENGTH_DECIMAL_PATTERN.test(contentLength)) {
    return JSON_BODY_INVALID_CONTENT_LENGTH;
  }
  const size = Number(contentLength);
  return Number.isSafeInteger(size) ? size : Number.MAX_SAFE_INTEGER;
};

const isEmptyBody = (request: Request): boolean => {
  const contentLength = parseContentLength(
    request.headers.get('Content-Length')
  );
  if (contentLength === JSON_BODY_INVALID_CONTENT_LENGTH) {
    return false;
  }
  if (contentLength !== undefined) {
    return contentLength === 0;
  }
  return request.headers.get('Content-Type') === null;
};

/**
 * Media types an HTML form can submit. A JSON body route refuses them rather
 * than reading the body as JSON; every other declared type is read as JSON.
 */
const FORM_MEDIA_TYPES: ReadonlySet<string> = new Set([
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
]);

const isFormMediaType = (contentType: string): boolean => {
  const [mediaType = ''] = contentType.split(';');
  return FORM_MEDIA_TYPES.has(mediaType.trim().toLowerCase());
};

const resolveMaxJsonBodyBytes = (value: number | undefined): number => {
  const maxJsonBodyBytes = value ?? DEFAULT_MAX_JSON_BODY_BYTES;

  if (!Number.isFinite(maxJsonBodyBytes) || maxJsonBodyBytes < 1) {
    throw new ValidationError(
      'maxJsonBodyBytes must be a positive finite number'
    );
  }

  return maxJsonBodyBytes;
};

const hasOversizedContentLength = (
  request: Request,
  maxJsonBodyBytes: number
): boolean => {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength === null) {
    return false;
  }
  const size = parseContentLength(contentLength);
  if (size === JSON_BODY_INVALID_CONTENT_LENGTH) {
    return false;
  }
  return size !== undefined && size > maxJsonBodyBytes;
};

const measureBodyTextBytes = (text: string): number => new Blob([text]).size;

const validateBodyText = (
  text: string,
  maxJsonBodyBytes: number
): JsonBodyTextReadResult =>
  measureBodyTextBytes(text) > maxJsonBodyBytes ? JSON_BODY_TOO_LARGE : text;

const cancelBodyReader = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  reason?: unknown
): Promise<void> => {
  try {
    await reader.cancel(reason);
  } catch {
    // The request is already being cancelled; preserve the surface-level
    // cancelled response instead of replacing it with a reader cleanup error.
  }
};

const assertRequestNotAborted = async (
  request: Request,
  reader: ReadableStreamDefaultReader<Uint8Array>
): Promise<void> => {
  if (!request.signal.aborted) {
    return;
  }
  await cancelBodyReader(reader, request.signal.reason);
  throw new CancelledError('Request aborted');
};

const readBodyText = async (
  request: Request,
  maxJsonBodyBytes: number
): Promise<JsonBodyTextReadResult> => {
  const { body } = request;
  if (body === null) {
    return '';
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      await assertRequestNotAborted(request, reader);
      let read: Awaited<ReturnType<typeof reader.read>>;
      try {
        read = await reader.read();
      } catch (error) {
        await assertRequestNotAborted(request, reader);
        throw error;
      }
      await assertRequestNotAborted(request, reader);
      const { done, value } = read;
      if (done) {
        break;
      }
      if (value === undefined) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxJsonBodyBytes) {
        await cancelBodyReader(reader);
        return JSON_BODY_TOO_LARGE;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(bytes);
};

/**
 * Whether the request carries at least one body byte. Reads no further than
 * the first one, so it holds for a chunked body that declares no length.
 */
const hasBodyBytes = async (request: Request): Promise<boolean> => {
  const { body } = request;
  if (body === null) {
    return false;
  }
  const reader = body.getReader();
  try {
    while (true) {
      await assertRequestNotAborted(request, reader);
      let read: Awaited<ReturnType<typeof reader.read>>;
      try {
        read = await reader.read();
      } catch (error) {
        await assertRequestNotAborted(request, reader);
        throw error;
      }
      await assertRequestNotAborted(request, reader);
      if (read.done) {
        return false;
      }
      if (read.value.byteLength > 0) {
        await cancelBodyReader(reader);
        return true;
      }
    }
  } finally {
    reader.releaseLock();
  }
};

/**
 * A body must declare its type, so a request with no `Content-Type` is either
 * truly empty or refused.
 */
const readUntypedBody = async (request: Request): Promise<InputReadResult> => {
  const contentLength = parseContentLength(
    request.headers.get('Content-Length')
  );
  if (contentLength === JSON_BODY_INVALID_CONTENT_LENGTH) {
    return JSON_BODY_INVALID_CONTENT_LENGTH;
  }
  const declaresBody = contentLength !== undefined && contentLength > 0;
  return declaresBody || (await hasBodyBytes(request))
    ? JSON_BODY_UNSUPPORTED_MEDIA_TYPE
    : {};
};

const readJsonBody = async (
  request: Request,
  maxJsonBodyBytes: number
): Promise<JsonBodyReadResult> => {
  if (
    parseContentLength(request.headers.get('Content-Length')) ===
    JSON_BODY_INVALID_CONTENT_LENGTH
  ) {
    return JSON_BODY_INVALID_CONTENT_LENGTH;
  }

  if (hasOversizedContentLength(request, maxJsonBodyBytes)) {
    return JSON_BODY_TOO_LARGE;
  }

  const text = await readBodyText(request, maxJsonBodyBytes);
  if (text === JSON_BODY_TOO_LARGE) {
    return JSON_BODY_TOO_LARGE;
  }

  const validated = validateBodyText(text, maxJsonBodyBytes);
  if (validated === JSON_BODY_TOO_LARGE) {
    return JSON_BODY_TOO_LARGE;
  }

  try {
    return JSON.parse(validated) as JsonValue;
  } catch {
    return JSON_PARSE_ERROR;
  }
};

const parseJsonBodyText = (text: string): JsonBodyReadResult => {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return JSON_PARSE_ERROR;
  }
};

const parseWebhookBodyText = (
  request: Request,
  text: string
): JsonBodyReadResult =>
  isEmptyBody(request) || text.length === 0 ? {} : parseJsonBodyText(text);

const readWebhookBodyText = async (
  request: Request,
  maxJsonBodyBytes: number
): Promise<
  string | typeof JSON_BODY_INVALID_CONTENT_LENGTH | typeof JSON_BODY_TOO_LARGE
> => {
  if (
    parseContentLength(request.headers.get('Content-Length')) ===
    JSON_BODY_INVALID_CONTENT_LENGTH
  ) {
    return JSON_BODY_INVALID_CONTENT_LENGTH;
  }
  if (hasOversizedContentLength(request, maxJsonBodyBytes)) {
    return JSON_BODY_TOO_LARGE;
  }
  return await readBodyText(request, maxJsonBodyBytes);
};

const readInput = async (
  request: Request,
  url: URL,
  route: HttpRouteDefinition,
  options: RuntimeOptions
): Promise<InputReadResult> => {
  if (route.inputSource === 'query') {
    const raw = parseQueryParams(url);
    const { inputSchema, preserveRawFields } = resolveHttpQueryInput(
      route,
      raw,
      {
        headers: request.headers,
      }
    );
    return convertQueryParams(raw, inputSchema, preserveRawFields);
  }
  const contentType = request.headers.get('Content-Type');
  if (contentType === null) {
    return await readUntypedBody(request);
  }
  if (isFormMediaType(contentType)) {
    return JSON_BODY_UNSUPPORTED_MEDIA_TYPE;
  }
  if (isEmptyBody(request)) {
    return {};
  }
  return await readJsonBody(request, options.maxJsonBodyBytes);
};

const json = (body: Record<string, unknown>, status: number): Response =>
  Response.json(body, { status });

const mapErrorResponse = (error: Error): Response => {
  const rendering = renderPublicSurfaceError('http', error);
  return json(
    {
      error: {
        category: rendering.category,
        code: rendering.name,
        message: rendering.message,
      },
    },
    rendering.code
  );
};

const sanitizeDiagnosticLabelValue = (value: string): string =>
  value
    .replaceAll(LOG_UNSAFE_LABEL_CHARACTERS, '_')
    .slice(0, MAX_DIAGNOSTIC_LABEL_VALUE_LENGTH);

const reportInternalDiagnostics = (error: Error, request: Request): void => {
  if (isTrailsError(error)) {
    return;
  }

  const requestId = request.headers.get(REQUEST_ID_HEADER) ?? undefined;
  const safeRequestId =
    requestId === undefined
      ? undefined
      : sanitizeDiagnosticLabelValue(requestId);
  const label =
    safeRequestId === undefined
      ? '[ontrails:http/fetch] Internal error'
      : `[ontrails:http/fetch] Internal error (${safeRequestId})`;
  console.error(label, renderErrorDiagnostics(error));
};

interface ResultLike {
  readonly error?: Error | undefined;
  isOk(): boolean;
  readonly value?: unknown;
}

/**
 * True when the route's trail declares a BlobRef output schema — the
 * authored fact that selects byte streaming over the JSON envelope.
 */
const rendersBlobOutput = (route: HttpRouteDefinition): boolean =>
  isBlobOutputSchema(route.trail.output);

/**
 * Narrow blob bytes for `Response`. `BlobRef.data` is typed `Uint8Array`
 * (ArrayBufferLike backing) while `BodyInit` wants a plain-ArrayBuffer
 * view; blob producers construct views over plain buffers, so narrowing
 * here avoids copying the bytes.
 */
const blobBody = (data: BlobRef['data']): BodyInit =>
  data instanceof ReadableStream ? data : (data as Uint8Array<ArrayBuffer>);

/** Stream a BlobRef's bytes with its declared content type and length. */
const blobResponse = (blob: BlobRef): Response =>
  new Response(blobBody(blob.data), {
    headers: {
      'Content-Length': String(blob.size),
      'Content-Type': blob.mimeType,
    },
    status: 200,
  });

const mapResultToResponse = (
  result: ResultLike,
  request: Request,
  options?: { readonly rendersBlob?: boolean }
): Response => {
  if (result.isOk()) {
    if (options?.rendersBlob === true && isBlobRef(result.value)) {
      return blobResponse(result.value);
    }
    return json({ data: result.value }, 200);
  }
  const error = result.error ?? new Error('Unknown error');
  reportInternalDiagnostics(error, request);
  return mapErrorResponse(error);
};

const handleCaughtError = (error: unknown, request: Request): Response => {
  const err = error instanceof Error ? error : new Error(String(error));
  reportInternalDiagnostics(err, request);
  return mapErrorResponse(err);
};

const invalidJsonResponse = (): Response =>
  json(
    {
      error: {
        category: 'validation',
        code: 'ValidationError',
        message: 'Invalid JSON in request body',
      },
    },
    400
  );

const invalidContentLengthResponse = (): Response =>
  json(
    {
      error: {
        category: 'validation',
        code: 'ValidationError',
        message: 'Invalid Content-Length header',
      },
    },
    400
  );

const oversizedJsonBodyResponse = (options: RuntimeOptions): Response =>
  json(
    {
      error: {
        category: 'validation',
        code: 'ValidationError',
        message: `JSON request body exceeds ${options.maxJsonBodyBytes} bytes`,
      },
    },
    413
  );

const unsupportedMediaTypeResponse = (): Response =>
  json(
    {
      error: {
        category: 'validation',
        code: 'ValidationError',
        message:
          'Unsupported Content-Type for a JSON request body; send application/json',
      },
    },
    415
  );

const notFoundResponse = (request: Request): Response => {
  const path = new URL(request.url).pathname;
  return mapErrorResponse(new NotFoundError(`HTTP route not found: ${path}`));
};

const collectHeaders = (request: Request): Record<string, string> => {
  const headers: Record<string, string> = {};
  for (const [key, value] of request.headers) {
    headers[key] = value;
  }
  return headers;
};

const createWebhookVerifyRequest = (
  request: Request,
  body: string
): {
  readonly body: string;
  readonly headers: Record<string, string>;
  readonly method: string;
  readonly path: string;
} => ({
  body,
  headers: collectHeaders(request),
  method: request.method,
  path: new URL(request.url).pathname,
});

const recordInvalidWebhook = async (
  route: HttpRouteDefinition,
  errorCategory = 'validation'
): Promise<void> => {
  await route.recordWebhookInvalid?.(errorCategory);
};

const errorCategoryForWebhookFailure = (error: Error | undefined): string =>
  error !== undefined && isTrailsError(error) ? error.category : 'internal';

/**
 * True when the route's webhook source opts into ingress-envelope
 * delivery: dynamic path segments, raw body, or allowlisted headers.
 */
const usesWebhookEnvelope = (route: HttpRouteDefinition): boolean => {
  const source = route.webhookSource;
  return (
    source !== undefined &&
    (source.rawBody === true ||
      source.headers !== undefined ||
      parseWebhookPathParams(source.path).length > 0)
  );
};

const pickAllowlistedHeaders = (
  headers: Headers,
  allowlist: readonly string[]
): Record<string, string> => {
  const allowed = new Set(allowlist.map((name) => name.toLowerCase()));
  const kept: Record<string, string> = {};
  for (const [name, value] of headers) {
    const normalized = name.toLowerCase();
    if (allowed.has(normalized)) {
      kept[normalized] = value;
    }
  }
  return kept;
};

/**
 * Assemble the delivered webhook value.
 *
 * Classic webhooks deliver the parsed JSON body directly. Envelope-mode
 * webhooks deliver `{ ...pathParams, body?, headers?, rawBody? }` — the
 * schema-declared boundary shape TRL-1194 lifts from the hand-mounted
 * ingress routes.
 */
const buildWebhookDeliveredValue = (
  route: HttpRouteDefinition,
  request: Request,
  rawBody: string,
  jsonBody: unknown,
  pathParams: Readonly<Record<string, string>> | undefined
): unknown => {
  const source = route.webhookSource;
  if (source === undefined || !usesWebhookEnvelope(route)) {
    return jsonBody;
  }
  return {
    ...(jsonBody === undefined ? {} : { body: jsonBody }),
    ...(source.headers === undefined
      ? {}
      : { headers: pickAllowlistedHeaders(request.headers, source.headers) }),
    ...(source.rawBody === true ? { rawBody } : {}),
    ...pathParams,
  };
};

/** Tell the caller that the version it selected is deprecated. */
const setDeprecatedHeader = (
  response: Response,
  route: HttpRouteDefinition,
  input: unknown,
  headers: Headers
): void => {
  const deprecation = readHttpVersionDeprecation(route, input, headers);
  if (deprecation === undefined) {
    return;
  }
  const { successor, version } = deprecation;
  response.headers.set(
    HTTP_DEPRECATED_HEADER,
    successor === undefined
      ? `version=${version}`
      : `version=${version}, successor=${successor}`
  );
};

/** Execute a parsed route and render only its credential-admission challenge. */
const executeRouteRequest = async (
  route: HttpRouteDefinition,
  options: Pick<CreateRouteHandlerOptions, 'oauth'>,
  request: Request,
  input: unknown,
  rendersBlob = false,
  dryRun?: boolean | undefined
): Promise<Response> => {
  const requestId = request.headers.get(REQUEST_ID_HEADER) ?? undefined;
  let challenge:
    | Parameters<NonNullable<HttpExecutionContext['oauth']>['onChallenge']>[0]
    | undefined;
  let permitFiltered = (route.webhookTrails ?? [route.trail]).some(
    (trail) => trail.permit !== undefined && trail.permit !== 'public'
  );
  const result = await route.execute(input, requestId, request.signal, {
    dryRun,
    headers: request.headers,
    oauth:
      options.oauth === undefined
        ? undefined
        : {
            metadataUrl: () => options.oauth?.metadataUrl(request),
            onChallenge: (denial) => {
              challenge = denial;
            },
            onPermit: () => {
              permitFiltered = true;
            },
          },
  });
  const response =
    route.inputSource === 'webhook' &&
    usesWebhookEnvelope(route) &&
    result.isOk()
      ? json({ data: result.value }, 202)
      : mapResultToResponse(result, request, { rendersBlob });
  const headers =
    challenge?.headers ??
    (options.oauth !== undefined && permitFiltered
      ? renderAuthCacheHeaders('permit-filtered')
      : {});
  for (const [name, value] of Object.entries(headers)) {
    response.headers.set(name, value);
  }
  setDeprecatedHeader(response, route, input, request.headers);
  return response;
};

const handleWebhookRoute = async (
  route: HttpRouteDefinition,
  options: RuntimeOptions,
  request: Request
): Promise<Response> => {
  const envelope = usesWebhookEnvelope(route);
  // Self-derive dynamic segment values from the route's own pattern so
  // every adapter (fetch dispatcher, Bun routes, Hono) gets pattern
  // support without threading params through handler signatures.
  const pathParams = envelope
    ? matchWebhookPath(route.path, new URL(request.url).pathname)
    : undefined;
  const rawBody = await readWebhookBodyText(request, options.maxJsonBodyBytes);

  if (rawBody === JSON_BODY_INVALID_CONTENT_LENGTH) {
    await recordInvalidWebhook(route);
    return invalidContentLengthResponse();
  }

  if (rawBody === JSON_BODY_TOO_LARGE) {
    await recordInvalidWebhook(route);
    return oversizedJsonBodyResponse(options);
  }

  const verified = await route.verifyWebhook?.(
    createWebhookVerifyRequest(request, rawBody)
  );
  if (verified?.isErr()) {
    await recordInvalidWebhook(
      route,
      errorCategoryForWebhookFailure(verified.error)
    );
    return mapResultToResponse(verified, request);
  }

  const jsonBody = parseWebhookBodyText(request, rawBody);
  // With rawBody delivery the trail owns payload interpretation, so a
  // non-JSON body is not a surface-level failure.
  if (jsonBody === JSON_PARSE_ERROR && route.webhookSource?.rawBody !== true) {
    await recordInvalidWebhook(route);
    return invalidJsonResponse();
  }

  const delivered = buildWebhookDeliveredValue(
    route,
    request,
    rawBody,
    jsonBody === JSON_PARSE_ERROR ? undefined : jsonBody,
    pathParams
  );

  const parsed = route.parseWebhookInput?.(delivered);
  if (parsed === undefined) {
    await recordInvalidWebhook(route, 'internal');
    return mapResultToResponse(
      {
        error: new Error('Webhook route is missing parse handler'),
        isOk: () => false,
      },
      request
    );
  }
  if (parsed.isErr()) {
    await recordInvalidWebhook(route);
    return mapResultToResponse(parsed, request);
  }

  return await executeRouteRequest(route, options, request, parsed.value);
};

/**
 * Build a Web Fetch handler for one framework-agnostic HTTP route.
 *
 * @example
 * ```ts
 * import { deriveHttpRoutes } from '@ontrails/http';
 * import { createRouteHandler } from '@ontrails/http/fetch';
 *
 * const routes = deriveHttpRoutes(graph, { basePath: '/api' });
 * if (routes.isErr()) throw routes.error;
 *
 * const route = routes.value[0];
 * if (!route) throw new Error('No routes derived');
 *
 * const handle = createRouteHandler(route);
 * const response = await handle(new Request('https://example.test/api/hello'));
 * ```
 */
export const createRouteHandler = (
  route: HttpRouteDefinition,
  options: CreateRouteHandlerOptions = {}
): ((request: Request) => Promise<Response>) => {
  const runtimeOptions = {
    maxJsonBodyBytes: resolveMaxJsonBodyBytes(options.maxJsonBodyBytes),
    oauth: options.oauth,
  };
  const rendersBlob = rendersBlobOutput(route);

  const handleTrail = async (
    request: Request,
    url: URL,
    dryRun: boolean | undefined
  ): Promise<Response> => {
    try {
      const rawInput = await readInput(request, url, route, runtimeOptions);

      if (rawInput === JSON_PARSE_ERROR) {
        return invalidJsonResponse();
      }

      if (rawInput === JSON_BODY_INVALID_CONTENT_LENGTH) {
        return invalidContentLengthResponse();
      }

      if (rawInput === JSON_BODY_TOO_LARGE) {
        return oversizedJsonBodyResponse(runtimeOptions);
      }

      if (rawInput === JSON_BODY_UNSUPPORTED_MEDIA_TYPE) {
        return unsupportedMediaTypeResponse();
      }

      return await executeRouteRequest(
        route,
        options,
        request,
        rawInput,
        rendersBlob,
        dryRun
      );
    } catch (error: unknown) {
      return handleCaughtError(error, request);
    }
  };

  // A request refused before its trail runs has no parsed input, but its
  // headers or query may still name a deprecated version.
  const withRequestedDeprecation = (
    response: Response,
    request: Request,
    url: URL
  ): Response => {
    const version =
      route.inputSource === 'query'
        ? readHttpQueryVersion(route, url, request.headers)
        : undefined;
    setDeprecatedHeader(
      response,
      route,
      { trailVersion: version },
      request.headers
    );
    return response;
  };

  const handle = async (request: Request): Promise<Response> => {
    try {
      if (route.inputSource === 'webhook') {
        return await handleWebhookRoute(route, runtimeOptions, request);
      }

      const url = new URL(request.url);
      const dryRun = readHttpDryRun(route, url, request.headers);
      if (dryRun.isErr()) {
        return withRequestedDeprecation(
          mapErrorResponse(dryRun.error),
          request,
          url
        );
      }

      const response = withRequestedDeprecation(
        await handleTrail(request, url, dryRun.value),
        request,
        url
      );
      // Failures carry the header too: nothing changed, whatever went wrong.
      if (dryRun.value === true) {
        response.headers.set(HTTP_DRY_RUN_HEADER, 'true');
      }
      return response;
    } catch (error: unknown) {
      return handleCaughtError(error, request);
    }
  };

  return async (request) => echoRequestId(request, await handle(request));
};

/**
 * Build a Web Fetch dispatcher for all HTTP routes in a topo.
 *
 * @example
 * ```ts
 * import { createFetchHandler } from '@ontrails/http/fetch';
 *
 * const fetch = createFetchHandler(graph, { basePath: '/api' });
 * const response = await fetch(
 *   new Request('https://example.test/api/hello?name=Matt')
 * );
 * ```
 */
export const createFetchHandler = (
  graph: Topo,
  options: CreateFetchHandlerOptions = {}
): ((request: Request) => Promise<Response>) => {
  const routesResult = deriveHttpRoutes(graph, {
    basePath: options.basePath,
    configValues: options.configValues,
    createContext: options.createContext,
    credentialPosture: 'network',
    exclude: options.exclude,
    include: options.include,
    intent: options.intent,
    layers: options.layers,
    resolvePermit: options.resolvePermit,
    get resources() {
      return typeof options.resources === 'function'
        ? options.resources()
        : options.resources;
    },
    validate: options.validate,
  });

  if (routesResult.isErr()) {
    throw routesResult.error;
  }

  const oauth = createHttpOAuth(options.oauth, routesResult.value);
  type BoundRouteHandler = (request: Request) => Promise<Response>;

  const routeHandlers = new Map<string, BoundRouteHandler>();
  const patternRoutes: {
    readonly handler: BoundRouteHandler;
    readonly method: string;
    readonly pattern: string;
  }[] = [];
  for (const route of routesResult.value) {
    const handler = createRouteHandler(route, {
      maxJsonBodyBytes: options.maxJsonBodyBytes,
      oauth,
    });
    if (parseWebhookPathParams(route.path).length > 0) {
      patternRoutes.push({
        handler,
        method: route.method.toUpperCase(),
        pattern: route.path,
      });
      continue;
    }
    routeHandlers.set(routeKey(route.method, route.path), handler);
  }

  return async (request) => {
    const metadata = oauth?.metadata(request);
    if (metadata !== undefined) {
      return metadata;
    }
    const path = new URL(request.url).pathname;
    const handler = routeHandlers.get(routeKey(request.method, path));
    if (handler !== undefined) {
      return handler(request);
    }
    // Exact routes win; dynamic-segment routes match in registration order.
    const method = request.method.toUpperCase();
    for (const candidate of patternRoutes) {
      if (candidate.method !== method) {
        continue;
      }
      if (matchWebhookPath(candidate.pattern, path) !== undefined) {
        return candidate.handler(request);
      }
    }
    return (
      options.onUnmatched?.(request) ??
      echoRequestId(request, notFoundResponse(request))
    );
  };
};
