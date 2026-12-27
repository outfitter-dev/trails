/**
 * Field names that `trails run` shares with the trail it runs.
 */

import { Result, ValidationError } from '@ontrails/core';
import type { AdaptCliStructuredInput } from '@ontrails/cli';

/** Input fields `trails run` reads itself instead of passing to the target. */
export const RUN_TRAIL_CONTROL_KEYS: ReadonlySet<string> = new Set([
  'app',
  'id',
  'input',
  'module',
  'rootDir',
]);

/** Join field names for a message: `"id"`, `"id" and "module"`. */
export const quotedNames = (names: readonly string[]): string => {
  const quoted = names.map((name) => `"${name}"`);
  const last = quoted.pop() ?? '';
  return quoted.length === 0 ? last : `${quoted.join(', ')} and ${last}`;
};

/** Say which target fields `trails run` keeps, and how to pass them. */
export const reservedFieldsMessage = (
  trailId: string,
  names: readonly string[]
): string =>
  `trails run reads ${quotedNames(names)} itself, so "${trailId}" did not receive ${names.length === 1 ? 'that field' : 'those fields'}. Wrap the trail's whole input: {"input":{${names.map((name) => `"${name}": …`).join(', ')}}}.`;

/**
 * Keep an inline payload for the trail named on the command line.
 *
 * `trails run peak.show '{"id":"rainier"}'` already names the trail, so the
 * payload's `id` belongs to `peak.show`. The default merge would replace it
 * with the positional ID. `app`, `module` and `rootDir` could mean either
 * side, so the command stops instead of guessing.
 */
export const adaptRunPayload: AdaptCliStructuredInput = ({
  payload,
  positional,
  trail,
}) => {
  const trailId = positional['id'];
  if (trail.id !== 'run' || typeof trailId !== 'string') {
    return Result.ok(payload);
  }
  if (Object.hasOwn(payload, 'input')) {
    const other = payload['id'];
    return other === undefined || other === trailId
      ? Result.ok(payload)
      : Result.err(
          new ValidationError(
            `trails run received two trail IDs: "${trailId}" as the argument and ${JSON.stringify(other)} in the JSON. Remove one. To pass a field named "id" to "${trailId}", put it in the wrapper: {"input":{"id": …}}.`
          )
        );
  }
  const ambiguous = ['app', 'module', 'rootDir'].filter((name) =>
    Object.hasOwn(payload, name)
  );
  if (ambiguous.length > 0) {
    return Result.err(
      new ValidationError(
        `${reservedFieldsMessage(trailId, ambiguous)} To choose the app instead, use --app, --module or --root-dir.`
      )
    );
  }
  return Result.ok(
    Object.hasOwn(payload, 'id') ? { input: { ...payload } } : payload
  );
};
