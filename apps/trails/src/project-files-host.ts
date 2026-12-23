import { basename, dirname } from 'node:path';

import ts from 'typescript';

import type { ProjectFiles } from './project-files.js';

/** The file access TypeScript needs to resolve config and package scopes. */
export type ProjectFilesHost = Pick<ts.System, 'fileExists' | 'readFile'>;

/**
 * Read files for TypeScript through the resource, so a dry run resolves config
 * from the files it staged. TypeScript reads the rest from disk itself: paths
 * the resource refuses, such as a config linked from elsewhere, and UTF-16
 * files, whose byte order mark is not valid UTF-8. Staged text is always UTF-8.
 */
export const createProjectFilesHost = (
  files: ProjectFiles
): ProjectFilesHost => {
  const readFile = (path: string): string | undefined => {
    const directory = files.open(dirname(path));
    const content = directory.isOk()
      ? directory.value.read(basename(path))
      : directory;
    if (content.isErr() || content.value?.startsWith('\uFFFD')) {
      return ts.sys.readFile(path);
    }
    return content.value?.replace(/^\uFEFF/u, '');
  };
  return {
    fileExists: (path) =>
      ts.sys.fileExists(path) || readFile(path) !== undefined,
    readFile,
  };
};
