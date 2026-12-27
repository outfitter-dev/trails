/**
 * Names shared by the HTTP surface and its callers. This entrypoint has no
 * imports, so a browser client can use it without pulling in the server.
 */

/**
 * Query parameter that asks for a run that makes no change, on any method.
 *
 * @example
 * ```ts
 * import { HTTP_DRY_RUN_PARAM } from '@ontrails/http';
 *
 * const url = new URL('https://example.test/api/gist/create');
 * url.searchParams.set(HTTP_DRY_RUN_PARAM, 'true');
 * ```
 */
export const HTTP_DRY_RUN_PARAM = 'dryRun';

/**
 * Response header set to `true` when the caller asked for a dry run.
 *
 * A server that predates dry run ignores the parameter and changes things for
 * real, so a response without this header is not proof of a dry run.
 *
 * @example
 * ```ts
 * import { HTTP_DRY_RUN_HEADER } from '@ontrails/http';
 *
 * const wasDryRun = response.headers.get(HTTP_DRY_RUN_HEADER) === 'true';
 * ```
 */
export const HTTP_DRY_RUN_HEADER = 'x-trails-dry-run';

/**
 * Response header set when the request selected a deprecated trail version.
 * Names that version and, when the trail records one, the version to use
 * instead. Written as a structured field dictionary (RFC 9651).
 *
 * @example
 * ```ts
 * import { HTTP_DEPRECATED_HEADER } from '@ontrails/http';
 *
 * const deprecated = response.headers.get(HTTP_DEPRECATED_HEADER);
 * // 'version=1, successor=3'
 * ```
 */
export const HTTP_DEPRECATED_HEADER = 'x-trails-deprecated';
