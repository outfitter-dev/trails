import { Result, ValidationError } from '@ontrails/core';

/**
 * Refuse to change local state unless the caller confirmed it. A dry run needs
 * no confirmation.
 */
export const requireConfirmation = (
  action: string,
  confirmed: boolean,
  dryRun: boolean | undefined
): Result<void, Error> =>
  confirmed || dryRun === true
    ? Result.ok()
    : Result.err(
        new ValidationError(
          `Refusing to ${action} without \`--yes\` or \`--dry-run\`.`
        )
      );
