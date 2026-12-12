/**
 * `add.surface` trail -- Add a surface to an existing project.
 *
 * Generates surface entry points and updates package.json dependencies.
 */

import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';

import {
  InternalError,
  isPlainObject,
  Result,
  trail,
  ValidationError,
} from '@ontrails/core';
import ts from 'typescript';
import { z } from 'zod';

import {
  createProjectFile,
  projectPathExists,
  resolveProjectPath,
  writeProjectFile,
} from '../project-writes.js';
import { compareSemver, parseSemver } from '../release/semver.js';
import { ontrailsPackageRange } from '../versions.js';
import { findTopoPath } from './project.js';
import { stringifyScaffoldPackageJson } from './scaffold-json.js';
import { generateTuiEntry, resolveTuiAdapter } from './tui-adapter-scaffold.js';
import type { TuiAdapterChoice } from './tui-adapter-scaffold.js';

type Surface = 'cli' | 'http' | 'mcp' | 'tui';
type SurfaceEntryRoot = 'bin' | 'src';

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

interface SurfaceEntryResolutionOptions {
  readonly projectedLocalTsconfig?: boolean;
  readonly projectedPackageTypeModule?: boolean;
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
  readonly incompatibilities: Map<
    SurfaceEntryRoot,
    TypeScriptSyntaxIncompatibility[]
  >;
  readonly matcher: MatchTypeScriptFiles;
  readonly prospectiveEntries: (path: string) => FileSystemEntries;
  readonly projectedPackageTypeModule: boolean;
  readonly supportedEntryRoots: Set<SurfaceEntryRoot>;
  readonly visitedConfigPaths: Set<string>;
}

const generatedSurfaceSyntaxDiagnosticCodes = new Set([1309, 1378]);

const readGeneratedSurfaceSyntaxDiagnostic = (
  candidatePath: string,
  cwd: string,
  options: ts.CompilerOptions,
  projectedPackageTypeModule: boolean
): ts.Diagnostic | undefined => {
  const source = 'export {};\nawait 0;\n';
  const normalizedCandidatePath = normalizeForComparison(candidatePath);
  const projectedPackagePath = normalizeForComparison(
    resolve(cwd, 'package.json')
  );
  const host = ts.createCompilerHost({ ...options, noEmit: true });
  const readSourceFile = host.getSourceFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  host.fileExists = (path) =>
    (projectedPackageTypeModule &&
      normalizeForComparison(path) === projectedPackagePath) ||
    normalizeForComparison(path) === normalizedCandidatePath ||
    fileExists(path);
  host.readFile = (path) => {
    const normalizedPath = normalizeForComparison(path);
    if (projectedPackageTypeModule && normalizedPath === projectedPackagePath) {
      return '{"type":"module"}\n';
    }
    return normalizedPath === normalizedCandidatePath ? source : readFile(path);
  };
  host.getSourceFile = (path, languageVersion, onError, shouldCreate) =>
    normalizeForComparison(path) === normalizedCandidatePath
      ? ts.createSourceFile(path, source, languageVersion, true)
      : readSourceFile(path, languageVersion, onError, shouldCreate);
  const program = ts.createProgram({
    host,
    options: { ...options, noEmit: true },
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

  const read = ts.readConfigFile(configPath, ts.sys.readFile);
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
        context.cwd,
        parsed.options,
        context.projectedPackageTypeModule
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
  cwd: string,
  surface: Surface,
  options: SurfaceEntryResolutionOptions = {}
): Result<ConfiguredTypeScriptLayout | null, Error> => {
  const configPath = ts.findConfigFile(cwd, ts.sys.fileExists);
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
    incompatibilities,
    matcher: matcher.value,
    projectedPackageTypeModule: options.projectedPackageTypeModule === true,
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

const readCanonicalLintEntryRoots = (
  cwd: string
): Result<ReadonlySet<SurfaceEntryRoot> | null, Error> => {
  const packagePath = resolveProjectPath(cwd, 'package.json');
  if (packagePath.isErr()) {
    return packagePath;
  }
  if (!existsSync(packagePath.value)) {
    return Result.ok(null);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(packagePath.value, 'utf8'));
  } catch (error) {
    return Result.err(
      new ValidationError(
        'Unable to read package.json before choosing a surface entry root.',
        {
          cause: error instanceof Error ? error : new Error(String(error)),
          context: { path: packagePath.value },
        }
      )
    );
  }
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
  cwd: string,
  surface: Surface,
  options: SurfaceEntryResolutionOptions
): Result<SurfaceEntryRoot, Error> => {
  const lintEntryRoots = readCanonicalLintEntryRoots(cwd);
  if (lintEntryRoots.isErr()) {
    return lintEntryRoots;
  }
  const configuredLayout = readConfiguredTypeScriptLayout(
    cwd,
    surface,
    options
  );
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
  cwd: string,
  surface: Surface,
  options: SurfaceEntryResolutionOptions = {}
): Result<SurfaceEntryRoot, Error> => {
  for (const entryRoot of surfaceEntryRoots) {
    const targetExists = projectPathExists(
      cwd,
      getEntryFile(surface, entryRoot)
    );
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
      const exists = projectPathExists(cwd, getEntryFile(candidate, entryRoot));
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
  if (options.projectedLocalTsconfig === true) {
    const lintEntryRoots = readCanonicalLintEntryRoots(cwd);
    if (lintEntryRoots.isErr()) {
      return lintEntryRoots;
    }
    for (const entryRoot of surfaceEntryRoots) {
      if (
        lintEntryRoots.value === null ||
        lintEntryRoots.value.has(entryRoot)
      ) {
        return Result.ok(entryRoot);
      }
    }
  }
  return resolveConfiguredSurfaceEntryRoot(cwd, surface, options);
};

/** Resolve the surface entry path without mutating the project. */
export const resolveSurfaceEntryFile = (
  cwd: string,
  surface: Surface,
  options: SurfaceEntryResolutionOptions = {}
): Result<string, Error> => {
  const entryRoot = resolveSurfaceEntryRoot(cwd, surface, options);
  if (entryRoot.isErr()) {
    return entryRoot;
  }
  const entryFile = getEntryFile(surface, entryRoot.value);
  const entryExists = projectPathExists(cwd, entryFile);
  if (entryExists.isErr()) {
    return entryExists;
  }
  if (entryExists.value || options.projectedLocalTsconfig === true) {
    return Result.ok(entryFile);
  }
  const lintEntryRoots = readCanonicalLintEntryRoots(cwd);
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
  const configuredLayout = readConfiguredTypeScriptLayout(
    cwd,
    surface,
    options
  );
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

/** Prepare package.json update before writing any surface files. */
const preparePkgJsonForSurface = async (
  cwd: string,
  surface: Surface,
  entryFile: string,
  tuiAdapter: TuiAdapterChoice | undefined
): Promise<Result<PreparedSurfacePackageUpdate | undefined, Error>> => {
  const pkgPathResult = resolveProjectPath(cwd, 'package.json');
  if (pkgPathResult.isErr()) {
    return pkgPathResult;
  }

  const pkgPath = pkgPathResult.value;
  if (!existsSync(pkgPath)) {
    return Result.ok();
  }
  const pkg = (await Bun.file(pkgPath).json()) as Record<string, unknown>;
  return preparePkgUpdate(pkg, surface, cwd, entryFile, tuiAdapter);
};

/** Persist prepared package.json changes. */
const writePkgJsonForSurface = async (
  cwd: string,
  surface: Surface,
  prepared: PreparedSurfacePackageUpdate | undefined,
  tuiAdapter: TuiAdapterChoice | undefined
): Promise<Result<string, Error>> => {
  if (prepared === undefined) {
    return Result.ok(
      tuiAdapter?.packageName ?? surfaceDependencies[surface][0] ?? ''
    );
  }
  const written = await writeProjectFile(
    cwd,
    'package.json',
    stringifyScaffoldPackageJson(prepared.pkg)
  );
  return written.isErr()
    ? Result.err(written.error)
    : Result.ok(prepared.depName);
};

/** Return a rollback for a newly created entry if the manifest write fails. */
const writeSurfaceEntry = async (
  cwd: string,
  surface: Surface,
  entryFile: string,
  tuiAdapter: TuiAdapterChoice | undefined
): Promise<Result<() => void, Error>> => {
  const entryRoot: SurfaceEntryRoot = entryFile.startsWith('src/')
    ? 'src'
    : 'bin';
  const sourceImport = (await findTopoPath(cwd)) ?? './app.js';
  const appImport =
    entryRoot === 'src' ? sourceImport : `../src/${sourceImport.slice(2)}`;
  const generators = {
    cli: generateCliEntry,
    http: generateHttpEntry,
    mcp: generateMcpEntry,
  } satisfies Record<
    Exclude<Surface, 'tui'>,
    (appImportPath: string) => string
  >;
  if (surface === 'tui') {
    if (tuiAdapter === undefined) {
      return Result.err(
        new ValidationError('TUI entry requires a registered adapter.')
      );
    }
    return createProjectFile(
      cwd,
      entryFile,
      generateTuiEntry(appImport, tuiAdapter)
    );
  }
  return createProjectFile(cwd, entryFile, generators[surface](appImport));
};

export const addSurface = trail('add.surface', {
  args: ['surface'],
  cli: { aliases: [['add-surface']] },
  description: 'Add a surface to an existing project',
  implementation: async (input) => {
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
    const entryFile = resolveSurfaceEntryFile(cwd, surface);
    if (entryFile.isErr()) {
      return entryFile;
    }
    const entryExists = projectPathExists(cwd, entryFile.value);
    if (entryExists.isErr()) {
      return entryExists;
    }

    const preparedPkg = await preparePkgJsonForSurface(
      cwd,
      surface,
      entryFile.value,
      tuiAdapter
    );
    if (preparedPkg.isErr()) {
      return preparedPkg;
    }

    let rollbackEntry: (() => void) | undefined;
    if (!entryExists.value) {
      const written = await writeSurfaceEntry(
        cwd,
        surface,
        entryFile.value,
        tuiAdapter
      );
      if (written.isErr()) {
        return written;
      }
      rollbackEntry = written.value;
    }

    const dependency = await writePkgJsonForSurface(
      cwd,
      surface,
      preparedPkg.value,
      tuiAdapter
    );
    if (dependency.isErr()) {
      try {
        rollbackEntry?.();
      } catch (error) {
        return Result.err(
          new InternalError(
            'Failed to update dependencies and restore the surface entry',
            {
              cause: new AggregateError(
                [dependency.error, error],
                'Manifest write and rollback both failed'
              ),
              context: { entryFile: entryFile.value, surface },
            }
          )
        );
      }
      return dependency;
    }

    return Result.ok({
      created: rollbackEntry === undefined ? null : entryFile.value,
      dependency: dependency.value,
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
  }),
  permit: { scopes: ['project:write'] },
});
