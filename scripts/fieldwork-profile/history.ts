import { createHash } from 'node:crypto';
import { isPlainObject } from '@ontrails/core';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { isLocalTarball } from './plan.ts';
import type { ProfilePlan } from './plan.ts';
import { runCommand } from './run-command.ts';

interface FileChange {
  /** `null` when the file did not exist. */
  readonly after: string | null;
  readonly before: string | null;
  readonly file: string;
}

interface HistoryEntry {
  readonly files: readonly FileChange[];
  readonly next: string;
  readonly previous: string;
}

const LOCKFILE = 'bun.lock';

const readText = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, 'utf8') : null;

const writeText = (path: string, text: string | null): void => {
  if (text === null) {
    rmSync(path, { force: true });
  } else {
    writeFileSync(path, text);
  }
};

const historyFile = (cacheRoot: string, root: string): string =>
  join(
    cacheRoot,
    'history',
    `${createHash('sha256').update(root).digest('hex').slice(0, 16)}.json`
  );

const readHistory = (path: string): readonly HistoryEntry[] =>
  existsSync(path)
    ? (JSON.parse(readFileSync(path, 'utf8')) as readonly HistoryEntry[])
    : [];

const writeHistory = (path: string, entries: readonly HistoryEntry[]): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(entries, null, 2)}\n`);
};

/** Runs `bun install` in the repository. Throws when it fails. */
export type Install = (root: string) => void;

const bunInstall: Install = (root) => {
  runCommand(['bun', 'install'], root);
};

interface Target {
  readonly cacheRoot: string;
  readonly install?: Install | undefined;
  readonly root: string;
}

/**
 * Write a plan and run `bun install`. The previous manifests and lockfile go into
 * the history first, so a failed install can still be rolled back.
 */
export const applyPlan = (
  plan: ProfilePlan,
  { cacheRoot, install = bunInstall, root }: Target
): void => {
  const stale = plan.files.find(
    ({ before, file }) => readText(join(root, file)) !== before
  );
  if (stale) {
    throw new Error(
      `${stale.file} changed while the plan was made. Run again.`
    );
  }
  const path = historyFile(cacheRoot, root);
  const earlier = readHistory(path);
  const lockfile = join(root, LOCKFILE);
  const lockBefore = readText(lockfile);
  const record = (): void => {
    const lock = {
      after: readText(lockfile),
      before: lockBefore,
      file: LOCKFILE,
    };
    const { files, next, previous } = plan;
    writeHistory(path, [
      ...earlier,
      { files: [...files, lock], next, previous },
    ]);
  };
  record();
  for (const { after, file } of plan.files) {
    writeText(join(root, file), after);
  }
  try {
    install(root);
  } finally {
    record();
  }
};

/** The profile that a restore would return to, or `undefined` without history. */
export const lastProfileChange = ({
  cacheRoot,
  root,
}: Target): HistoryEntry | undefined =>
  readHistory(historyFile(cacheRoot, root)).at(-1);

/**
 * The override that a local profile replaced for this package, or `undefined` when
 * there was none. The newest record that shows something else than a tarball wins.
 */
export const displacedOverride = (
  { cacheRoot, root }: Target,
  name: string
): string | undefined => {
  for (const { files } of readHistory(
    historyFile(cacheRoot, root)
  ).toReversed()) {
    const before = files.find(({ file }) => file === 'package.json')?.before;
    const manifest: unknown = before ? JSON.parse(before) : undefined;
    if (!isPlainObject(manifest)) {
      continue;
    }
    const { overrides } = manifest;
    const value = isPlainObject(overrides) ? overrides[name] : undefined;
    if (!isLocalTarball(value)) {
      return typeof value === 'string' ? value : undefined;
    }
  }
  return undefined;
};

/** Put back the files that the last applied profile changed, then install. */
export const restoreLast = ({
  cacheRoot,
  install = bunInstall,
  root,
}: Target): void => {
  const path = historyFile(cacheRoot, root);
  const entries = readHistory(path);
  const entry = entries.at(-1);
  if (!entry) {
    throw new Error(`No applied profile is recorded for ${root}.`);
  }
  const edited = entry.files.filter(({ after, before, file }) => {
    const current = readText(join(root, file));
    return current !== after && current !== before;
  });
  if (edited.length > 0) {
    throw new Error(
      `Changed since the profile was applied: ${edited.map(({ file }) => file).join(', ')}. Restoring would lose those edits. Use the \`published\` profile instead. It removes only the local overrides, and \`--version\` moves the declared versions back.`
    );
  }
  for (const { before, file } of entry.files) {
    writeText(join(root, file), before);
  }
  install(root);
  // The install may write a lockfile that was not there, or rewrite the old one.
  const lock = entry.files.find(({ file }) => file === LOCKFILE);
  if (lock) {
    writeText(join(root, LOCKFILE), lock.before);
  }
  writeHistory(path, entries.slice(0, -1));
};
