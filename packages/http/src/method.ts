import type { Intent, WebhookMethod } from '@ontrails/core';

/** HTTP methods a trail or webhook route can use. */
export type HttpMethod = 'GET' | 'POST' | 'DELETE' | WebhookMethod;

/** HTTP method in lowercase, as OpenAPI names operations. */
export type HttpOperationMethod = Lowercase<HttpMethod>;

/**
 * Where a route reads its input: query string, request body or webhook payload.
 */
export type InputSource = 'query' | 'body' | 'webhook';

/**
 * Owner table for rendering trail intent onto HTTP methods.
 *
 * @example
 * ```ts
 * import { httpMethodByIntent } from '@ontrails/http';
 *
 * const readMethod = httpMethodByIntent.read;
 * // readMethod === 'GET'
 * ```
 */
export const httpMethodByIntent = {
  destroy: 'DELETE',
  read: 'GET',
  write: 'POST',
} as const satisfies Record<Intent, HttpMethod>;

/**
 * Derive the HTTP method used for a trail intent.
 *
 * @example
 * ```ts
 * import { deriveHttpMethod } from '@ontrails/http';
 *
 * const method = deriveHttpMethod('read');
 * // method === 'GET'
 * ```
 */
export const deriveHttpMethod = (intent: Intent): HttpMethod =>
  (httpMethodByIntent as Partial<Record<string, HttpMethod>>)[intent] ?? 'POST';

/**
 * Derive the lowercase OpenAPI operation method for a trail intent.
 *
 * @example
 * ```ts
 * import { deriveHttpOperationMethod } from '@ontrails/http';
 *
 * const operationMethod = deriveHttpOperationMethod('destroy');
 * // operationMethod === 'delete'
 * ```
 */
export const deriveHttpOperationMethod = (
  intent: Intent
): HttpOperationMethod =>
  deriveHttpMethod(intent).toLowerCase() as HttpOperationMethod;

/**
 * Derive where request input should be read from for an HTTP method.
 *
 * @example
 * ```ts
 * import { deriveHttpInputSource } from '@ontrails/http';
 *
 * const source = deriveHttpInputSource('GET');
 * // source === 'query'
 * ```
 */
export const deriveHttpInputSource = (method: HttpMethod): InputSource =>
  method === 'GET' ? 'query' : 'body';

/**
 * Place a dotted trail ID under the host's base path.
 *
 * @example
 * ```ts
 * import { deriveHttpPath } from '@ontrails/http';
 * deriveHttpPath('/api', 'event.list'); // '/api/event/list'
 * ```
 */
export const deriveHttpPath = (basePath: string, trailId: string): string => {
  const segments = trailId.replaceAll('.', '/');
  const base = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
  return `${base}/${segments}`;
};
