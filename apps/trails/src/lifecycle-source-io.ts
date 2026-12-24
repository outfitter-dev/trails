import { readFileSync } from 'node:fs';

import { InternalError, Result, ValidationError } from '@ontrails/core';
import { decodeSourceText } from '@ontrails/source';

export const readLifecycleSourceFile = (
  filePath: string
): Result<string, Error> => {
  try {
    const source = decodeSourceText(readFileSync(filePath));
    return source === null
      ? Result.err(
          new ValidationError(
            `Cannot edit "${filePath}" because it is not valid UTF-8.`
          )
        )
      : Result.ok(source);
  } catch (error: unknown) {
    return Result.err(
      error instanceof Error
        ? error
        : new InternalError(`Unable to read lifecycle source file ${filePath}`)
    );
  }
};
