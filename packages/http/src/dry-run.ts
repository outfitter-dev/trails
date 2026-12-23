import { declaresInputField, Result, ValidationError } from '@ontrails/core';

import type { HttpRouteDefinition } from './build.js';
import { HTTP_DRY_RUN_PARAM } from './protocol.js';

const DRY_RUN_VALUES: ReadonlyMap<string, boolean> = new Map([
  ['true', true],
  ['false', false],
]);

/**
 * Whether the trail's own input, or a layer's, claims the parameter. Only
 * trails that read their input from the query can.
 */
const ownsDryRunParam = (route: HttpRouteDefinition): boolean =>
  route.inputSource === 'query' &&
  (declaresInputField(route.trail.input, HTTP_DRY_RUN_PARAM) ||
    Object.hasOwn(route.inputSchema?.['properties'] ?? {}, HTTP_DRY_RUN_PARAM));

/**
 * Take the dry-run parameter off a request URL. It is read on every trail
 * route, offered or not, so that the executor refuses it instead of it being
 * ignored. Webhook routes keep it: the sender owns their query.
 */
export const readHttpDryRun = (
  route: HttpRouteDefinition,
  url: URL
): Result<boolean | undefined, Error> => {
  if (route.inputSource === 'webhook' || ownsDryRunParam(route)) {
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
