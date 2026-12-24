import { readFileSync } from 'node:fs';

import { InternalError, Result } from '@ontrails/core';
import { decodeSourceText } from '@ontrails/source';

/** Text of a trail source file, and whether it can be edited safely. */
export interface LifecycleSourceFile {
  /** Whether the bytes are valid UTF-8. When not, `source` is a lossy copy. */
  readonly editable: boolean;
  readonly source: string;
}

export const readLifecycleSourceFile = (
  filePath: string
): Result<LifecycleSourceFile, Error> => {
  try {
    const bytes = readFileSync(filePath);
    const source = decodeSourceText(bytes);
    return Result.ok({
      editable: source !== null,
      source: source ?? bytes.toString('utf8'),
    });
  } catch (error: unknown) {
    return Result.err(
      error instanceof Error
        ? error
        : new InternalError(`Unable to read lifecycle source file ${filePath}`)
    );
  }
};
