/**
 * Where `project.files` reads and commits: the disk, or changes kept in memory
 * over another tree. All locations are absolute, with links already resolved.
 */
import {
  accessSync,
  chmodSync,
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';

import { ConflictError, InternalError, Result } from '@ontrails/core';

export interface ProjectFile {
  readonly content: Uint8Array;
  /** Set for a symbolic link, whose content is the path it points to. */
  readonly link?: true | undefined;
  /** Permission bits to keep. Omitted for a new file. */
  readonly mode?: number | undefined;
}

export type ProjectTreeEntry =
  | { readonly kind: 'directory' | 'file' | 'other' }
  /** `target` is where the link ends up, or `undefined` when it is broken. */
  | { readonly kind: 'link'; readonly target: string | undefined };

export interface ProjectFileEdit {
  /** The file this edit started from. `undefined` when there was none. */
  readonly expected: ProjectFile | undefined;
  readonly location: string;
  /** The file to leave there. `undefined` removes it. */
  readonly next: ProjectFile | undefined;
  /** The path to name in an error. */
  readonly path: string;
}

export interface ProjectTree {
  /** Make every edit, or none of them. */
  readonly apply: (edits: readonly ProjectFileEdit[]) => Result<void, Error>;
  /** Resolve the links in a path that may not exist yet. */
  readonly canonical: (path: string) => string;
  /** The file or link at a location, or `undefined` when there is none. */
  readonly read: (location: string) => ProjectFile | undefined;
  readonly stat: (location: string) => ProjectTreeEntry | undefined;
}

const sameFile = (
  left: ProjectFile | undefined,
  right: ProjectFile | undefined
): boolean =>
  left === undefined || right === undefined
    ? left === right
    : left.mode === right.mode &&
      left.link === right.link &&
      Buffer.compare(left.content, right.content) === 0;

/** Refuse edits that started from something other than what is there now. */
const checkUnchanged = (
  tree: ProjectTree,
  edits: readonly ProjectFileEdit[]
): Result<void, Error> => {
  for (const { expected, location, path } of edits) {
    if (expected === undefined && tree.stat(location) !== undefined) {
      return Result.err(new ConflictError(`"${path}" already exists.`));
    }
    if (!sameFile(tree.read(location), expected)) {
      return Result.err(
        new ConflictError(`"${path}" changed after it was staged.`)
      );
    }
  }
  return Result.ok();
};

export interface StagedTree {
  readonly set: (location: string, file: ProjectFile | undefined) => void;
  readonly tree: ProjectTree;
}

/** Changes kept in memory over another tree, which never sees them. */
export const createStagedTree = (base: ProjectTree): StagedTree => {
  const files = new Map<string, ProjectFile | undefined>();
  const hasFileUnder = (location: string): boolean =>
    [...files].some(
      ([path, file]) => file !== undefined && path.startsWith(location + sep)
    );
  const tree: ProjectTree = {
    apply: (edits) => {
      const unchanged = checkUnchanged(tree, edits);
      if (unchanged.isErr()) {
        return unchanged;
      }
      for (const { location, next } of edits) {
        files.set(location, next);
      }
      return Result.ok();
    },
    canonical: base.canonical,
    read: (location) =>
      files.has(location) ? files.get(location) : base.read(location),
    stat: (location) => {
      if (files.get(location) !== undefined) {
        return { kind: 'file' };
      }
      if (hasFileUnder(location)) {
        return { kind: 'directory' };
      }
      return files.has(location) ? undefined : base.stat(location);
    },
  };
  return {
    set: (location, file) => {
      files.set(location, file);
    },
    tree,
  };
};

/** A tree with nothing in it. Stage over it for files that never reach disk. */
export const emptyTree: ProjectTree = {
  apply: () =>
    Result.err(new InternalError('The empty file tree cannot be changed.')),
  canonical: (path) => path,
  // oxlint-disable-next-line unicorn/no-useless-undefined -- nothing is here
  read: () => undefined,
  // oxlint-disable-next-line unicorn/no-useless-undefined -- nothing is here
  stat: () => undefined,
};

// ---------------------------------------------------------------------------
// Disk
// ---------------------------------------------------------------------------

const realpathOrUndefined = (path: string): string | undefined => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

const canonicalOnDisk = (path: string): string => {
  const real = realpathOrUndefined(path);
  const parent = dirname(path);
  return real !== undefined || parent === path
    ? (real ?? path)
    : join(canonicalOnDisk(parent), basename(path));
};

const statOnDisk = (location: string): ProjectTreeEntry | undefined => {
  const stats = lstatSync(location, { throwIfNoEntry: false });
  if (stats === undefined) {
    return undefined;
  }
  if (stats.isSymbolicLink()) {
    return { kind: 'link', target: realpathOrUndefined(location) };
  }
  if (stats.isDirectory()) {
    return { kind: 'directory' };
  }
  return { kind: stats.isFile() ? 'file' : 'other' };
};

/** File modes carry the file type above these permission bits. */
const PERMISSION_RANGE = 0o1000;

const readOnDisk = (location: string): ProjectFile | undefined => {
  const stats = lstatSync(location, { throwIfNoEntry: false });
  if (stats?.isSymbolicLink()) {
    return { content: readlinkSync(location, 'buffer'), link: true };
  }
  return stats?.isFile()
    ? {
        content: readFileSync(location),
        mode: stats.mode % PERMISSION_RANGE,
      }
    : undefined;
};

/** One change already made, and how to take it back. */
interface Undo {
  readonly location: string;
  readonly takeBack: () => void;
}

/** True while a location still holds the file that was put there. */
const stillHolds = (
  location: string,
  { dev, ino }: { readonly dev: number; readonly ino: number }
): boolean => {
  const current = lstatSync(location, { throwIfNoEntry: false });
  return current?.dev === dev && current.ino === ino;
};

const removeDirectoryIfEmpty = (directory: string): void => {
  try {
    rmdirSync(directory);
  } catch {
    // Something else is in there now, so the directory stays.
  }
};

const makeParents = (location: string, undos: Undo[]): void => {
  const parent = dirname(location);
  const outermost = mkdirSync(parent, { recursive: true });
  if (outermost === undefined) {
    return;
  }
  const made = [parent];
  while (made[0] !== undefined && made[0].length > outermost.length) {
    made.unshift(dirname(made[0]));
  }
  undos.push(
    ...made.map((directory) => ({
      location: directory,
      takeBack: () => {
        removeDirectoryIfEmpty(directory);
      },
    }))
  );
};

/** Create a file that must not exist, so nobody else's file is overwritten. */
const createOnDisk = (
  location: string,
  { content, mode }: ProjectFile,
  undos: Undo[]
): void => {
  makeParents(location, undos);
  // Private from the start, so nobody can read the content before the chmod.
  const descriptor = openSync(location, 'wx', mode);
  try {
    const identity = fstatSync(descriptor);
    undos.push({
      location,
      takeBack: () => {
        if (stillHolds(location, identity)) {
          unlinkSync(location);
        }
      },
    });
    writeFileSync(descriptor, content);
  } finally {
    closeSync(descriptor);
  }
  if (mode !== undefined) {
    chmodSync(location, mode);
  }
};

/** Replace a file in one step, so a reader never sees half of it. */
const replaceOnDisk = (
  location: string,
  previous: ProjectFile,
  next: ProjectFile,
  undos: Undo[]
): void => {
  // A rename needs no access to the file it replaces, so check for it here.
  accessSync(location, constants.W_OK);
  const temporary = `${location}.${crypto.randomUUID()}.tmp`;
  const temporaryUndos: Undo[] = [];
  try {
    createOnDisk(temporary, next, temporaryUndos);
    const identity = lstatSync(temporary);
    renameSync(temporary, location);
    undos.push({
      location,
      takeBack: () => {
        if (stillHolds(location, identity)) {
          replaceOnDisk(location, next, previous, []);
        }
      },
    });
  } catch (error) {
    for (const undo of temporaryUndos) {
      undo.takeBack();
    }
    throw error;
  }
};

const removeOnDisk = (
  location: string,
  previous: ProjectFile,
  undos: Undo[]
): void => {
  unlinkSync(location);
  undos.push({
    location,
    takeBack: () => {
      if (previous.link) {
        symlinkSync(Buffer.from(previous.content), location);
      } else {
        createOnDisk(location, previous, []);
      }
    },
  });
};

const applyEdit = (
  { expected, location, next }: ProjectFileEdit,
  undos: Undo[]
): void => {
  if (next === undefined) {
    if (expected !== undefined) {
      removeOnDisk(location, expected, undos);
    }
  } else if (expected === undefined) {
    createOnDisk(location, next, undos);
  } else {
    replaceOnDisk(location, expected, next, undos);
  }
};

/** Take back every change, newest first, and list the ones that would not go. */
const undoAll = (undos: readonly Undo[]): readonly string[] => {
  const remaining: string[] = [];
  for (const { location, takeBack } of undos.toReversed()) {
    try {
      takeBack();
    } catch {
      remaining.push(location);
    }
  }
  return remaining;
};

const describeFailure = (
  path: string,
  error: unknown,
  remaining: readonly string[]
): Error => {
  const cause = error instanceof Error ? error : new Error(String(error));
  if (remaining.length > 0) {
    return new InternalError(
      `Failed to write "${path}", and some earlier changes could not be undone.`,
      { cause, context: { remaining } }
    );
  }
  return 'code' in cause && cause.code === 'EEXIST'
    ? new ConflictError(`"${path}" already exists.`, { cause })
    : new InternalError(`Failed to write "${path}". No files were changed.`, {
        cause,
      });
};

/**
 * The real file system. Checks and undo are best effort: another process can
 * still change a file between a check and the write that follows it.
 */
export const diskTree: ProjectTree = {
  apply: (edits) => {
    const unchanged = checkUnchanged(diskTree, edits);
    if (unchanged.isErr()) {
      return unchanged;
    }
    const undos: Undo[] = [];
    // Removals go last, so a moved file always exists somewhere.
    const ordered = [
      ...edits.filter((edit) => edit.next !== undefined),
      ...edits.filter((edit) => edit.next === undefined),
    ];
    for (const edit of ordered) {
      try {
        applyEdit(edit, undos);
      } catch (error) {
        return Result.err(describeFailure(edit.path, error, undoAll(undos)));
      }
    }
    return Result.ok();
  },
  canonical: canonicalOnDisk,
  read: readOnDisk,
  stat: statOnDisk,
};
