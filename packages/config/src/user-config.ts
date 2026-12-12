import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import {
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import {
  InternalError,
  PermissionError,
  Result,
  TrailsError,
  ValidationError,
} from '@ontrails/core';
import type { z } from 'zod';

import { deriveConfig } from './resolve.js';

/** Filesystem inputs used to locate an app's XDG user config. */
export interface UserConfigPathOptions {
  readonly env?: Record<string, string | undefined> | undefined;
  readonly homeDir?: string | undefined;
}

/** Inputs for resolving a validated user-scoped config. */
export interface ResolveUserConfigOptions extends UserConfigPathOptions {
  readonly defaults?: Record<string, unknown> | undefined;
  readonly flags?: Record<string, unknown> | undefined;
}

const isMissingPathError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'ENOENT';

const validateAppName = (appName: string): void => {
  if (
    appName.length === 0 ||
    appName === '.' ||
    appName === '..' ||
    appName.includes('/') ||
    appName.includes('\\')
  ) {
    throw new ValidationError(
      `User config app name must be a single path segment: ${appName}`,
      { context: { appName } }
    );
  }
};

/**
 * Resolve `$XDG_CONFIG_HOME/<app>/config.json`, falling back to `~/.config`.
 *
 * @example
 * ```ts
 * const path = userConfigPath('myapp');
 * ```
 */
export const userConfigPath = (
  appName: string,
  options?: UserConfigPathOptions
): string => {
  validateAppName(appName);
  const env = options?.env ?? process.env;
  const candidateHome = env['XDG_CONFIG_HOME'];
  const configuredHome =
    candidateHome !== undefined &&
    candidateHome.trim().length > 0 &&
    isAbsolute(candidateHome)
      ? candidateHome
      : undefined;
  const configHome =
    configuredHome ?? join(options?.homeDir ?? homedir(), '.config');
  return join(configHome, appName, 'config.json');
};

const pathPrefixes = (path: string, anchor: string): readonly string[] => {
  const absolute = resolve(path);
  const absoluteAnchor = resolve(anchor);
  const relativePath = relative(absoluteAnchor, absolute);
  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    throw new ValidationError(
      `User config path must remain within its anchor: ${absolute}`,
      { context: { anchor: absoluteAnchor, path: absolute } }
    );
  }
  const prefixes: string[] = [];
  let current = absoluteAnchor;
  for (const segment of relativePath.split(sep).filter(Boolean)) {
    current = join(current, segment);
    prefixes.push(current);
  }
  return prefixes;
};

const assertNoSymlinks = async (
  path: string,
  anchor: string,
  options?: { readonly leafMayBeFile?: boolean }
): Promise<void> => {
  const prefixes = pathPrefixes(path, anchor);
  for (const [index, prefix] of prefixes.entries()) {
    let stats;
    try {
      stats = await lstat(prefix);
    } catch (error) {
      if (isMissingPathError(error)) {
        continue;
      }
      throw error;
    }
    if (stats.isSymbolicLink()) {
      throw new ValidationError(
        `User config path must not contain a symbolic link: ${prefix}`,
        { context: { path: prefix } }
      );
    }
    const isLeaf = index === prefixes.length - 1;
    if (isLeaf && options?.leafMayBeFile) {
      if (!stats.isFile()) {
        throw new ValidationError(
          `User config path must be a regular file: ${prefix}`,
          { context: { path: prefix } }
        );
      }
    } else if (!stats.isDirectory()) {
      throw new ValidationError(
        `User config parent path must be a directory: ${prefix}`,
        { context: { path: prefix } }
      );
    }
  }
};

const findCreationAnchor = async (anchor: string): Promise<string> => {
  let current = resolve(anchor);
  while (true) {
    try {
      // The configured root and its ancestors can be symlinks (e.g. HOME).
      // Only the app-specific path below that root must reject link traversal.
      const stats = await stat(current);
      if (!stats.isDirectory()) {
        throw new ValidationError(
          `User config parent path must be a directory: ${current}`,
          { context: { path: current } }
        );
      }
      return current;
    } catch (error) {
      if (!isMissingPathError(error)) {
        throw error;
      }
      const parent = dirname(current);
      if (parent === current) {
        throw error;
      }
      current = parent;
    }
  }
};

const ensureDirectories = async (
  directory: string,
  anchor: string
): Promise<void> => {
  const existingAnchor = await findCreationAnchor(anchor);

  for (const prefix of pathPrefixes(directory, existingAnchor)) {
    try {
      const stats = await lstat(prefix);
      if (stats.isSymbolicLink()) {
        throw new ValidationError(
          `User config path must not contain a symbolic link: ${prefix}`,
          { context: { path: prefix } }
        );
      }
      if (!stats.isDirectory()) {
        throw new ValidationError(
          `User config parent path must be a directory: ${prefix}`,
          { context: { path: prefix } }
        );
      }
    } catch (error) {
      if (!isMissingPathError(error)) {
        throw error;
      }
      try {
        await mkdir(prefix, { mode: 0o700 });
      } catch (mkdirError) {
        if (
          typeof mkdirError !== 'object' ||
          mkdirError === null ||
          !('code' in mkdirError) ||
          mkdirError.code !== 'EEXIST'
        ) {
          throw mkdirError;
        }
      }
      const created = await lstat(prefix);
      if (created.isSymbolicLink() || !created.isDirectory()) {
        throw new ValidationError(
          `User config parent path is not a safe directory: ${prefix}`,
          { context: { path: prefix } }
        );
      }
    }
  }
};

const asError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

type UserConfigFailureKind = 'parse' | 'read' | 'serialize' | 'write';

const isPermissionPathError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error.code === 'EACCES' || error.code === 'EPERM');

const userConfigFailure = (
  error: unknown,
  path: string | undefined,
  kind: UserConfigFailureKind
): TrailsError => {
  if (error instanceof TrailsError) {
    return error;
  }
  const cause = asError(error);
  const location = path === undefined ? '' : `: ${path}`;
  const options = path === undefined ? { cause } : { cause, context: { path } };
  if (kind === 'parse' || kind === 'serialize') {
    return new ValidationError(
      `Failed to ${kind} user config${location}`,
      options
    );
  }
  if (isPermissionPathError(error)) {
    return new PermissionError(
      `Permission denied while attempting to ${kind} user config${location}`,
      options
    );
  }
  return new InternalError(`Failed to ${kind} user config${location}`, options);
};

const isConfigObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseConfigObject = (
  serialized: string,
  path: string
): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!isConfigObject(parsed)) {
      throw new ValidationError(
        `User config must contain a JSON object: ${path}`,
        { context: { path } }
      );
    }
    return parsed;
  } catch (error) {
    throw userConfigFailure(error, path, 'parse');
  }
};

const serializeConfigObject = (
  value: Readonly<Record<string, unknown>>,
  path: string
): string => {
  try {
    const serialized = JSON.stringify(value, null, 2);
    if (serialized === undefined || !isConfigObject(JSON.parse(serialized))) {
      throw new ValidationError(
        `User config must serialize to a JSON object: ${path}`,
        { context: { path } }
      );
    }
    return serialized;
  } catch (error) {
    throw userConfigFailure(error, path, 'serialize');
  }
};

/**
 * Resolve schema defaults, user JSON, environment bindings, and flags.
 *
 * @example
 * ```ts
 * const result = await resolveUserConfig('myapp', schema, {
 *   flags: { endpoint: process.argv[2] },
 * });
 * ```
 */
export const resolveUserConfig = async <T extends z.ZodType>(
  appName: string,
  schema: T,
  options?: ResolveUserConfigOptions
): Promise<Result<z.infer<T>, TrailsError>> => {
  let path: string | undefined;
  try {
    path = userConfigPath(appName, options);
    const configHome = dirname(dirname(path));
    await assertNoSymlinks(path, configHome, { leafMayBeFile: true });
    let userConfig: Record<string, unknown> | undefined;
    try {
      userConfig = parseConfigObject(await readFile(path, 'utf8'), path);
    } catch (error) {
      if (!isMissingPathError(error)) {
        throw error;
      }
    }

    const resolved = deriveConfig({
      base: options?.defaults,
      env: options?.env ?? process.env,
      flags: options?.flags,
      localOverrides: userConfig,
      schema,
    });
    return resolved.isErr()
      ? Result.err(userConfigFailure(resolved.error, path, 'read'))
      : Result.ok(resolved.value);
  } catch (error) {
    return Result.err(userConfigFailure(error, path, 'read'));
  }
};

/**
 * Atomically persist JSON user config with owner-only file permissions.
 *
 * @example
 * ```ts
 * await writeUserConfig('myapp', { endpoint: 'https://example.com' });
 * ```
 */
export const writeUserConfig = async (
  appName: string,
  value: Readonly<Record<string, unknown>>,
  options?: UserConfigPathOptions
): Promise<Result<string, TrailsError>> => {
  let path: string | undefined;
  let temporaryPath: string | undefined;
  try {
    path = userConfigPath(appName, options);
    const serialized = serializeConfigObject(value, path);
    const directory = dirname(path);
    const configHome = dirname(directory);
    await assertNoSymlinks(directory, configHome);
    await ensureDirectories(directory, configHome);
    await assertNoSymlinks(path, configHome, { leafMayBeFile: true });

    temporaryPath = join(directory, `.config.json.${randomUUID()}.tmp`);
    const file = await open(temporaryPath, 'wx', 0o600);
    try {
      await file.writeFile(`${serialized}\n`, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }

    await assertNoSymlinks(path, configHome, { leafMayBeFile: true });
    await rename(temporaryPath, path);
    temporaryPath = undefined;
    return Result.ok(path);
  } catch (error) {
    return Result.err(userConfigFailure(error, path, 'write'));
  } finally {
    if (temporaryPath !== undefined) {
      await rm(temporaryPath, { force: true }).catch(() => false);
    }
  }
};
