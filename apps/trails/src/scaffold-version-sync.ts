/**
 * Scaffold dependency version derivation for the `create.versions` trail.
 *
 * Generates or validates `apps/trails/src/scaffold-versions.generated.ts`
 * from the root `package.json` catalog and devDependencies, and validates
 * that generated `@ontrails/*` package pins track the `@ontrails/trails`
 * version exactly.
 */

import { resolve } from 'node:path';

import {
  ontrailsPackageRange as appOntrailsPackageRange,
  trailsPackageVersion as appTrailsPackageVersion,
} from './versions.js';

interface RootPackageJson {
  readonly catalog?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
}

export interface OntrailsPackagePinState {
  readonly ontrailsPackageRange?: string;
  readonly trailsPackageVersion?: string;
}

/** Where the generated file lives, relative to the workspace root. */
export const scaffoldVersionsPath =
  'apps/trails/src/scaffold-versions.generated.ts';

export interface ScaffoldVersionsFile {
  readonly content: string;
  /** Relative to the workspace root. */
  readonly path: string;
}

export const diagnoseOntrailsPackagePin = ({
  ontrailsPackageRange,
  trailsPackageVersion,
}: OntrailsPackagePinState): string | undefined => {
  if (
    typeof ontrailsPackageRange !== 'string' ||
    typeof trailsPackageVersion !== 'string'
  ) {
    return (
      'create.versions: apps/trails/src/versions.ts must export ' +
      '`ontrailsPackageRange` and `trailsPackageVersion`.'
    );
  }
  if (ontrailsPackageRange !== trailsPackageVersion) {
    return (
      'create.versions: scaffolded @ontrails/* packages must be exact ' +
      `pins for @ontrails/trails (${trailsPackageVersion}); got ` +
      `${ontrailsPackageRange}.`
    );
  }
  return undefined;
};

const requireValue = (
  value: string | undefined,
  label: string,
  source: string,
  rootPackageJsonPath: string
): string => {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(
      `create.versions: missing "${label}" under ${source} in ${rootPackageJsonPath}`
    );
  }
  return value;
};

const loadScaffoldVersions = async (
  rootPackageJsonPath: string
): Promise<Record<string, string> & Readonly<Record<string, string>>> => {
  const rootPkg = (await Bun.file(
    rootPackageJsonPath
  ).json()) as RootPackageJson;
  const catalog = rootPkg.catalog ?? {};
  const devDeps = rootPkg.devDependencies ?? {};

  return {
    bunTypes: requireValue(
      devDeps['@types/bun'],
      '@types/bun',
      'devDependencies',
      rootPackageJsonPath
    ),
    commander: requireValue(
      catalog['commander'],
      'commander',
      'catalog',
      rootPackageJsonPath
    ),
    lefthook: requireValue(
      devDeps['lefthook'],
      'lefthook',
      'devDependencies',
      rootPackageJsonPath
    ),
    nodeTypes: requireValue(
      devDeps['@types/node'],
      '@types/node',
      'devDependencies',
      rootPackageJsonPath
    ),
    oxfmt: requireValue(
      devDeps['oxfmt'],
      'oxfmt',
      'devDependencies',
      rootPackageJsonPath
    ),
    oxlint: requireValue(
      devDeps['oxlint'],
      'oxlint',
      'devDependencies',
      rootPackageJsonPath
    ),
    typescript: requireValue(
      devDeps['typescript'],
      'typescript',
      'devDependencies',
      rootPackageJsonPath
    ),
    ultracite: requireValue(
      devDeps['ultracite'],
      'ultracite',
      'devDependencies',
      rootPackageJsonPath
    ),
    zod: requireValue(catalog['zod'], 'zod', 'catalog', rootPackageJsonPath),
  };
};

type VersionHistory = Readonly<Record<string, readonly string[]>>;

const PRIOR_VERSIONS_EXPORT = 'export const priorScaffoldDependencyVersions';

/** Read the versions a generated file already holds. */
const parseGeneratedFile = (
  source: string
): {
  readonly current: Readonly<Record<string, string>>;
  readonly prior: VersionHistory;
} => {
  const [currentBlock = '', priorBlock = ''] = source.split(
    PRIOR_VERSIONS_EXPORT
  );
  return {
    current: Object.fromEntries(
      [...currentBlock.matchAll(/^ {2}(\w+): '([^']+)',$/gmu)].map(
        ([, key = '', version = '']) => [key, version]
      )
    ),
    prior: Object.fromEntries(
      [...priorBlock.matchAll(/^ {2}(\w+): \[([^\]]*)\],$/gmu)].map(
        ([, key = '', list = '']) => [
          key,
          [...list.matchAll(/'([^']+)'/gu)].map(([, version = '']) => version),
        ]
      )
    ),
  };
};

/**
 * Keep every version an earlier scaffold wrote, so `trails create` can tell a
 * value it generated from one the app's author chose.
 */
const recordPriorVersions = (
  versions: Readonly<Record<string, string>>,
  existingSource: string | undefined
): VersionHistory => {
  const { current, prior } = parseGeneratedFile(existingSource ?? '');
  return Object.fromEntries(
    Object.entries(versions).flatMap(([key, version]) => {
      const replaced = current[key];
      const history = new Set([
        ...(prior[key] ?? []),
        ...(replaced === undefined ? [] : [replaced]),
      ]);
      history.delete(version);
      return history.size === 0 ? [] : [[key, [...history]] as const];
    })
  );
};

const renderVersionList = (key: string, list: readonly string[]): string => {
  const quoted = list.map((version) => `'${version}'`);
  const line = `  ${key}: [${quoted.join(', ')}],`;
  return line.length <= 80
    ? line
    : [`  ${key}: [`, ...quoted.map((entry) => `    ${entry},`), '  ],'].join(
        '\n'
      );
};

const renderGeneratedFile = (
  versions: Readonly<Record<string, string>>,
  prior: VersionHistory
): string => {
  const keys = Object.keys(versions).toSorted();
  const priorLines = keys.flatMap((key) => {
    const list = prior[key];
    return list === undefined ? [] : [renderVersionList(key, list)];
  });
  return [
    '// GENERATED FILE — do not edit by hand. Run `bun run scaffold-versions:sync` to regenerate.',
    '',
    'export const scaffoldDependencyVersions = {',
    ...keys.map((key) => `  ${key}: '${versions[key]}',`),
    '} as const;',
    '',
    'type VersionHistory = Readonly<Record<string, readonly string[]>>;',
    '',
    '/** Versions that earlier scaffolds wrote. */',
    ...(priorLines.length === 0
      ? [`${PRIOR_VERSIONS_EXPORT}: VersionHistory = {};`]
      : [`${PRIOR_VERSIONS_EXPORT}: VersionHistory = {`, ...priorLines, '};']),
    '',
  ].join('\n');
};

/**
 * Derive the generated file from the workspace manifest, without writing it.
 *
 * `existingSource` is the generated file as it stands. A version that changes
 * moves from there into the list of prior versions.
 */
export const deriveScaffoldVersionsFile = async (
  rootDir: string,
  existingSource?: string
): Promise<ScaffoldVersionsFile> => {
  // Normally quiet because versions.ts derives both exports from one source;
  // this trips only if future/manual drift breaks that invariant.
  const diagnostic = diagnoseOntrailsPackagePin({
    ontrailsPackageRange: appOntrailsPackageRange,
    trailsPackageVersion: appTrailsPackageVersion,
  });
  if (diagnostic !== undefined) {
    throw new Error(diagnostic);
  }

  const versions = await loadScaffoldVersions(resolve(rootDir, 'package.json'));
  return {
    content: renderGeneratedFile(
      versions,
      recordPriorVersions(versions, existingSource)
    ),
    path: scaffoldVersionsPath,
  };
};
