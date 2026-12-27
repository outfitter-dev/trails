import {
  isInsideWorkspace,
  isPlainObject,
  listWorkspacePackages,
  listWorkspacePatterns,
} from '@ontrails/core';
import { readFileSync, realpathSync } from 'node:fs';
import { join, relative } from 'node:path';

type Declarations = Record<string, unknown>;

/** One `package.json` of the target repository. Plans edit `manifest` in memory. */
export interface ConsumerManifest {
  readonly before: string;
  /** Path from the repository root. */
  readonly file: string;
  readonly manifest: Record<string, unknown>;
}

/** The target repository: its manifests, root first, and its own package names. */
export interface Consumer {
  readonly localNames: ReadonlySet<string>;
  readonly manifests: readonly [ConsumerManifest, ...ConsumerManifest[]];
  readonly root: string;
}

const readManifest = (root: string, path: string): ConsumerManifest => {
  const before = readFileSync(path, 'utf8');
  const manifest: unknown = JSON.parse(before);
  if (!isPlainObject(manifest)) {
    throw new Error(`${path} must contain a JSON object.`);
  }
  return { before, file: relative(root, path), manifest };
};

export const readConsumer = (path: string): Consumer => {
  const root = realpathSync(path);
  const rootManifest = readManifest(root, join(root, 'package.json'));
  const unsupported = listWorkspacePatterns(rootManifest.manifest).find(
    (pattern) => /[*?[\]{}!]/u.test(pattern.replace(/\/\*$/u, ''))
  );
  if (unsupported) {
    throw new Error(
      `The workspace pattern \`${unsupported}\` is not supported, so some packages would be missed. Only paths and patterns such as \`packages/*\` are.`
    );
  }
  const workspaces = listWorkspacePackages(root);
  const outside = workspaces.find(
    ({ packageRoot }) =>
      packageRoot !== root && !isInsideWorkspace(packageRoot, root)
  );
  if (outside) {
    throw new Error(
      `Workspace ${String(outside.manifest.name)} is outside ${root}. A linked checkout wins over any profile, so remove it from \`workspaces\` first.`
    );
  }
  const members = workspaces.filter(({ packageRoot }) => packageRoot !== root);
  return {
    localNames: new Set(members.map(({ manifest }) => String(manifest.name))),
    manifests: [
      rootManifest,
      ...members.map(({ packageJsonPath }) =>
        readManifest(root, packageJsonPath)
      ),
    ],
    root,
  };
};

/** Packages that the repository names as peers. Bun installs those too. */
export const peerNames = ({ manifests }: Consumer): readonly string[] =>
  manifests.flatMap(({ manifest: { peerDependencies } }) =>
    isPlainObject(peerDependencies) ? Object.keys(peerDependencies) : []
  );

const INSTALL_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
] as const;

/**
 * Every map in the repository that asks for a package version. Peer ranges state
 * what a package accepts, not what to install, so they are not included.
 */
export const installDeclarations = ({
  manifests: [rootManifest, ...members],
}: Consumer): readonly {
  readonly declarations: Declarations;
  readonly field: string;
  readonly file: string;
}[] => {
  const { workspaces } = rootManifest.manifest;
  const catalogOwners = [
    { owner: rootManifest.manifest, prefix: '' },
    ...(isPlainObject(workspaces)
      ? [{ owner: workspaces, prefix: 'workspaces.' }]
      : []),
  ];
  const catalogs = catalogOwners.flatMap(({ owner, prefix }) => {
    const { catalog, catalogs: named } = owner;
    return [
      { declarations: catalog, field: `${prefix}catalog` },
      ...(isPlainObject(named)
        ? Object.entries(named).map(([name, declarations]) => ({
            declarations,
            field: `${prefix}catalogs.${name}`,
          }))
        : []),
    ].map((entry) => ({ ...entry, file: rootManifest.file }));
  });
  const dependencies = [rootManifest, ...members].flatMap(
    ({ file, manifest }) =>
      INSTALL_FIELDS.map((field) => ({
        declarations: manifest[field],
        field,
        file,
      }))
  );
  return [...dependencies, ...catalogs].flatMap(
    ({ declarations, field, file }) =>
      isPlainObject(declarations) ? [{ declarations, field, file }] : []
  );
};
