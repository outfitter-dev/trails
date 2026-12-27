import { afterAll, onTestFinished } from 'bun:test';
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** What a temporary directory holds before the test sees it. */
export interface TempDirOptions {
  /** File contents by path relative to the directory. */
  readonly files?: Readonly<Record<string, string>> | undefined;
}

/** One directory shared by every test in a `describe` block or file. */
export interface SuiteTempDir {
  /** The directory, made the first time this is read. */
  readonly path: string;
}

const shouldKeep = (): boolean => process.env['TRAILS_KEEP_TEST_DIRS'] === '1';

/**
 * Make a directory whose removal is already scheduled.
 *
 * `scheduleRemoval` runs first, so a directory never exists without an owner.
 */
const ownTempDir = (
  prefix: string,
  options: TempDirOptions | undefined,
  scheduleRemoval: (remove: () => void) => void
): (() => string) => {
  let directory: ReturnType<typeof mkdtempDisposableSync> | undefined;
  scheduleRemoval(() => {
    if (directory === undefined) {
      return;
    }
    if (shouldKeep()) {
      console.error(`Kept test directory: ${directory.path}`);
      return;
    }
    directory.remove();
  });

  return () => {
    if (directory === undefined) {
      directory = mkdtempDisposableSync(join(tmpdir(), prefix));
      for (const [relativePath, content] of Object.entries(
        options?.files ?? {}
      )) {
        const path = join(directory.path, relativePath);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
      }
    }
    return directory.path;
  };
};

/**
 * Make a temporary directory for the current test.
 *
 * Bun removes it after the test and its `afterEach` hooks, also when the test
 * fails or times out. Call it in a test or in `beforeEach`. In `beforeAll` the
 * directory would be gone before the first test, so use {@link suiteTempDir}.
 *
 * @example
 * ```typescript
 * const root = testTempDir('trails-config-', {
 *   files: { 'package.json': '{}\n' },
 * });
 * ```
 */
export const testTempDir = (prefix: string, options?: TempDirOptions): string =>
  ownTempDir(prefix, options, onTestFinished)();

/**
 * Make one temporary directory for a `describe` block or a test file.
 *
 * Call it where `afterAll` is allowed. The directory is made when `path` is
 * first read, so a filtered run that skips the suite leaves nothing behind.
 */
export const suiteTempDir = (
  prefix: string,
  options?: TempDirOptions
): SuiteTempDir => {
  const open = ownTempDir(prefix, options, afterAll);
  return {
    get path() {
      return open();
    },
  };
};
