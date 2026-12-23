import { basename, dirname } from 'node:path';

import ts from 'typescript';

import type { ProjectFiles } from './project-files.js';

/** The file access TypeScript needs to resolve config and package scopes. */
export type ProjectFilesHost = Pick<ts.System, 'fileExists' | 'readFile'>;

/**
 * Read files for TypeScript through the resource, so a dry run resolves config
 * from the files it staged. Paths the resource refuses, such as a config linked
 * from elsewhere, are read from disk.
 */
export const createProjectFilesHost = (
  files: ProjectFiles
): ProjectFilesHost => {
  const readFile = (path: string): string | undefined => {
    const directory = files.open(dirname(path));
    const content = directory.isOk()
      ? directory.value.read(basename(path))
      : directory;
    return content.isOk()
      ? content.value?.replace(/^\uFEFF/u, '')
      : ts.sys.readFile(path);
  };
  return {
    fileExists: (path) =>
      ts.sys.fileExists(path) || readFile(path) !== undefined,
    readFile,
  };
};
