import {
  isInsideWorkspace,
  isPlainObject,
  listWorkspacePackages,
} from '@ontrails/core';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, relative } from 'node:path';

import { runCommand } from './run-command.ts';

/** One public `@ontrails/*` package packed from a Trails checkout. */
export interface PackedPackage {
  /** First-party packages that installing this one also installs. */
  readonly dependencies: readonly string[];
  readonly name: string;
  readonly tarball: string;
}

/** Every public package of one Trails commit or working tree, packed. */
export interface PackedCheckout {
  readonly directory: string;
  readonly key: string;
  readonly packages: ReadonlyMap<string, PackedPackage>;
}

const INDEX_FILE = 'packages.json';

/** Git arguments that leave this command's own files out, if the cache is in the checkout. */
const sourcePaths = (checkout: string, cacheRoot: string): readonly string[] =>
  isInsideWorkspace(cacheRoot, checkout)
    ? [
        '--',
        '.',
        ...['history', 'packs', 'staging-*'].map(
          (name) =>
            `:(exclude)${join(relative(checkout, cacheRoot), name).replaceAll('\\', '/')}`
        ),
      ]
    : [];

const hashWorkingTree = (
  checkout: string,
  paths: readonly string[]
): string => {
  const hash = createHash('sha256');
  hash.update(
    runCommand(['git', 'diff', 'HEAD', '--binary', ...paths], checkout)
  );
  const untracked = runCommand(
    ['git', 'ls-files', '--others', '--exclude-standard', '-z', ...paths],
    checkout
  );
  for (const file of untracked.split('\0').filter(Boolean)) {
    const path = join(checkout, file);
    hash.update(`\0${file}\0`);
    // A nested repository is listed as a directory, so only its name counts.
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) {
      hash.update(readlinkSync(path));
    } else if (stat.isFile()) {
      hash.update(readFileSync(path));
    }
  }
  return hash.digest('hex').slice(0, 12);
};

const resolveSource = (
  checkout: string,
  ref: string | undefined,
  cacheRoot: string
): { readonly commit: string; readonly dirtyKey?: string } => {
  const commit = runCommand(
    [
      'git',
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${ref ?? 'HEAD'}^{commit}`,
    ],
    checkout
  );
  const paths = sourcePaths(checkout, cacheRoot);
  const dirty =
    ref === undefined &&
    runCommand(['git', 'status', '--porcelain', ...paths], checkout) !== '';
  return dirty
    ? { commit, dirtyKey: hashWorkingTree(checkout, paths) }
    : { commit };
};

const firstPartyDependencies = (
  manifest: Readonly<Record<string, unknown>>
): readonly string[] =>
  ['dependencies', 'optionalDependencies', 'peerDependencies'].flatMap(
    (field) => {
      const declared = manifest[field];
      return isPlainObject(declared)
        ? Object.keys(declared).filter((name) => name.startsWith('@ontrails/'))
        : [];
    }
  );

/** Pack every public package of `sourceRoot` into `destination` and write the index. */
const packSource = (sourceRoot: string, destination: string): void => {
  const index: PackedPackage[] = [];
  for (const { manifest, packageRoot } of listWorkspacePackages<
    Record<string, unknown>
  >(sourceRoot)) {
    const { name } = manifest;
    if (
      manifest['private'] === true ||
      typeof name !== 'string' ||
      !name.startsWith('@ontrails/')
    ) {
      continue;
    }
    const output = runCommand(
      ['bun', 'pm', 'pack', '--destination', destination, '--quiet'],
      packageRoot
    );
    const tarball = basename(output.split('\n').at(-1) ?? '');
    if (!tarball.endsWith('.tgz') || !existsSync(join(destination, tarball))) {
      throw new Error(`\`bun pm pack\` did not write a tarball for ${name}.`);
    }
    index.push({
      dependencies: firstPartyDependencies(manifest),
      name,
      tarball,
    });
  }
  if (index.length === 0) {
    throw new Error(`Found no public @ontrails packages in ${sourceRoot}.`);
  }
  writeFileSync(
    join(destination, INDEX_FILE),
    `${JSON.stringify(index, null, 2)}\n`
  );
};

const packInto = (
  checkout: string,
  commit: string | undefined,
  destination: string,
  staging: string
): void => {
  const packed = join(staging, 'packed');
  mkdirSync(packed);
  if (commit === undefined) {
    packSource(checkout, packed);
  } else {
    // An export of the commit needs no worktree, so the checkout stays as it is.
    const archive = join(staging, 'source.tar');
    const source = join(staging, 'source');
    mkdirSync(source);
    runCommand(['git', 'archive', '--output', archive, commit], checkout);
    runCommand(['tar', '-xf', archive, '-C', source], staging);
    packSource(source, packed);
  }
  try {
    renameSync(packed, destination);
  } catch (error) {
    // Another run may have packed the same commit first.
    if (!existsSync(join(destination, INDEX_FILE))) {
      throw error;
    }
  }
};

/**
 * Pack the public packages of a Trails checkout, or reuse an earlier pack of the
 * same content. The cache key is the commit, plus a hash of the uncommitted
 * changes when there are any and no `ref` is given.
 */
export const packCheckout = ({
  cacheRoot,
  checkout,
  ref,
}: {
  readonly cacheRoot: string;
  readonly checkout: string;
  readonly ref?: string | undefined;
}): PackedCheckout => {
  const { commit, dirtyKey } = resolveSource(checkout, ref, cacheRoot);
  const short = commit.slice(0, 12);
  const key = dirtyKey ? `${short}-dirty-${dirtyKey}` : short;
  const packs = join(cacheRoot, 'packs');
  const destination = join(packs, key);

  if (!existsSync(join(destination, INDEX_FILE))) {
    mkdirSync(packs, { recursive: true });
    const staging = mkdtempSync(join(cacheRoot, 'staging-'));
    try {
      packInto(checkout, dirtyKey ? undefined : commit, destination, staging);
    } finally {
      rmSync(staging, { force: true, recursive: true });
    }
  }

  const index = JSON.parse(
    readFileSync(join(destination, INDEX_FILE), 'utf8')
  ) as readonly PackedPackage[];
  return {
    directory: destination,
    key,
    packages: new Map(
      index.map((entry) => [
        entry.name,
        { ...entry, tarball: join(destination, entry.tarball) },
      ])
    ),
  };
};

/** The packages reachable from `roots`, or the names that the checkout does not have. */
export const packageClosure = (
  { packages }: PackedCheckout,
  roots: Iterable<string>
): {
  readonly missing: readonly string[];
  readonly names: readonly string[];
} => {
  const names = new Set<string>();
  const missing = new Set<string>();
  const queue = [...roots];
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    const entry = packages.get(name);
    if (!entry) {
      missing.add(name);
    } else if (!names.has(name)) {
      names.add(name);
      queue.push(...entry.dependencies);
    }
  }
  return { missing: [...missing].toSorted(), names: [...names].toSorted() };
};
