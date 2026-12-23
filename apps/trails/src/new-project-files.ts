import { Result } from '@ontrails/core';

import type { ProjectFiles } from './project-files.js';

/** Create a set of new files under a root, or none when any already exists. */
export const createNewProjectFiles = (
  projectFiles: ProjectFiles,
  rootDir: string,
  files: ReadonlyMap<string, string>
): Result<{ created: string[] }, Error> => {
  const changes = projectFiles.open(rootDir);
  if (changes.isErr()) {
    return changes;
  }
  for (const [path, content] of files) {
    const created = changes.value.create(path, content);
    if (created.isErr()) {
      return created;
    }
  }
  const committed = changes.value.commit();
  return committed.isErr()
    ? committed
    : Result.ok({ created: [...files.keys()] });
};
