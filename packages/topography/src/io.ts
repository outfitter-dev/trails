/**
 * File I/O for topo graphs and lock files.
 */

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { ValidationError } from '@ontrails/core';

import type {
  LockManifest,
  ReadOptions,
  TopoGraph,
  TrailsLock,
  WorkspaceTopoMetadata,
  WorkspaceTrailIndex,
  WriteOptions,
} from './types.js';
import {
  LOCK_MANIFEST_SCHEMA_VERSION,
  lockManifestSchema,
  trailsLockSchema,
  topoGraphSchema,
} from './types.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_DIR = '.trails';
const LOCK_MANIFEST_FILE = 'trails.lock';
const TOPO_GRAPH_FILE = 'topo.lock';
const LOCK_RECOVERY_GUIDANCE =
  'Restore a verified copy from Git, or follow the documented migration for its schema, before compiling. Do not delete a committed lock: source cannot reconstruct its force audit history.';
const UNSUPPORTED_LOCK_MESSAGE = `Unsupported trails.lock format. ${LOCK_RECOVERY_GUIDANCE}`;
const CONFLICTED_LOCK_MESSAGE = `Git conflict markers in ${LOCK_MANIFEST_FILE}. Resolve the conflicts in your source files and leave the lock unstaged, then run \`trails resolve\` to rebuild it from both sides. Do not delete a committed lock: source cannot reconstruct its force audit history. If this is a copy, such as a baseline directory, replace it with the lock from its project.`;
const UNSUPPORTED_TOPO_GRAPH_MESSAGE = `Unsupported topo.lock format. ${LOCK_RECOVERY_GUIDANCE}`;

/**
 * Check whether an error means a `trails.lock` or `topo.lock` file has
 * invalid or unsupported content.
 */
export const isTopoArtifactRegenerationError = (
  error: unknown
): error is Error =>
  error instanceof Error &&
  (error.message.includes('Git conflict markers in trails.lock') ||
    error.message.includes('Unsupported trails.lock format') ||
    error.message.includes('Unsupported topo.lock format'));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const isNotFound = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  (err as NodeJS.ErrnoException).code === 'ENOENT';

const resolveDir = (options?: ReadOptions | WriteOptions): string =>
  options?.dir ?? DEFAULT_DIR;

const ensureDir = async (dir: string): Promise<void> => {
  await mkdir(dir, { recursive: true });
};

const INLINE_JSON_LIMIT = 280;

// Render each subtree once. A multiline child is already over the inline
// limit, so only small branches need a compact representation.
const renderLockValue = (value: unknown, indent: string): string => {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  const next = `${indent}  `;
  const array = Array.isArray(value);
  const [open, close] = array ? ['[', ']'] : ['{', '}'];
  const parts = Object.entries(value).map(([key, item]) => ({
    key: array ? '' : JSON.stringify(key),
    text: renderLockValue(item, next),
  }));
  const size = parts.reduce(
    (n, part) => n + part.key.length + part.text.length + (array ? 1 : 2),
    1
  );
  if (size <= INLINE_JSON_LIMIT) {
    const inline = parts.map(({ key, text }) =>
      key ? `${key}:${text}` : text
    );
    return `${open}${inline.join(',')}${close}`;
  }
  const lines = parts.map(({ key, text }) => (key ? `${key}: ${text}` : text));
  return `${open}\n${next}${lines.join(`,\n${next}`)}\n${indent}${close}`;
};

/**
 * Validate and serialize a v5 app lock using the same bytes as compile and resolve.
 *
 * @example
 * ```ts
 * import { serializeTrailsLock } from '@ontrails/topography';
 * const contents = serializeTrailsLock(lock);
 * ```
 */
export const serializeTrailsLock = (value: TrailsLock): string => {
  // Let JSON handle toJSON, omitted properties and sparse arrays before
  // deciding which subtrees need line breaks.
  const encoded = JSON.stringify(trailsLockSchema.parse(value));
  const json: unknown = JSON.parse(encoded);
  return `${renderLockValue(json, '')}\n`;
};

const readTextIfExists = async (filePath: string): Promise<string | null> => {
  try {
    return await Bun.file(filePath).text();
  } catch (error: unknown) {
    if (!isNotFound(error)) {
      throw error;
    }
    return null;
  }
};

const parseJson = (
  content: string,
  fileName: string,
  recoveryMessage: string
): unknown => {
  try {
    return JSON.parse(content) as unknown;
  } catch {
    const conflicted = /^\s*(?:<<<<<<<|=======|>>>>>>>)/m.test(content);
    if (conflicted && fileName === LOCK_MANIFEST_FILE) {
      throw new ValidationError(CONFLICTED_LOCK_MESSAGE);
    }
    const reason = conflicted ? 'Git conflict markers' : 'Invalid JSON';
    throw new ValidationError(`${reason} in ${fileName}. ${recoveryMessage}`);
  }
};

const parseLockManifest = (content: string): LockManifest => {
  const parsed = parseJson(
    content,
    LOCK_MANIFEST_FILE,
    UNSUPPORTED_LOCK_MESSAGE
  );
  const result = lockManifestSchema.safeParse(parsed);
  if (result.success) {
    return result.data;
  }
  throw new ValidationError(UNSUPPORTED_LOCK_MESSAGE);
};

const parseTrailsLock = (content: string): TrailsLock => {
  const parsed = parseJson(
    content,
    LOCK_MANIFEST_FILE,
    UNSUPPORTED_LOCK_MESSAGE
  );
  const result = trailsLockSchema.safeParse(parsed);
  if (result.success) {
    return result.data as TrailsLock;
  }
  throw new ValidationError(UNSUPPORTED_LOCK_MESSAGE);
};

const parseTopoGraph = (content: string): TopoGraph => {
  const parsed = parseJson(
    content,
    TOPO_GRAPH_FILE,
    UNSUPPORTED_TOPO_GRAPH_MESSAGE
  );
  const result = topoGraphSchema.safeParse(parsed);
  if (result.success) {
    return result.data as TopoGraph;
  }
  throw new ValidationError(UNSUPPORTED_TOPO_GRAPH_MESSAGE);
};

const lockManifestFromTrailsLock = (lock: TrailsLock): LockManifest => ({
  artifacts: [
    {
      path: TOPO_GRAPH_FILE,
      role: 'topo',
      sha256: lock.topoGraphHash,
    },
  ],
  scope: lock.scope,
  summary: lock.summary,
  version: LOCK_MANIFEST_SCHEMA_VERSION,
});

// ---------------------------------------------------------------------------
// TopoGraph
// ---------------------------------------------------------------------------

/**
 * Write a topo graph to `<dir>/topo.lock`.
 *
 * Creates the directory if it doesn't exist. Returns the file path.
 */
export const writeTopoGraph = async (
  topoGraph: TopoGraph,
  options?: WriteOptions
): Promise<string> => {
  const dir = resolveDir(options);
  await ensureDir(dir);
  const filePath = join(dir, TOPO_GRAPH_FILE);
  const json = `${JSON.stringify(topoGraph, null, 2)}\n`;
  await Bun.write(filePath, json);
  return filePath;
};

/**
 * Read a topo graph from `<dir>/trails.lock` or legacy `<dir>/topo.lock`.
 */
export const readTopoGraph = async (
  options?: ReadOptions
): Promise<TopoGraph | null> => {
  const dir = resolveDir(options);
  const lockContent = await readTextIfExists(join(dir, LOCK_MANIFEST_FILE));
  if (lockContent !== null) {
    try {
      return parseTrailsLock(lockContent).topoGraph as TopoGraph;
    } catch (error) {
      try {
        parseLockManifest(lockContent);
      } catch {
        throw error;
      }
      const legacyTopoContent = await readTextIfExists(
        join(dir, TOPO_GRAPH_FILE)
      );
      if (legacyTopoContent === null) {
        throw error;
      }
      return parseTopoGraph(legacyTopoContent);
    }
  }

  const content = await readTextIfExists(join(dir, TOPO_GRAPH_FILE));
  return content === null ? null : parseTopoGraph(content);
};

// ---------------------------------------------------------------------------
// Lock Manifest
// ---------------------------------------------------------------------------

/**
 * Write a lock v4 manifest to `<dir>/trails.lock`.
 *
 * Creates the directory if it doesn't exist. Returns the file path.
 */
export const writeLockManifest = async (
  lockManifest: LockManifest,
  options?: WriteOptions
): Promise<string> => {
  const dir = resolveDir(options);
  await ensureDir(dir);
  const filePath = join(dir, LOCK_MANIFEST_FILE);
  const parsed = lockManifestSchema.parse(lockManifest);
  await Bun.write(filePath, `${JSON.stringify(parsed, null, 2)}\n`);
  return filePath;
};

/**
 * Write a v5 Trails lock envelope to `<dir>/trails.lock`.
 *
 * Pass `{ dir: appRoot }` for the selected lock-owning app, as CLI compile does.
 * Omitting options retains the low-level `.trails/` compatibility default.
 */
export const writeTrailsLock = async (
  trailsLock: TrailsLock,
  options?: WriteOptions
): Promise<string> => {
  const dir = resolveDir(options);
  await ensureDir(dir);
  const filePath = join(dir, LOCK_MANIFEST_FILE);
  await Bun.write(filePath, serializeTrailsLock(trailsLock));
  return filePath;
};

/**
 * Read a lock v4 manifest from `<dir>/trails.lock`.
 *
 * v5 root locks are derived back to the v4 manifest shape for compatibility.
 */
export const readLockManifest = async (
  options?: ReadOptions
): Promise<LockManifest | null> => {
  const dir = resolveDir(options);
  const content = await readTextIfExists(join(dir, LOCK_MANIFEST_FILE));
  if (content === null) {
    return null;
  }

  try {
    return lockManifestFromTrailsLock(parseTrailsLock(content));
  } catch {
    return parseLockManifest(content);
  }
};

/**
 * Read a v5 Trails lock envelope from `<dir>/trails.lock`.
 *
 * Use the same explicit `{ dir: appRoot }` as the write. Omitting options reads
 * from the low-level `.trails/` compatibility directory, not the app root.
 */
export const readTrailsLock = async (
  options?: ReadOptions
): Promise<TrailsLock | null> => {
  const dir = resolveDir(options);
  const content = await readTextIfExists(join(dir, LOCK_MANIFEST_FILE));
  return content === null ? null : parseTrailsLock(content);
};

/**
 * Read workspace metadata from the current topo graph artifact.
 */
export const readWorkspaceTopoMetadata = async (
  options?: ReadOptions
): Promise<WorkspaceTopoMetadata | null> => {
  const topoGraph = await readTopoGraph(options);
  if (topoGraph === null) {
    return null;
  }
  return topoGraph.workspace ?? null;
};

/**
 * Read the workspace trail-id index from the current topo graph artifact.
 */
export const readWorkspaceTrailIndex = async (
  options?: ReadOptions
): Promise<WorkspaceTrailIndex | null> => {
  const workspace = await readWorkspaceTopoMetadata(options);
  return workspace?.trails ?? null;
};

/** @deprecated Use {@link readWorkspaceTrailIndex}. */
export const readWorkspaceLock = async (
  options?: ReadOptions
): Promise<WorkspaceTrailIndex | null> => readWorkspaceTrailIndex(options);
