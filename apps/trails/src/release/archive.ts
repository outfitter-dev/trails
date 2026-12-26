/**
 * Reads and extracts release archives with `Bun.Archive`, so release checks do
 * not depend on the host's `tar`.
 *
 * @see https://bun.com/docs/runtime/archive
 */

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

// `Bun.Archive` moves an entry like `../a` inside the target directory. A
// release archive should not contain one, so refuse it.
const isUnsafePath = (path: string): boolean =>
  /^(?:[\\/]|[a-z]:)/iu.test(path) || path.split(/[\\/]/u).includes('..');

/**
 * Read the files in a tar or gzipped tar, keyed by path.
 *
 * Throws when the archive is damaged, or when a path is absolute or contains
 * `..`.
 */
export const readArchiveFiles = async (
  archivePath: string
): Promise<ReadonlyMap<string, File>> => {
  let files: Map<string, File>;
  try {
    const bytes = await Bun.file(archivePath).bytes();
    files = await new Bun.Archive(bytes).files();
  } catch (error) {
    throw new Error(
      `Could not read archive ${archivePath}: ${errorMessage(error)}`,
      { cause: error }
    );
  }
  const unsafe = [...files.keys()].filter(isUnsafePath);
  if (unsafe.length > 0) {
    throw new Error(
      `Archive ${archivePath} has paths outside its root: ${unsafe.join(', ')}`
    );
  }
  return files;
};

/**
 * Extract a tar or gzipped tar into a directory, keeping file modes.
 *
 * Throws before writing when `readArchiveFiles` would throw, and after writing
 * when the archive contained a link.
 */
export const extractArchive = async (
  archivePath: string,
  targetDir: string
): Promise<void> => {
  await readArchiveFiles(archivePath);
  try {
    const bytes = await Bun.file(archivePath).bytes();
    await new Bun.Archive(bytes).extract(targetDir);
  } catch (error) {
    throw new Error(
      `Could not extract archive ${archivePath}: ${errorMessage(error)}`,
      { cause: error }
    );
  }
  const entries = await readdir(targetDir, {
    recursive: true,
    withFileTypes: true,
  });
  const links = entries.filter((entry) => entry.isSymbolicLink());
  if (links.length > 0) {
    throw new Error(
      `Archive ${archivePath} contains links: ${links
        .map((link) => join(link.parentPath, link.name))
        .join(', ')}`
    );
  }
};
