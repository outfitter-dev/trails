import {
  Result,
  trailDeclaresInputField,
  ValidationError,
} from '@ontrails/core';

import { readHttpQueryVersion } from './build.js';
import type { HttpHeaderSource, HttpRouteDefinition } from './build.js';
import { HTTP_DRY_RUN_PARAM } from './protocol.js';

const DRY_RUN_VALUES: ReadonlyMap<string, boolean> = new Map([
  ['true', true],
  ['false', false],
]);

/**
 * Whether the input of the selected trail version, or a layer's, claims the
 * parameter. Only trails that read their input from the query can.
 */
const ownsDryRunParam = (
  route: HttpRouteDefinition,
  url: URL,
  headers: HttpHeaderSource
): boolean =>
  route.inputSource === 'query' &&
  (trailDeclaresInputField(
    route.trail,
    HTTP_DRY_RUN_PARAM,
    readHttpQueryVersion(route, url, headers)
  ) ||
    (route.layerInputRenderings ?? []).some(({ properties }) =>
      Object.hasOwn(properties, HTTP_DRY_RUN_PARAM)
    ));

/**
 * Take the dry-run parameter off a request URL. It is read on every trail
 * route, offered or not, so that the executor refuses it instead of it being
 * ignored. Webhook routes keep it: the sender owns their query.
 *
 * For hosts that call `route.execute` themselves. `createFetchHandler` and
 * `createRouteHandler` already do this.
 *
 * @example
 * ```ts
 * import { readHttpDryRun } from '@ontrails/http';
 *
 * const url = new URL(request.url);
 * const dryRun = readHttpDryRun(route, url, request.headers);
 * // `?dryRun=true` gives Ok(true), and `url` no longer carries the parameter
 * ```
 */
export const readHttpDryRun = (
  route: HttpRouteDefinition,
  url: URL,
  headers: HttpHeaderSource
): Result<boolean | undefined, Error> => {
  if (route.inputSource === 'webhook' || ownsDryRunParam(route, url, headers)) {
    return Result.ok();
  }
  const [value, ...rest] = url.searchParams.getAll(HTTP_DRY_RUN_PARAM);
  if (value === undefined) {
    return Result.ok();
  }
  const dryRun = DRY_RUN_VALUES.get(value);
  if (dryRun === undefined || rest.length > 0) {
    return Result.err(
      new ValidationError(
        `The "${HTTP_DRY_RUN_PARAM}" query parameter must be given once, as true or false`
      )
    );
  }
  url.searchParams.delete(HTTP_DRY_RUN_PARAM);
  return Result.ok(dryRun);
};
