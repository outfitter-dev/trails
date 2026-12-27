import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Run work in a new temporary directory and remove it afterwards.
 *
 * A failed removal is reported on stderr and never replaces the result or the
 * error of the work, which `await using` would wrap in a `SuppressedError`.
 */
export const withTempDirectory = async <T>(
  prefix: string,
  work: (directory: string) => Promise<T>,
  options: {
    /** Keep the directory when the work fails, and print its path under this label. */
    readonly keepOnFailure?: string;
  } = {}
): Promise<T> => {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  let succeeded = false;
  try {
    const result = await work(directory);
    succeeded = true;
    return result;
  } finally {
    if (succeeded || options.keepOnFailure === undefined) {
      try {
        await rm(directory, { force: true, recursive: true });
      } catch (error) {
        console.error(
          `Could not remove temporary directory ${directory}: ${errorMessage(error)}`
        );
      }
    } else {
      console.error(
        `${options.keepOnFailure} temp root kept for inspection: ${directory}`
      );
    }
  }
};
