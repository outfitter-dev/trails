/**
 * `add.surface` trail -- Add a surface to an existing project.
 *
 * Generates surface entry points and updates package.json dependencies.
 */

import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';

import { isPlainObject, Result, trail, ValidationError } from '@ontrails/core';
import ts from 'typescript';
import { z } from 'zod';

import { createProjectFilesHost } from '../project-files-host.js';
import type { ProjectFilesHost } from '../project-files-host.js';
import { projectFiles } from '../project-files.js';
import type {
  ProjectFileChanges,
  ProjectFilesCommit,
  ProjectFiles,
} from '../project-files.js';
import { projectPathExists } from '../project-writes.js';
import { compareSemver, parseSemver } from '../release/semver.js';
import { ontrailsPackageRange } from '../versions.js';
import { findTopoPath } from './project.js';
import {
  parsePackageJson,
  stringifyScaffoldPackageJson,
} from './scaffold-json.js';
import { generateTuiEntry, resolveTuiAdapter } from './tui-adapter-scaffold.js';
import type { TuiAdapterChoice } from './tui-adapter-scaffold.js';

type Surface = 'cli' | 'http' | 'mcp' | 'tui';
type SurfaceEntryRoot = 'bin' | 'src';

/** The project a surface is added to, as the current run sees it. */
interface SurfaceProject {
  readonly changes: ProjectFileChanges;
  readonly cwd: string;
  readonly host: ProjectFilesHost;
}

const openSurfaceProject = (
  files: ProjectFiles,
  cwd: string
): Result<SurfaceProject, Error> => {
  const changes = files.open(cwd);
  return changes.isErr()
    ? changes
    : Result.ok({
        changes: changes.value,
        cwd,
        host: createProjectFilesHost(files),
      });
};

/** Whether anything, staged or on disk, already uses a path. */
const isPathTaken = (
  { changes, cwd }: SurfaceProject,
  path: string
): Result<boolean, Error> => {
  const content = changes.read(path);
  return content.isOk() && content.value !== undefined
    ? Result.ok(true)
    : projectPathExists(cwd, path);
};

interface FileSystemEntries {
  readonly directories: string[];
  readonly files: string[];
}

type MatchTypeScriptFiles = (
  path: string,
  extensions: readonly string[] | undefined,
  excludes: readonly string[] | undefined,
  includes: readonly string[] | undefined,
  useCaseSensitiveFileNames: boolean,
  currentDirectory: string,
  depth: number | undefined,
  getFileSystemEntries: (path: string) => FileSystemEntries,
  realpath: (path: string) => string
) => string[];

const auditedTypeScriptVersion = '5.9.3';
const auditedMatchFilesArity = 9;

/**
 * TypeScript's public config host trusts readDirectory results without matching
 * virtual paths again. Keep this pinned runtime seam private so TypeScript still
 * owns prospective include/exclude/files semantics instead of Trails parsing globs.
 */
const matchTypeScriptFiles = (
  ts as typeof ts & { readonly matchFiles?: MatchTypeScriptFiles }
).matchFiles;

const readAuditedTypeScriptMatcher = (): Result<
  MatchTypeScriptFiles,
  Error
> => {
  if (ts.version !== auditedTypeScriptVersion) {
    return Result.err(
      new ValidationError(
        'TypeScript runtime is not audited for prospective surface matching.',
        {
          context: {
            actualVersion: ts.version,
            expectedVersion: auditedTypeScriptVersion,
            reason: 'typescript-prospective-matcher-version-mismatch',
          },
        }
      )
    );
  }
  if (typeof matchTypeScriptFiles !== 'function') {
    return Result.err(
      new ValidationError(
        'Pinned TypeScript runtime cannot match prospective surface entry paths.',
        {
          context: {
            reason: 'typescript-prospective-matcher-unavailable',
          },
        }
      )
    );
  }
  if (matchTypeScriptFiles.length !== auditedMatchFilesArity) {
    return Result.err(
      new ValidationError(
        'Pinned TypeScript runtime has an incompatible prospective surface matcher.',
        {
          context: {
            actualArity: matchTypeScriptFiles.length,
            expectedArity: auditedMatchFilesArity,
            reason: 'typescript-prospective-matcher-incompatible',
          },
        }
      )
    );
  }
  return Result.ok(matchTypeScriptFiles);
};

const generateCliEntry = (appImportPath: string): string =>
  `import { devPermitPreset, permitPreset } from '@ontrails/cli';
import { surface } from '@ontrails/commander';
import { resolveTrailsOverlays } from '@ontrails/core';

import * as appModule from '${appImportPath}';

const { app } = appModule;
const overlays = resolveTrailsOverlays(appModule, '${appImportPath}');

await surface(app, {
  overlays,
  presets: [permitPreset(), devPermitPreset()],
});
`;

const generateMcpEntry = (appImportPath: string): string =>
  `import { resolveTrailsOverlays } from '@ontrails/core';
import { surface } from '@ontrails/mcp';

import * as appModule from '${appImportPath}';

const { app } = appModule;
const overlays = resolveTrailsOverlays(appModule, '${appImportPath}');

await surface(app, { overlays });
`;

const generateHttpEntry = (appImportPath: string): string =>
  `import { surface } from '@ontrails/hono';

import { app } from '${appImportPath}';

await surface(app, { port: 3000 });
`;

const surfaceEntryNames = {
  cli: 'cli.ts',
  http: 'http.ts',
  mcp: 'mcp.ts',
  tui: 'tui.ts',
} satisfies Record<Surface, string>;

const surfaceEntryRoots = [
  'bin',
  'src',
] as const satisfies readonly SurfaceEntryRoot[];

const surfaceDependencies = {
  cli: ['@ontrails/cli', '@ontrails/commander'],
  http: ['@ontrails/hono', '@ontrails/http'],
  mcp: ['@ontrails/mcp'],
  tui: ['@ontrails/tui'],
} satisfies Record<Surface, readonly string[]>;

const CORE_PACKAGE_NAME = '@ontrails/core';
const SURFACES_REQUIRING_CORE_RESOLVER = new Set<Surface>([
  'cli',
  'mcp',
  'tui',
]);

/** Resolve the entry file for a surface. */
const getEntryFile = (surface: Surface, entryRoot: SurfaceEntryRoot): string =>
  `${entryRoot}/${surfaceEntryNames[surface]}`;

interface ConfiguredTypeScriptLayout {
  readonly incompatibilities: ReadonlyMap<
    SurfaceEntryRoot,
    readonly TypeScriptSyntaxIncompatibility[]
  >;
  readonly rootDir: string | null;
  readonly supportedEntryRoots: ReadonlySet<SurfaceEntryRoot>;
}

interface TypeScriptSyntaxIncompatibility {
  readonly code: number;
  readonly configPath: string;
  readonly message: string;
}

const canonicalLintEntryRoots = new Map<string, ReadonlySet<SurfaceEntryRoot>>([
  ['oxlint ./bin', new Set(['bin'])],
  ['oxlint ./src', new Set(['src'])],
  ['oxlint ./src ./bin', new Set(['bin', 'src'])],
]);

/**
 * Recognize a lint command the scaffolder owns, including the narrower entry
 * scopes earlier generations produced.
 */
export const isCanonicalLintCommand = (command: string): boolean =>
  canonicalLintEntryRoots.has(command);

const normalizeForComparison = (path: string): string =>
  ts.sys.useCaseSensitiveFileNames
    ? resolve(path)
    : resolve(path).toLowerCase();

const isWithinDirectory = (directory: string, path: string): boolean => {
  const pathFromDirectory = relative(directory, path);
  return (
    pathFromDirectory === '' ||
    (!pathFromDirectory.startsWith('..') && !isAbsolute(pathFromDirectory))
  );
};

const createProspectiveFileSystemEntries =
  (candidatePaths: readonly string[]): ((path: string) => FileSystemEntries) =>
  (path) => {
    const directory = resolve(path);
    const directories = new Set<string>();
    const files = new Set<string>();

    for (const candidatePath of candidatePaths) {
      const pathFromDirectory = relative(directory, candidatePath);
      if (
        pathFromDirectory === '' ||
        pathFromDirectory.startsWith('..') ||
        isAbsolute(pathFromDirectory)
      ) {
        continue;
      }
      const [entry, ...remaining] = pathFromDirectory.split(/[\\/]/u);
      if (entry === undefined) {
        continue;
      }
      if (remaining.length === 0) {
        files.add(entry);
      } else {
        directories.add(entry);
      }
    }

    return { directories: [...directories], files: [...files] };
  };

interface TypeScriptCoverageContext {
  readonly candidatePaths: ReadonlyMap<SurfaceEntryRoot, string>;
  readonly cwd: string;
  readonly host: ProjectFilesHost;
  readonly incompatibilities: Map<
    SurfaceEntryRoot,
    TypeScriptSyntaxIncompatibility[]
  >;
  readonly matcher: MatchTypeScriptFiles;
  readonly prospectiveEntries: (path: string) => FileSystemEntries;
  readonly supportedEntryRoots: Set<SurfaceEntryRoot>;
  readonly visitedConfigPaths: Set<string>;
}

const generatedSurfaceSyntaxDiagnosticCodes = new Set([1309, 1378]);

/**
 * Ask TypeScript whether the project's settings allow top-level `await` in a
 * generated entry. The answer depends on settings and module format alone, so
 * library and `@types` files stay unread; parsing them takes over a second.
 */
const readGeneratedSurfaceSyntaxDiagnostic = (
  candidatePath: string,
  { host: files }: TypeScriptCoverageContext,
  { lib: _lib, ...configuredOptions }: ts.CompilerOptions
): ts.Diagnostic | undefined => {
  const options: ts.CompilerOptions = {
    ...configuredOptions,
    noEmit: true,
    noLib: true,
    types: [],
  };
  const source = 'export {};\nawait 0;\n';
  const normalizedCandidatePath = normalizeForComparison(candidatePath);
  const host = ts.createCompilerHost(options);
  const readSourceFile = host.getSourceFile.bind(host);
  const { fileExists, readFile } = files;
  host.fileExists = (path) =>
    normalizeForComparison(path) === normalizedCandidatePath ||
    fileExists(path);
  host.readFile = (path) =>
    normalizeForComparison(path) === normalizedCandidatePath
      ? source
      : readFile(path);
  host.getSourceFile = (path, languageVersion, onError, shouldCreate) =>
    normalizeForComparison(path) === normalizedCandidatePath
      ? ts.createSourceFile(path, source, languageVersion, true)
      : readSourceFile(path, languageVersion, onError, shouldCreate);
  const program = ts.createProgram({
    host,
    options,
    rootNames: [candidatePath],
  });
  return ts
    .getPreEmitDiagnostics(program)
    .find((diagnostic) =>
      generatedSurfaceSyntaxDiagnosticCodes.has(diagnostic.code)
    );
};

const collectTypeScriptConfigCoverage = (
  configPath: string,
  context: TypeScriptCoverageContext
): Result<string | null, Error> => {
  const normalizedConfigPath = normalizeForComparison(configPath);
  if (context.visitedConfigPaths.has(normalizedConfigPath)) {
    return Result.ok(null);
  }
  context.visitedConfigPaths.add(normalizedConfigPath);

  const read = ts.readConfigFile(configPath, context.host.readFile);
  if (read.error !== undefined) {
    return Result.err(
      new ValidationError(
        `Unable to read TypeScript config before choosing a surface entry root: ${ts.flattenDiagnosticMessageText(read.error.messageText, '\n')}`,
        { context: { configPath } }
      )
    );
  }
  const parsed = ts.parseJsonConfigFileContent(
    read.config,
    {
      ...ts.sys,
      ...context.host,
      readDirectory: (rootDir, extensions, excludes, includes, depth) => [
        ...ts.sys.readDirectory(rootDir, extensions, excludes, includes, depth),
        ...context.matcher(
          rootDir,
          extensions,
          excludes,
          includes,
          ts.sys.useCaseSensitiveFileNames,
          context.cwd,
          depth,
          context.prospectiveEntries,
          resolve
        ),
      ],
    },
    dirname(configPath),
    undefined,
    configPath
  );
  const [error] = parsed.errors;
  if (error !== undefined) {
    return Result.err(
      new ValidationError(
        `Unable to resolve TypeScript config before choosing a surface entry root: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`,
        { context: { configPath } }
      )
    );
  }

  const rootDir = parsed.options.rootDir ?? null;
  const configuredFiles = new Set(parsed.fileNames.map(normalizeForComparison));
  for (const [entryRoot, candidatePath] of context.candidatePaths) {
    if (
      configuredFiles.has(normalizeForComparison(candidatePath)) &&
      (rootDir === null || isWithinDirectory(rootDir, candidatePath))
    ) {
      context.supportedEntryRoots.add(entryRoot);
      const diagnostic = readGeneratedSurfaceSyntaxDiagnostic(
        candidatePath,
        context,
        parsed.options
      );
      if (diagnostic !== undefined) {
        const incompatibilities =
          context.incompatibilities.get(entryRoot) ?? [];
        incompatibilities.push({
          code: diagnostic.code,
          configPath,
          message: ts.flattenDiagnosticMessageText(
            diagnostic.messageText,
            '\n'
          ),
        });
        context.incompatibilities.set(entryRoot, incompatibilities);
      }
    }
  }

  for (const reference of parsed.projectReferences ?? []) {
    const referenced = collectTypeScriptConfigCoverage(
      ts.resolveProjectReferencePath(reference),
      context
    );
    if (referenced.isErr()) {
      return referenced;
    }
  }

  return Result.ok(rootDir);
};

const readConfiguredTypeScriptLayout = (
  { cwd, host }: SurfaceProject,
  surface: Surface
): Result<ConfiguredTypeScriptLayout | null, Error> => {
  const configPath = ts.findConfigFile(cwd, host.fileExists);
  if (configPath === undefined) {
    return Result.ok(null);
  }
  const matcher = readAuditedTypeScriptMatcher();
  if (matcher.isErr()) {
    return matcher;
  }
  const candidatePaths = new Map<SurfaceEntryRoot, string>([
    ['bin', resolve(cwd, getEntryFile(surface, 'bin'))],
    ['src', resolve(cwd, getEntryFile(surface, 'src'))],
  ]);
  const prospectiveEntries = createProspectiveFileSystemEntries([
    ...candidatePaths.values(),
  ]);
  const supportedEntryRoots = new Set<SurfaceEntryRoot>();
  const incompatibilities = new Map<
    SurfaceEntryRoot,
    TypeScriptSyntaxIncompatibility[]
  >();
  const coverage = collectTypeScriptConfigCoverage(configPath, {
    candidatePaths,
    cwd,
    host,
    incompatibilities,
    matcher: matcher.value,
    prospectiveEntries,
    supportedEntryRoots,
    visitedConfigPaths: new Set(),
  });
  if (coverage.isErr()) {
    return coverage;
  }

  return Result.ok({
    incompatibilities,
    rootDir: coverage.value,
    supportedEntryRoots,
  });
};

/** Read package.json, or nothing when the directory has none. */
const readPackageJson = (
  { changes, cwd }: SurfaceProject,
  purpose: string
): Result<unknown, Error> => {
  const source = changes.read('package.json');
  if (source.isErr() || source.value === undefined) {
    return source;
  }
  try {
    return Result.ok(parsePackageJson(source.value));
  } catch (error) {
    return Result.err(
      new ValidationError(`Unable to read package.json before ${purpose}.`, {
        cause: error instanceof Error ? error : new Error(String(error)),
        context: { path: resolve(cwd, 'package.json') },
      })
    );
  }
};

const readCanonicalLintEntryRoots = (
  project: SurfaceProject
): Result<ReadonlySet<SurfaceEntryRoot> | null, Error> => {
  const manifest = readPackageJson(project, 'choosing a surface entry root');
  if (manifest.isErr()) {
    return manifest;
  }
  const { value: parsed } = manifest;
  if (!isPlainObject(parsed)) {
    return Result.ok(null);
  }
  const { scripts } = parsed;
  if (!isPlainObject(scripts)) {
    return Result.ok(null);
  }
  const { lint } = scripts;
  return Result.ok(
    typeof lint === 'string'
      ? (canonicalLintEntryRoots.get(lint) ?? null)
      : null
  );
};

const resolveConfiguredSurfaceEntryRoot = (
  project: SurfaceProject,
  surface: Surface
): Result<SurfaceEntryRoot, Error> => {
  const lintEntryRoots = readCanonicalLintEntryRoots(project);
  if (lintEntryRoots.isErr()) {
    return lintEntryRoots;
  }
  const configuredLayout = readConfiguredTypeScriptLayout(project, surface);
  if (configuredLayout.isErr()) {
    return configuredLayout;
  }
  const supportedEntryRoots = new Set(
    surfaceEntryRoots.filter(
      (entryRoot) =>
        (configuredLayout.value === null ||
          (configuredLayout.value.supportedEntryRoots.has(entryRoot) &&
            !configuredLayout.value.incompatibilities.has(entryRoot))) &&
        (lintEntryRoots.value === null || lintEntryRoots.value.has(entryRoot))
    )
  );
  for (const entryRoot of surfaceEntryRoots) {
    if (supportedEntryRoots.has(entryRoot)) {
      return Result.ok(entryRoot);
    }
  }
  const hasLintConstraint = lintEntryRoots.value !== null;
  const hasIncompatibleTypeScriptEntry =
    configuredLayout.value !== null &&
    configuredLayout.value.incompatibilities.size > 0;
  let message = `TypeScript config does not include a supported ${surface} surface entry path.`;
  if (hasLintConstraint) {
    message = `TypeScript and lint configuration do not share a supported ${surface} surface entry path.`;
  }
  if (hasIncompatibleTypeScriptEntry) {
    message = `TypeScript config covering the generated ${surface} surface entry cannot compile top-level await.`;
  }
  return Result.err(
    new ValidationError(message, {
      context: {
        candidates: surfaceEntryRoots.map((entryRoot) =>
          getEntryFile(surface, entryRoot)
        ),
        lintEntryRoots:
          lintEntryRoots.value === null ? null : [...lintEntryRoots.value],
        rootDir: configuredLayout.value?.rootDir ?? null,
        ...(hasIncompatibleTypeScriptEntry
          ? {
              incompatibilities: Object.fromEntries(
                configuredLayout.value.incompatibilities
              ),
              reason: 'typescript-surface-syntax-incompatible',
            }
          : {}),
      },
    })
  );
};

/** Preserve an established legacy src layout while fresh scaffolds use bin. */
const resolveSurfaceEntryRoot = (
  project: SurfaceProject,
  surface: Surface
): Result<SurfaceEntryRoot, Error> => {
  for (const entryRoot of surfaceEntryRoots) {
    const targetExists = isPathTaken(project, getEntryFile(surface, entryRoot));
    if (targetExists.isErr()) {
      return targetExists;
    }
    if (targetExists.value) {
      return Result.ok(entryRoot);
    }
  }

  let hasBinEntry = false;
  let hasSrcEntry = false;
  for (const candidate of Object.keys(surfaceEntryNames) as Surface[]) {
    for (const entryRoot of surfaceEntryRoots) {
      const exists = isPathTaken(project, getEntryFile(candidate, entryRoot));
      if (exists.isErr()) {
        return exists;
      }
      if (exists.value) {
        if (entryRoot === 'bin') {
          hasBinEntry = true;
        } else {
          hasSrcEntry = true;
        }
      }
    }
  }
  if (hasSrcEntry && !hasBinEntry) {
    return Result.ok('src');
  }
  if (hasBinEntry) {
    return Result.ok('bin');
  }
  return resolveConfiguredSurfaceEntryRoot(project, surface);
};

const resolveProjectSurfaceEntryFile = (
  project: SurfaceProject,
  surface: Surface
): Result<string, Error> => {
  const entryRoot = resolveSurfaceEntryRoot(project, surface);
  if (entryRoot.isErr()) {
    return entryRoot;
  }
  const entryFile = getEntryFile(surface, entryRoot.value);
  const entryExists = isPathTaken(project, entryFile);
  if (entryExists.isErr()) {
    return entryExists;
  }
  if (entryExists.value) {
    return Result.ok(entryFile);
  }
  const lintEntryRoots = readCanonicalLintEntryRoots(project);
  if (lintEntryRoots.isErr()) {
    return lintEntryRoots;
  }
  if (
    lintEntryRoots.value !== null &&
    !lintEntryRoots.value.has(entryRoot.value)
  ) {
    return Result.err(
      new ValidationError(
        `Lint config does not include the established ${entryRoot.value} surface entry path.`,
        {
          context: {
            entryFile,
            lintEntryRoots: [...lintEntryRoots.value],
            reason: 'lint-established-surface-root-excluded',
          },
        }
      )
    );
  }
  const configuredLayout = readConfiguredTypeScriptLayout(project, surface);
  if (configuredLayout.isErr()) {
    return configuredLayout;
  }
  if (
    configuredLayout.value !== null &&
    !configuredLayout.value.supportedEntryRoots.has(entryRoot.value)
  ) {
    return Result.err(
      new ValidationError(
        `TypeScript config does not include the established ${entryRoot.value} surface entry path.`,
        {
          context: {
            entryFile,
            reason: 'typescript-established-surface-root-excluded',
            rootDir: configuredLayout.value.rootDir,
          },
        }
      )
    );
  }
  if (configuredLayout.value?.incompatibilities.has(entryRoot.value) === true) {
    return Result.err(
      new ValidationError(
        `TypeScript config covering the generated ${surface} surface entry cannot compile top-level await.`,
        {
          context: {
            entryFile,
            incompatibilities: configuredLayout.value.incompatibilities.get(
              entryRoot.value
            ),
            reason: 'typescript-surface-syntax-incompatible',
          },
        }
      )
    );
  }
  return Result.ok(entryFile);
};

/** Resolve the surface entry path without mutating the project. */
export const resolveSurfaceEntryFile = (
  files: ProjectFiles,
  cwd: string,
  surface: Surface
): Result<string, Error> => {
  const project = openSurfaceProject(files, cwd);
  return project.isErr()
    ? project
    : resolveProjectSurfaceEntryFile(project.value, surface);
};

// ---------------------------------------------------------------------------
// Trail definition
// ---------------------------------------------------------------------------

const readExistingBinEntries = (
  pkg: Record<string, unknown>,
  packageName: string
): Record<string, unknown> => {
  const { bin } = pkg;
  if (isPlainObject(bin)) {
    return bin;
  }
  return typeof bin === 'string' ? { [packageName]: bin } : {};
};

interface VersionBound {
  readonly inclusive: boolean;
  readonly version: string;
}

interface ParsedComparator {
  readonly lower?: VersionBound;
  readonly upper?: VersionBound;
}

const tightenBound = (
  current: VersionBound | undefined,
  next: VersionBound | undefined,
  direction: 'lower' | 'upper'
): VersionBound | undefined => {
  if (next === undefined) {
    return current;
  }
  if (current === undefined) {
    return next;
  }
  const cmp = compareSemver(next.version, current.version);
  if (
    (direction === 'lower' && cmp > 0) ||
    (direction === 'upper' && cmp < 0)
  ) {
    return next;
  }
  if (cmp === 0) {
    return {
      inclusive: current.inclusive && next.inclusive,
      version: current.version,
    };
  }
  return current;
};

const caretUpperVersion = (version: string): string | undefined => {
  const parsed = parseSemver(version);
  if (parsed === undefined) {
    return undefined;
  }
  if (parsed.major > 0) {
    return `${parsed.major + 1}.0.0`;
  }
  if (parsed.minor > 0) {
    return `0.${parsed.minor + 1}.0`;
  }
  return `0.0.${parsed.patch + 1}`;
};

const tildeUpperVersion = (version: string): string | undefined => {
  const parsed = parseSemver(version);
  return parsed === undefined
    ? undefined
    : `${parsed.major}.${parsed.minor + 1}.0`;
};

const parseComparatorToken = (token: string): ParsedComparator | undefined => {
  const match = token.match(
    /^(\^|~|>=|<=|>|<|=)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u
  );
  const operator = match?.[1] ?? '';
  const version = match?.[2];
  if (version === undefined || parseSemver(version) === undefined) {
    return undefined;
  }

  if (operator === '' || operator === '=') {
    const bound = { inclusive: true, version };
    return { lower: bound, upper: bound };
  }
  if (operator === '>=' || operator === '>') {
    return { lower: { inclusive: operator === '>=', version } };
  }
  if (operator === '<=' || operator === '<') {
    return { upper: { inclusive: operator === '<=', version } };
  }
  const upper =
    operator === '^' ? caretUpperVersion(version) : tildeUpperVersion(version);
  return upper === undefined
    ? undefined
    : {
        lower: { inclusive: true, version },
        upper: { inclusive: false, version: upper },
      };
};

const isCompatibleComparatorSet = (
  branch: string,
  minimumVersion: string
): boolean => {
  const tokens = branch
    .trim()
    .replaceAll(/(\^|~|>=|<=|>|<|=)\s+/gu, '$1')
    .split(/\s+/u)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) {
    return false;
  }

  let lowerBound: VersionBound | undefined;
  let upperBound: VersionBound | undefined;

  for (const token of tokens) {
    const comparator = parseComparatorToken(token);
    if (comparator === undefined) {
      return false;
    }
    lowerBound = tightenBound(lowerBound, comparator.lower, 'lower');
    upperBound = tightenBound(upperBound, comparator.upper, 'upper');
  }

  if (
    lowerBound === undefined ||
    compareSemver(lowerBound.version, minimumVersion) < 0
  ) {
    return false;
  }
  if (upperBound === undefined) {
    return true;
  }
  const span = compareSemver(upperBound.version, lowerBound.version);
  return (
    span > 0 || (span === 0 && lowerBound.inclusive && upperBound.inclusive)
  );
};

const isCompatibleCoreSpecifier = (
  specifier: string,
  minimumVersion: string
): boolean => {
  const trimmed = specifier.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (trimmed.startsWith('workspace:')) {
    const inner = trimmed.slice('workspace:'.length).trim();
    return inner === '*' || inner === '^' || inner === '~'
      ? true
      : isCompatibleCoreSpecifier(inner, minimumVersion);
  }
  if (
    trimmed === '*' ||
    trimmed === 'latest' ||
    trimmed === 'catalog:' ||
    trimmed.startsWith('catalog:') ||
    trimmed.startsWith('file:') ||
    trimmed.startsWith('link:')
  ) {
    return true;
  }

  const branches = trimmed.split(/\s*\|\|\s*/u);
  return (
    branches.length > 0 &&
    branches.every(
      (branch) =>
        branch.trim().length > 0 &&
        isCompatibleComparatorSet(branch, minimumVersion)
    )
  );
};

const resolveCoreDependencyRange = (
  existing: unknown,
  surface: Surface
): Result<string | undefined, ValidationError> => {
  if (!SURFACES_REQUIRING_CORE_RESOLVER.has(surface)) {
    return Result.ok();
  }
  if (existing === undefined) {
    return Result.ok(ontrailsPackageRange);
  }
  if (
    typeof existing === 'string' &&
    isCompatibleCoreSpecifier(existing, ontrailsPackageRange)
  ) {
    return Result.ok(existing);
  }

  return Result.err(
    new ValidationError(
      `Surface "${surface}" requires "${CORE_PACKAGE_NAME}" >= ${ontrailsPackageRange} for resolveTrailsOverlays(), found ${JSON.stringify(existing)}. Upgrade "${CORE_PACKAGE_NAME}" before adding this surface.`,
      {
        context: {
          current: existing,
          dependency: CORE_PACKAGE_NAME,
          reason: 'incompatible-core-dependency',
          required: ontrailsPackageRange,
          surface,
        },
      }
    )
  );
};

interface PreparedSurfacePackageUpdate {
  readonly depName: string;
  readonly pkg: Record<string, unknown>;
}

/** Validate and patch deps and optionally bin in a parsed package.json. */
const preparePkgUpdate = (
  pkg: Record<string, unknown>,
  surface: Surface,
  cwd: string,
  entryFile: string,
  tuiAdapter: TuiAdapterChoice | undefined
): Result<PreparedSurfacePackageUpdate, Error> => {
  const [firstSurfaceDependency = ''] = surfaceDependencies[surface];
  const depName = tuiAdapter?.packageName ?? firstSurfaceDependency;
  const rawDeps = pkg['dependencies'];
  if (rawDeps !== undefined && !isPlainObject(rawDeps)) {
    return Result.err(
      new ValidationError('package.json dependencies must be an object')
    );
  }
  const deps: Record<string, unknown> = { ...rawDeps };
  const coreRange = resolveCoreDependencyRange(
    deps[CORE_PACKAGE_NAME],
    surface
  );
  if (coreRange.isErr()) {
    return coreRange;
  }
  if (coreRange.value !== undefined) {
    deps[CORE_PACKAGE_NAME] = coreRange.value;
  }
  for (const dependency of surfaceDependencies[surface]) {
    deps[dependency] = ontrailsPackageRange;
  }
  if (tuiAdapter !== undefined) {
    const existing = deps[tuiAdapter.packageName];
    let adapterSpecifier = tuiAdapter.version;
    if (tuiAdapter.packageName.startsWith('@ontrails/')) {
      adapterSpecifier = ontrailsPackageRange;
    }
    if (typeof existing === 'string') {
      adapterSpecifier = existing;
    }
    deps[tuiAdapter.packageName] = adapterSpecifier;
    for (const [dependency, specifier] of Object.entries(
      tuiAdapter.runtimeDependencies
    )) {
      if (deps[dependency] === undefined) {
        deps[dependency] = specifier;
      }
    }
  }
  const updatedPkg: Record<string, unknown> = {
    ...pkg,
    dependencies: Object.fromEntries(
      Object.entries(deps).toSorted(([a], [b]) => a.localeCompare(b))
    ),
  };
  if (surface === 'cli') {
    const packageName =
      typeof updatedPkg['name'] === 'string'
        ? updatedPkg['name']
        : basename(cwd);
    updatedPkg['bin'] = {
      ...readExistingBinEntries(updatedPkg, packageName),
      [packageName]: `./${entryFile}`,
    };
  }
  return Result.ok({ depName, pkg: updatedPkg });
};

/** Prepare package.json update before staging any surface files. */
const preparePkgJsonForSurface = (
  project: SurfaceProject,
  surface: Surface,
  entryFile: string,
  tuiAdapter: TuiAdapterChoice | undefined
): Result<PreparedSurfacePackageUpdate | undefined, Error> => {
  const manifest = readPackageJson(project, 'adding surface dependencies');
  if (manifest.isErr()) {
    return manifest;
  }
  if (manifest.value === undefined) {
    return Result.ok();
  }
  if (!isPlainObject(manifest.value)) {
    return Result.err(new ValidationError('package.json must be an object.'));
  }
  return preparePkgUpdate(
    manifest.value,
    surface,
    project.cwd,
    entryFile,
    tuiAdapter
  );
};

const generateSurfaceEntry = async (
  { changes, cwd }: SurfaceProject,
  surface: Surface,
  entryFile: string,
  tuiAdapter: TuiAdapterChoice | undefined
): Promise<Result<string, Error>> => {
  const sourceImport = (await findTopoPath(cwd, changes)) ?? './app.js';
  const appImport = entryFile.startsWith('src/')
    ? sourceImport
    : `../src/${sourceImport.slice(2)}`;
  const generators = {
    cli: generateCliEntry,
    http: generateHttpEntry,
    mcp: generateMcpEntry,
  } satisfies Record<
    Exclude<Surface, 'tui'>,
    (appImportPath: string) => string
  >;
  if (surface !== 'tui') {
    return Result.ok(generators[surface](appImport));
  }
  return tuiAdapter === undefined
    ? Result.err(
        new ValidationError('TUI entry requires a registered adapter.')
      )
    : Result.ok(generateTuiEntry(appImport, tuiAdapter));
};

/** Stage a surface entry, unless the project already has one. */
const stageSurfaceEntry = async (
  project: SurfaceProject,
  surface: Surface,
  entryFile: string,
  tuiAdapter: TuiAdapterChoice | undefined
): Promise<Result<string | null, Error>> => {
  const taken = isPathTaken(project, entryFile);
  if (taken.isErr()) {
    return taken;
  }
  if (taken.value) {
    return Result.ok(null);
  }
  const content = await generateSurfaceEntry(
    project,
    surface,
    entryFile,
    tuiAdapter
  );
  if (content.isErr()) {
    return content;
  }
  const staged = project.changes.create(entryFile, content.value);
  return staged.isErr() ? staged : Result.ok(entryFile);
};

/** Say how to install and start the surface, and from which directory. */
const surfaceGuidance = (added: {
  readonly dependencies: readonly string[];
  readonly dependency: string;
  readonly dir: string | undefined;
  readonly entryFile: string;
  readonly hasManifest: boolean;
}): string => {
  const place = added.dir === undefined ? '' : ` in \`${added.dir}\``;
  const start = `then start the surface with \`bun ${added.entryFile}\``;
  return added.hasManifest
    ? `Run \`bun install\`${place} to install ${added.dependency}, ${start}${place === '' ? '' : ' from the same directory'}.`
    : `There is no package.json${place}, so no dependency was added. Add one that lists ${added.dependencies.join(' and ')}, run \`bun install\` there, ${start}.`;
};

export const addSurface = trail('add.surface', {
  args: ['surface'],
  cli: { aliases: [['add-surface']] },
  description: 'Add a surface to an existing project',
  implementation: async (input, ctx) => {
    const cwd = resolve(input.dir ?? '.');
    const { adapter, surface } = input;
    if (surface !== 'tui' && adapter !== undefined) {
      return Result.err(
        new ValidationError('The adapter option is only supported for TUI.', {
          context: {
            adapter,
            reason: 'adapter-option-requires-tui',
            surface,
          },
        })
      );
    }
    let tuiAdapter: TuiAdapterChoice | undefined;
    if (surface === 'tui') {
      const resolvedAdapter = resolveTuiAdapter(cwd, adapter);
      if (resolvedAdapter.isErr()) {
        return resolvedAdapter;
      }
      tuiAdapter = resolvedAdapter.value;
    }
    const project = openSurfaceProject(projectFiles.from(ctx), cwd);
    if (project.isErr()) {
      return project;
    }
    const { changes } = project.value;
    const entryFile = resolveProjectSurfaceEntryFile(project.value, surface);
    if (entryFile.isErr()) {
      return entryFile;
    }
    const preparedPkg = preparePkgJsonForSurface(
      project.value,
      surface,
      entryFile.value,
      tuiAdapter
    );
    if (preparedPkg.isErr()) {
      return preparedPkg;
    }

    const created = await stageSurfaceEntry(
      project.value,
      surface,
      entryFile.value,
      tuiAdapter
    );
    if (created.isErr()) {
      return created;
    }
    if (preparedPkg.value !== undefined) {
      const manifest: Result<void, Error> = changes.write(
        'package.json',
        stringifyScaffoldPackageJson(preparedPkg.value.pkg)
      );
      if (manifest.isErr()) {
        return manifest;
      }
    }
    const committed: Result<ProjectFilesCommit, Error> = changes.commit();
    if (committed.isErr()) {
      return committed;
    }

    const dependency =
      preparedPkg.value?.depName ??
      tuiAdapter?.packageName ??
      surfaceDependencies[surface][0] ??
      '';
    return Result.ok({
      created: created.value,
      dependency,
      guidance: [
        surfaceGuidance({
          dependencies: [
            ...new Set([...surfaceDependencies[surface], dependency]),
          ],
          dependency,
          dir: cwd === resolve('.') ? undefined : input.dir,
          entryFile: entryFile.value,
          hasManifest: preparedPkg.value !== undefined,
        }),
      ],
    });
  },
  input: z.object({
    adapter: z.string().optional().describe('TUI renderer adapter package'),
    dir: z.string().optional().describe('Project directory'),
    surface: z.enum(['cli', 'http', 'mcp', 'tui']).describe('Surface to add'),
  }),
  output: z.object({
    created: z.string().nullable(),
    dependency: z.string(),
    guidance: z.array(z.string()),
  }),
  permit: { scopes: ['project:write'] },
  resources: [projectFiles],
});
