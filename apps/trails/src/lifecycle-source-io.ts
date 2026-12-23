import { readFileSync } from 'node:fs';

import { InternalError, Result } from '@ontrails/core';

export const readLifecycleSourceFile = (
  filePath: string
): Result<string, Error> => {
  try {
    return Result.ok(readFileSync(filePath, 'utf8'));
  } catch (error: unknown) {
    return Result.err(
      error instanceof Error
        ? error
        : new InternalError(`Unable to read lifecycle source file ${filePath}`)
    );
  }
};
