/**
 * The `project.files` resource: stage file changes under one root, then commit
 * them together.
 *
 * A trail that writes its files through here supports `--dry-run` without a
 * branch of its own, because a dry run gets an instance whose commits stay in
 * memory.
 */
import { resolve, sep } from 'node:path';

import {
  ConflictError,
  InternalError,
  resource,
  Result,
  ValidationError,
} from '@ontrails/core';

import { createStagedTree, diskTree, emptyTree } from './project-files-tree.js';
import type {
  ProjectFile,
  ProjectFileEdit,
  ProjectTree,
} from './project-files-tree.js';
import { resolveProjectPath } from './project-writes.js';
import type { PlannedProjectOperation } from './project-writes.js';

export interface ProjectFilesCommit {
  /**
   * What was written, in the order it was staged. Paths are relative. Files
   * that were only removed are not listed.
   */
  readonly operations: readonly PlannedProjectOperation[];
}

/**
 * File changes under one root. Nothing is written until `commit`, and `read`
 * sees what is staged. Paths are relative to the root. One that leaves it, or
 * goes through a link that leaves it, is refused.
 */
export interface ProjectFileChanges {
  /** The text of a file, or `undefined` when there is no file. */
  readonly read: (path: string) => Result<string | undefined, Error>;
  /** Stage a new file. Fails when something is already there. */
  readonly create: (
    path: string,
    content: string | Uint8Array
  ) => Result<void, Error>;
  /** Stage a file, replacing the one already there. */
  readonly write: (
    path: string,
    content: string | Uint8Array
  ) => Result<void, Error>;
  /** Stage moving a file to a path where there is nothing. */
  readonly rename: (from: string, to: string) => Result<void, Error>;
  /**
   * Stage deleting a file. A link is deleted without touching the file it
   * points to. Does nothing when there is no file.
   */
  readonly remove: (path: string) => Result<void, Error>;
  /**
   * Write everything staged, or nothing. Fails when a file changed after it was
   * staged, and puts back what it wrote when a later write fails.
   */
  readonly commit: () => Result<ProjectFilesCommit, Error>;
}

export interface ProjectFiles {
  /** Start a set of changes under a root, which does not have to exist yet. */
  readonly open: (rootDir: string) => Result<ProjectFileChanges, Error>;
  /** The same files, with commits that only this copy can see. */
  readonly fork: () => ProjectFiles;
}

const attempt = <T>(
  action: string,
  operation: () => Result<T, Error>
): Result<T, Error> => {
  try {
    return operation();
  } catch (error) {
    return Result.err(
      new InternalError(`Failed to ${action}.`, {
        cause: error instanceof Error ? error : new Error(String(error)),
      })
    );
  }
};

/** Follow a link, refusing one that is broken or leaves the root. */
const followLink = (
  root: string,
  label: string,
  target: string | undefined
): Result<string, Error> =>
  target !== undefined && resolveProjectPath(root, target).isOk()
    ? Result.ok(target)
    : Result.err(
        new ValidationError(
          `"${label}" goes through a symbolic link that is broken or leaves "${root}".`
        )
      );

/** Resolve every directory above a path, so one file has only one name. */
const locate = (
  tree: ProjectTree,
  root: string,
  path: string
): Result<string, Error> => {
  const lexical = resolveProjectPath(root, path);
  if (lexical.isErr()) {
    return lexical;
  }
  const segments = lexical.value
    .slice(root.length)
    .split(sep)
    .filter((segment) => segment !== '');
  const name = segments.pop();
  if (name === undefined) {
    return Result.err(new ValidationError(`"${path}" is not a file path.`));
  }
  let directory = root;
  for (const segment of segments) {
    directory = resolve(directory, segment);
    const entry = tree.stat(directory);
    if (entry?.kind === 'link') {
      const followed = followLink(root, path, entry.target);
      if (followed.isErr()) {
        return followed;
      }
      directory = followed.value;
    }
    const kind = tree.stat(directory)?.kind;
    if (kind !== undefined && kind !== 'directory') {
      return Result.err(
        new ConflictError(
          `"${path}" cannot be used because "${segment}" is not a directory.`
        )
      );
    }
  }
  return Result.ok(resolve(directory, name));
};

/** Locate a file to read or replace, following a link to where it lives. */
const locateContent = (
  tree: ProjectTree,
  root: string,
  path: string
): Result<string, Error> => {
  const located = locate(tree, root, path);
  if (located.isErr()) {
    return located;
  }
  const entry = tree.stat(located.value);
  const target =
    entry?.kind === 'link' ? followLink(root, path, entry.target) : located;
  if (target.isErr()) {
    return target;
  }
  const kind = tree.stat(target.value)?.kind;
  return kind === undefined || kind === 'file'
    ? target
    : Result.err(new ConflictError(`"${path}" is not a file.`));
};

const toBytes = (content: string | Uint8Array): Uint8Array =>
  typeof content === 'string' ? new TextEncoder().encode(content) : content;

type Locate = typeof locate;

interface StagedPath {
  readonly expected: ProjectFile | undefined;
  readonly locate: Locate;
  readonly path: string;
}

const createChanges = (base: ProjectTree, root: string): ProjectFileChanges => {
  let staged = createStagedTree(base);
  let origins = new Map<string, StagedPath>();
  let operations: PlannedProjectOperation[] = [];

  /** Every path was resolved under this root, so it has to stay where it was. */
  const attemptInRoot = <T>(
    action: string,
    operation: () => Result<T, Error>
  ): Result<T, Error> =>
    attempt(action, () =>
      base.canonical(root) === root
        ? operation()
        : Result.err(new ConflictError(`"${root}" moved after it was opened.`))
    );

  const stage = (
    how: Locate,
    path: string,
    location: string,
    next?: ProjectFile | undefined
  ): void => {
    if (!origins.has(location)) {
      origins.set(location, {
        expected: base.read(location),
        locate: how,
        path,
      });
    }
    staged.set(location, next);
  };

  const locateVacant = (path: string): Result<string, Error> => {
    const located = locate(staged.tree, root, path);
    if (located.isErr()) {
      return located;
    }
    return staged.tree.stat(located.value) === undefined
      ? located
      : Result.err(new ConflictError(`"${path}" already exists.`));
  };

  /** The net change to each file, after checking that no path has moved. */
  const deriveEdits = (): Result<readonly ProjectFileEdit[], Error> => {
    const edits: ProjectFileEdit[] = [];
    for (const [location, { expected, locate: how, path }] of origins) {
      const current = how(base, root, path);
      if (current.isErr()) {
        return current;
      }
      if (current.value !== location) {
        return Result.err(
          new ConflictError(`"${path}" moved after it was staged.`)
        );
      }
      const next = staged.tree.read(location);
      if (expected !== undefined || next !== undefined) {
        edits.push({ expected, location, next, path });
      }
    }
    return Result.ok(edits);
  };

  return {
    commit: () =>
      attemptInRoot('commit the staged files', () => {
        const edits = deriveEdits();
        if (edits.isErr()) {
          return edits;
        }
        const applied = base.apply(edits.value);
        if (applied.isErr()) {
          return applied;
        }
        const committed = { operations };
        staged = createStagedTree(base);
        origins = new Map();
        operations = [];
        return Result.ok(committed);
      }),
    create: (path, content) =>
      attemptInRoot(`stage "${path}"`, () => {
        const location = locateVacant(path);
        if (location.isErr()) {
          return location;
        }
        stage(locate, path, location.value, {
          content: toBytes(content),
        });
        operations.push({ kind: 'write', path });
        return Result.ok();
      }),
    read: (path) =>
      attemptInRoot(`read "${path}"`, () => {
        const location = locateContent(staged.tree, root, path);
        if (location.isErr()) {
          return location;
        }
        const file = staged.tree.read(location.value);
        return Result.ok(
          file === undefined
            ? undefined
            : new TextDecoder('utf-8', { ignoreBOM: true }).decode(file.content)
        );
      }),
    remove: (path) =>
      attemptInRoot(`stage removing "${path}"`, () => {
        const location = locate(staged.tree, root, path);
        if (location.isErr()) {
          return location;
        }
        const kind = staged.tree.stat(location.value)?.kind;
        if (kind === undefined) {
          return Result.ok();
        }
        if (kind !== 'file' && kind !== 'link') {
          return Result.err(new ConflictError(`"${path}" is not a file.`));
        }
        stage(locate, path, location.value);
        return Result.ok();
      }),
    rename: (from, to) =>
      attemptInRoot(`stage moving "${from}"`, () => {
        const source = locate(staged.tree, root, from);
        if (source.isErr()) {
          return source;
        }
        if (staged.tree.stat(source.value)?.kind !== 'file') {
          return Result.err(new ConflictError(`"${from}" is not a file.`));
        }
        const target = locateVacant(to);
        if (target.isErr()) {
          return target;
        }
        const file = staged.tree.read(source.value);
        stage(locate, from, source.value);
        stage(locate, to, target.value, file);
        operations.push({ from, kind: 'rename', to });
        return Result.ok();
      }),
    write: (path, content) =>
      attemptInRoot(`stage "${path}"`, () => {
        const location = locateContent(staged.tree, root, path);
        if (location.isErr()) {
          return location;
        }
        const mode = staged.tree.read(location.value)?.mode;
        stage(locateContent, path, location.value, {
          content: toBytes(content),
          mode,
        });
        operations.push({ kind: 'write', path });
        return Result.ok();
      }),
  };
};

const createProjectFiles = (tree: ProjectTree): ProjectFiles => ({
  fork: () => createProjectFiles(createStagedTree(tree).tree),
  open: (rootDir) =>
    attempt(`open "${rootDir}"`, () => {
      const root = tree.canonical(resolve(rootDir));
      const kind = tree.stat(root)?.kind;
      return kind === undefined || kind === 'directory'
        ? Result.ok(createChanges(tree, root))
        : Result.err(new ConflictError(`"${rootDir}" is not a directory.`));
    }),
});

export const projectFiles = resource('project.files', {
  create: () => Result.ok(createProjectFiles(diskTree)),
  description: 'Files under a root directory, staged and committed together',
  dryRun: (live) => Result.ok({ instance: live.fork() }),
  mock: () => createProjectFiles(emptyTree).fork(),
});
