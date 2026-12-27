/**
 * Shared adapter readiness checks for Warden and local author tooling.
 *
 * The engine reads package manifests and source files. It does not import
 * runtime adapter packages, and runtime adapters must not import it.
 */

import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { escapeRegExp, listWorkspacePackages } from '@ontrails/core';
import type {
  DiagnosticBase,
  WorkspacePackage as CoreWorkspacePackage,
} from '@ontrails/core';
import {
  identifierName,
  isShadowed,
  parse,
  walkWithScopes,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

import { deriveAdapterTargetCatalog } from './catalog.js';
import type {
  AdapterTargetCatalog,
  AdapterTargetCatalogDiagnosticCode,
  AdapterTargetCatalogEntry,
  AdapterTargetPlacement,
} from './catalog.js';

/** Codes that identify each kind of adapter readiness problem. */
export type AdapterCheckDiagnosticCode =
  | AdapterTargetCatalogDiagnosticCode
  | 'dependency-direction'
  | 'invalid-adapter-metadata'
  | 'missing-conformance'
  | 'missing-owner-conformance'
  | 'missing-package-export'
  | 'tooling-boundary'
  | 'unknown-adapter-target'
  | 'unsupported-placement';

/** Severity levels for an adapter check diagnostic. */
export type AdapterCheckDiagnosticSeverity = DiagnosticBase['severity'];

/**
 * Problem that keeps an adapter or adapter target from passing `checkAdapters`.
 */
export interface AdapterCheckDiagnostic extends DiagnosticBase<AdapterCheckDiagnosticCode> {
  readonly code: AdapterCheckDiagnosticCode;
  readonly message: string;
  readonly packageJsonPath: string;
  readonly packageName?: string | undefined;
  readonly placement?: AdapterTargetPlacement | undefined;
  readonly target?: string | undefined;
}

/**
 * Adapter that was checked, with its target and any conformance tests found.
 */
export interface AdapterCheckSubject {
  readonly adapterType?: string | undefined;
  readonly conformanceTestPaths: readonly string[];
  readonly key: string;
  readonly ownerPackage: string;
  readonly packageJsonPath: string;
  readonly packageName: string;
  readonly packageRoot: string;
  readonly placement: AdapterTargetPlacement;
  readonly target: string;
  readonly targetKey: string;
  readonly testingImport?: string | undefined;
}

/**
 * What a fact says about an adapter target, such as available or configured.
 * `checkAdapters` does not report `observed` facts.
 */
export type AdapterFactKind = 'available' | 'configured' | 'observed' | 'used';

/** Kinds of evidence an adapter fact can come from. */
export type AdapterFactProvenanceSource =
  | 'adapter-package-manifest'
  | 'conformance-test'
  | 'owner-package-manifest'
  | 'runtime-observation';

/**
 * Evidence behind an adapter fact, with the manifest or test paths involved.
 */
export interface AdapterFactProvenance {
  readonly packageJsonPath?: string | undefined;
  readonly paths?: readonly string[] | undefined;
  readonly source: AdapterFactProvenanceSource;
}

/** Statement about an adapter target, with the evidence it came from. */
export interface AdapterFact {
  readonly adapterType?: string | undefined;
  readonly key: string;
  readonly kind: AdapterFactKind;
  readonly ownerPackage?: string | undefined;
  readonly packageName?: string | undefined;
  readonly placement?: AdapterTargetPlacement | undefined;
  readonly placements?: readonly AdapterTargetPlacement[] | undefined;
  readonly provenance: AdapterFactProvenance;
  readonly target: string;
  readonly targetKey?: string | undefined;
}

/**
 * Results of `checkAdapters`: problems, facts, checked adapters and known
 * targets.
 */
export interface AdapterCheckReport {
  readonly diagnostics: readonly AdapterCheckDiagnostic[];
  readonly facts: readonly AdapterFact[];
  readonly subjects: readonly AdapterCheckSubject[];
  readonly targets: readonly AdapterTargetCatalogEntry[];
}

interface AdapterCheckPackageManifest {
  readonly dependencies?: unknown;
  readonly devDependencies?: unknown;
  readonly exports?: unknown;
  readonly name?: unknown;
  readonly optionalDependencies?: unknown;
  readonly peerDependencies?: unknown;
  readonly trails?: unknown;
}

type WorkspacePackage = CoreWorkspacePackage<AdapterCheckPackageManifest>;

interface AdapterMetadata {
  readonly target: string;
}

interface SubpathAdapterMetadata extends AdapterMetadata {
  readonly exportKey: string;
}

interface AdapterCheckCandidate {
  readonly exportKey?: string | undefined;
  readonly key: string;
  readonly metadata: AdapterMetadata;
  readonly packageName: string;
  readonly placement: AdapterTargetPlacement;
}

const adapterKitPackageName = '@ontrails/adapter-kit';

const targetIdPattern = /^[a-z][a-z0-9-]*$/u;
const subpathAdapterExportKeyPattern =
  /^\.\/[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)*$/u;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));

const normalizePath = (path: string): string => path.replaceAll('\\', '/');

const normalizeRealPath = (path: string): string => {
  try {
    return normalizePath(realpathSync(path));
  } catch {
    return normalizePath(resolve(path));
  }
};

const workspacePackages = (rootDir: string): readonly WorkspacePackage[] =>
  listWorkspacePackages<AdapterCheckPackageManifest>(rootDir);

const resolveExportTarget = (
  target: unknown,
  depth = 0
): string | undefined => {
  if (typeof target === 'string') {
    return target;
  }
  if (!isRecord(target) || depth > 8) {
    return undefined;
  }

  for (const condition of ['bun', 'import', 'default', 'require'] as const) {
    const resolvedTarget = resolveExportTarget(target[condition], depth + 1);
    if (resolvedTarget) {
      return resolvedTarget;
    }
  }
  return undefined;
};

const isPackageRelativePath = (path: string): boolean =>
  path.startsWith('./') && !normalizePath(path).includes('/../');

const exportTargetIsFile = (packageRoot: string, target: string): boolean => {
  if (!isPackageRelativePath(target)) {
    return false;
  }

  try {
    return statSync(resolve(packageRoot, target)).isFile();
  } catch {
    return false;
  }
};

const resolvableExportTarget = (
  workspace: WorkspacePackage,
  key: string
): string | undefined => {
  const { exports: exportsValue } = workspace.manifest;
  if (typeof exportsValue === 'string') {
    return key === '.' &&
      exportTargetIsFile(workspace.packageRoot, exportsValue)
      ? normalizeRealPath(resolve(workspace.packageRoot, exportsValue))
      : undefined;
  }

  if (!isRecord(exportsValue)) {
    return undefined;
  }

  if (!Object.hasOwn(exportsValue, key)) {
    if (key !== '.') {
      return undefined;
    }

    const rootTarget = resolveExportTarget(exportsValue);
    return rootTarget !== undefined &&
      exportTargetIsFile(workspace.packageRoot, rootTarget)
      ? normalizeRealPath(resolve(workspace.packageRoot, rootTarget))
      : undefined;
  }

  const target = resolveExportTarget(exportsValue[key]);
  return target !== undefined &&
    exportTargetIsFile(workspace.packageRoot, target)
    ? normalizeRealPath(resolve(workspace.packageRoot, target))
    : undefined;
};

const hasResolvableExport = (
  workspace: WorkspacePackage,
  key: string
): boolean => resolvableExportTarget(workspace, key) !== undefined;

const dependencyMap = (value: unknown): Readonly<Record<string, unknown>> =>
  isRecord(value) ? value : {};

const runtimeDependencyNames = (
  manifest: AdapterCheckPackageManifest
): ReadonlySet<string> =>
  new Set([
    ...Object.keys(dependencyMap(manifest.dependencies)),
    ...Object.keys(dependencyMap(manifest.optionalDependencies)),
    ...Object.keys(dependencyMap(manifest.peerDependencies)),
  ]);

const trailAdapterMetadata = (
  manifest: AdapterCheckPackageManifest
): AdapterMetadata | undefined | null => {
  const trails = isRecord(manifest.trails) ? manifest.trails : undefined;
  const adapter = trails?.['adapter'];
  if (adapter === undefined) {
    return undefined;
  }
  if (!isRecord(adapter)) {
    return null;
  }

  const { target } = adapter;
  return typeof target === 'string' && targetIdPattern.test(target)
    ? { target }
    : null;
};

const trailSubpathAdapterMetadata = (
  manifest: AdapterCheckPackageManifest
): readonly SubpathAdapterMetadata[] | undefined | null => {
  const trails = isRecord(manifest.trails) ? manifest.trails : undefined;
  const adapters = trails?.['adapters'];
  if (adapters === undefined) {
    return undefined;
  }
  if (!isRecord(adapters)) {
    return null;
  }

  const metadata: SubpathAdapterMetadata[] = [];
  for (const [exportKey, adapter] of Object.entries(adapters).toSorted()) {
    if (!subpathAdapterExportKeyPattern.test(exportKey)) {
      return null;
    }
    if (!isRecord(adapter)) {
      return null;
    }

    const { target } = adapter;
    if (typeof target !== 'string' || !targetIdPattern.test(target)) {
      return null;
    }
    metadata.push({ exportKey, target });
  }

  return metadata;
};

const placementForWorkspace = (
  workspacePath: string
): AdapterTargetPlacement | undefined =>
  workspacePath.startsWith('adapters/') ? 'extracted' : undefined;

const diagnostic = (
  packageJsonPath: string,
  packageName: string | undefined,
  code: AdapterCheckDiagnosticCode,
  message: string,
  target?: string,
  placement?: AdapterTargetPlacement
): AdapterCheckDiagnostic => ({
  code,
  message,
  packageJsonPath,
  ...(packageName === undefined ? {} : { packageName }),
  ...(placement === undefined ? {} : { placement }),
  severity: 'error',
  ...(target === undefined ? {} : { target }),
});

const catalogDiagnostics = (
  catalog: AdapterTargetCatalog
): readonly AdapterCheckDiagnostic[] =>
  catalog.diagnostics.map((entry) =>
    diagnostic(
      entry.packageJsonPath,
      entry.packageName,
      entry.code,
      entry.message,
      entry.target
    )
  );

const targetEntriesByTarget = (
  targets: readonly AdapterTargetCatalogEntry[]
): ReadonlyMap<string, AdapterTargetCatalogEntry> =>
  new Map(targets.map((target) => [target.target, target]));

const adapterFacts = (
  targets: readonly AdapterTargetCatalogEntry[],
  subjects: readonly AdapterCheckSubject[]
): readonly AdapterFact[] => {
  const facts: AdapterFact[] = [];

  for (const target of targets) {
    facts.push({
      key: `${target.key}:available`,
      kind: 'available',
      ownerPackage: target.ownerPackage,
      placements: target.placements,
      provenance: {
        packageJsonPath: target.packageJsonPath,
        source: 'owner-package-manifest',
      },
      target: target.target,
      targetKey: target.key,
    });
  }

  for (const subject of subjects) {
    facts.push({
      key: `${subject.key}:${subject.target}:configured`,
      kind: 'configured',
      ownerPackage: subject.ownerPackage,
      packageName: subject.packageName,
      placement: subject.placement,
      provenance: {
        packageJsonPath: subject.packageJsonPath,
        source:
          subject.placement === 'subpath'
            ? 'owner-package-manifest'
            : 'adapter-package-manifest',
      },
      target: subject.target,
      targetKey: subject.targetKey,
      ...(subject.adapterType ? { adapterType: subject.adapterType } : {}),
    });

    if (subject.conformanceTestPaths.length > 0) {
      facts.push({
        key: `${subject.key}:${subject.target}:used`,
        kind: 'used',
        ownerPackage: subject.ownerPackage,
        packageName: subject.packageName,
        placement: subject.placement,
        provenance: {
          paths: subject.conformanceTestPaths,
          source: 'conformance-test',
        },
        target: subject.target,
        targetKey: subject.targetKey,
        ...(subject.adapterType ? { adapterType: subject.adapterType } : {}),
      });
    }
  }

  return facts;
};

const collectSourceFiles = (dir: string): readonly string[] => {
  if (!existsSync(dir)) {
    return [];
  }

  const files: string[] = [];
  const visit = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const child = join(current, entry.name);
      if (entry.isDirectory()) {
        visit(child);
        continue;
      }
      if (entry.isFile() && child.endsWith('.ts')) {
        files.push(normalizeRealPath(child));
      }
    }
  };

  visit(dir);
  return files.toSorted();
};

const isIdentifierChar = (char: string | undefined): boolean =>
  char !== undefined && /[$\w]/u.test(char);

const skipWhitespace = (source: string, start: number): number => {
  let index = start;
  while (/\s/u.test(source[index] ?? '')) {
    index += 1;
  }
  return index;
};

const previousNonWhitespaceChar = (
  source: string,
  start: number
): string | undefined => {
  let index = start - 1;
  while (index >= 0) {
    const char = source[index];
    if (!/\s/u.test(char ?? '')) {
      return char;
    }
    index -= 1;
  }
  return undefined;
};

const regexLiteralCanStartAfter = (char: string | undefined): boolean =>
  char === undefined || /[([{:;,=!?&|+\-*%^~<>]/u.test(char);

const regexLiteralCanStartAfterKeyword = (
  source: string,
  start: number
): boolean =>
  /\b(?:await|case|delete|do|else|in|instanceof|of|return|throw|typeof|void|yield)\s*$/u.test(
    source.slice(0, start).trimEnd()
  );

const startsRegexLiteral = (source: string, start: number): boolean => {
  if (
    source[start] !== '/' ||
    source.startsWith('//', start) ||
    source.startsWith('/*', start)
  ) {
    return false;
  }

  const previousChar = previousNonWhitespaceChar(source, start);
  return (
    regexLiteralCanStartAfter(previousChar) ||
    regexLiteralCanStartAfterKeyword(source, start)
  );
};

const skipRegexLiteral = (source: string, start: number): number => {
  let index = start + 1;
  let inCharacterClass = false;
  while (index < source.length) {
    const char = source[index];
    if (char === '\\') {
      index += 2;
      continue;
    }
    if (char === '[') {
      inCharacterClass = true;
      index += 1;
      continue;
    }
    if (char === ']' && inCharacterClass) {
      inCharacterClass = false;
      index += 1;
      continue;
    }
    if (char === '/' && !inCharacterClass) {
      index += 1;
      while (/[a-z]/iu.test(source[index] ?? '')) {
        index += 1;
      }
      return index;
    }
    index += 1;
  }
  return source.length;
};

const readQuotedString = (
  source: string,
  start: number
): { readonly end: number; readonly value: string } | undefined => {
  const quote = source[start];
  if (quote !== '"' && quote !== "'") {
    return undefined;
  }

  let index = start + 1;
  let value = '';
  while (index < source.length) {
    const char = source[index];
    if (char === '\\') {
      value += source[index + 1] ?? '';
      index += 2;
      continue;
    }
    if (char === quote) {
      return { end: index + 1, value };
    }
    value += char;
    index += 1;
  }

  return undefined;
};

const skipBlockComment = (source: string, start: number): number => {
  const end = source.indexOf('*/', start + 2);
  return end === -1 ? source.length : end + 2;
};

const skipLineComment = (source: string, start: number): number => {
  const end = source.indexOf('\n', start + 2);
  return end === -1 ? source.length : end + 1;
};

const skipTrivia = (source: string, start: number): number => {
  let index = skipWhitespace(source, start);
  while (index < source.length) {
    if (source.startsWith('//', index)) {
      index = skipWhitespace(source, skipLineComment(source, index));
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = skipWhitespace(source, skipBlockComment(source, index));
      continue;
    }
    return index;
  }
  return index;
};

const skipQuotedLiteral = (source: string, start: number): number => {
  const quote = source[start];
  let index = start + 1;
  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2;
      continue;
    }
    if (source[index] === quote) {
      return index + 1;
    }
    index += 1;
  }
  return source.length;
};

const skipImportScanIgnoredToken = (
  source: string,
  start: number
): number | undefined => {
  if (source.startsWith('//', start)) {
    return skipLineComment(source, start);
  }
  if (source.startsWith('/*', start)) {
    return skipBlockComment(source, start);
  }

  const char = source[start];
  if (char === '"' || char === "'" || char === '`') {
    return skipQuotedLiteral(source, start);
  }
  if (char === '/' && startsRegexLiteral(source, start)) {
    return skipRegexLiteral(source, start);
  }

  return undefined;
};

const importClauseHasRuntimeBinding = (
  clause: string,
  options: { readonly emptyNamedCounts?: boolean } = {}
): boolean => {
  const emptyNamedCounts = options.emptyNamedCounts ?? true;
  const uncommented = clause
    .replaceAll(/\/\*[\s\S]*?\*\//g, ' ')
    .replaceAll(/\/\/[^\n\r]*/g, ' ');
  const trimmed = uncommented.trim();
  if (!trimmed) {
    return false;
  }

  const namedStart = trimmed.indexOf('{');
  if (namedStart === -1) {
    return true;
  }

  if (trimmed.slice(0, namedStart).replaceAll(',', '').trim()) {
    return true;
  }

  const namedEnd = trimmed.indexOf('}', namedStart + 1);
  if (namedEnd === -1) {
    return emptyNamedCounts;
  }

  const namedBindings = trimmed
    .slice(namedStart + 1, namedEnd)
    .split(',')
    .map((binding) => binding.trim())
    .filter(Boolean);
  if (namedBindings.length === 0) {
    return emptyNamedCounts;
  }

  return namedBindings.some((binding) => !/^type(?:\s|$)/u.test(binding));
};

const previousStatementStart = (source: string, start: number): number => {
  let index = start - 1;
  while (index >= 0) {
    if (source[index] === ';' || source[index] === '}') {
      return index + 1;
    }
    index -= 1;
  }
  return 0;
};

const importAppearsInTypePosition = (
  source: string,
  start: number
): boolean => {
  const prefix = source
    .slice(previousStatementStart(source, start), start)
    .replaceAll(/\/\*[\s\S]*?\*\//g, ' ')
    .replaceAll(/\/\/[^\n\r]*/g, ' ')
    .trimStart();
  const lastLineStart =
    Math.max(prefix.lastIndexOf('\n'), prefix.lastIndexOf('\r')) + 1;
  const lastLine = prefix.slice(lastLineStart).trimStart();
  if (
    /^(?:export\s+)?(?:type|interface)\b/u.test(prefix) &&
    lastLineStart > 0 &&
    /^(?:const|let|var|using|await|return|throw|void|yield|new)\b/u.test(
      lastLine
    )
  ) {
    return false;
  }

  if (/^(?:export\s+)?(?:type|interface)\b/u.test(prefix)) {
    return true;
  }

  const trimmed = prefix.trimEnd();
  const lastAssignment = prefix.lastIndexOf('=');
  const colonLooksLikeTypeAnnotation = (colonIndex: number): boolean => {
    const objectLiteralStart = prefix.indexOf('{', lastAssignment + 1);
    if (objectLiteralStart !== -1 && objectLiteralStart < colonIndex) {
      return false;
    }

    const blockStart = prefix.lastIndexOf('{');
    if (blockStart > colonIndex) {
      const blockTail = prefix.slice(blockStart + 1).trimStart();
      if (
        /^(?:const|let|var|using|await|return|throw|void|yield|new)\b/u.test(
          blockTail
        )
      ) {
        return false;
      }
    }

    const questionIndex = prefix.indexOf('?', lastAssignment + 1);
    return questionIndex === -1 || questionIndex > colonIndex;
  };

  if (trimmed.endsWith('<') && isIdentifierChar(trimmed.at(-2))) {
    return true;
  }

  if (trimmed.endsWith(':')) {
    const trailingColon = prefix.lastIndexOf(':');
    return colonLooksLikeTypeAnnotation(trailingColon);
  }

  if (/\b(?:as|extends|implements|satisfies|typeof)\s*$/u.test(trimmed)) {
    return true;
  }

  const annotationColon = prefix.indexOf(':', lastAssignment + 1);
  if (annotationColon === -1) {
    return false;
  }

  return colonLooksLikeTypeAnnotation(annotationColon);
};

const importDeclarationSpecifier = (
  source: string,
  start: number
): string | undefined => {
  let index = skipTrivia(source, start + 'import'.length);
  if (source[index] === '.') {
    return undefined;
  }
  if (
    source.startsWith('type', index) &&
    !isIdentifierChar(source[index + 'type'.length])
  ) {
    return undefined;
  }
  const sideEffect = readQuotedString(source, index);
  if (sideEffect) {
    return sideEffect.value;
  }

  if (source[index] === '(') {
    if (importAppearsInTypePosition(source, start)) {
      return undefined;
    }
    index = skipTrivia(source, index + 1);
    return readQuotedString(source, index)?.value;
  }

  const clauseStart = index;
  while (index < source.length) {
    if (source.startsWith('//', index)) {
      index = skipLineComment(source, index);
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = skipBlockComment(source, index);
      continue;
    }
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      index = skipQuotedLiteral(source, index);
      continue;
    }
    if (
      source.startsWith('from', index) &&
      !isIdentifierChar(source[index - 1]) &&
      !isIdentifierChar(source[index + 'from'.length])
    ) {
      if (!importClauseHasRuntimeBinding(source.slice(clauseStart, index))) {
        return undefined;
      }
      index = skipTrivia(source, index + 'from'.length);
      return readQuotedString(source, index)?.value;
    }
    if (char === ';') {
      return undefined;
    }
    index += 1;
  }

  return undefined;
};

const boundImportDeclarationSpecifier = (
  source: string,
  start: number
): string | undefined => {
  let index = skipTrivia(source, start + 'import'.length);
  if (source[index] === '.') {
    return undefined;
  }
  if (
    source.startsWith('type', index) &&
    !isIdentifierChar(source[index + 'type'.length])
  ) {
    return undefined;
  }
  if (readQuotedString(source, index)) {
    return undefined;
  }

  if (source[index] === '(') {
    if (importAppearsInTypePosition(source, start)) {
      return undefined;
    }
    index = skipTrivia(source, index + 1);
    return readQuotedString(source, index)?.value;
  }

  const clauseStart = index;
  while (index < source.length) {
    if (source.startsWith('//', index)) {
      index = skipLineComment(source, index);
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = skipBlockComment(source, index);
      continue;
    }
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      index = skipQuotedLiteral(source, index);
      continue;
    }
    if (
      source.startsWith('from', index) &&
      !isIdentifierChar(source[index - 1]) &&
      !isIdentifierChar(source[index + 'from'.length])
    ) {
      if (
        !importClauseHasRuntimeBinding(source.slice(clauseStart, index), {
          emptyNamedCounts: false,
        })
      ) {
        return undefined;
      }
      index = skipTrivia(source, index + 'from'.length);
      return readQuotedString(source, index)?.value;
    }
    if (char === ';') {
      return undefined;
    }
    index += 1;
  }

  return undefined;
};

const reExportDeclarationSpecifier = (
  source: string,
  start: number
): string | undefined => {
  let index = skipTrivia(source, start + 'export'.length);
  if (
    source.startsWith('type', index) &&
    !isIdentifierChar(source[index + 'type'.length])
  ) {
    return undefined;
  }

  const clauseStart = index;
  while (index < source.length) {
    if (source.startsWith('//', index)) {
      index = skipLineComment(source, index);
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = skipBlockComment(source, index);
      continue;
    }
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      index = skipQuotedLiteral(source, index);
      continue;
    }
    if (char === '}') {
      const next = skipTrivia(source, index + 1);
      if (
        !source.startsWith('from', next) ||
        isIdentifierChar(source[next + 'from'.length])
      ) {
        return undefined;
      }
      index = next;
      continue;
    }
    if (
      source.startsWith('from', index) &&
      !isIdentifierChar(source[index - 1]) &&
      !isIdentifierChar(source[index + 'from'.length])
    ) {
      if (!importClauseHasRuntimeBinding(source.slice(clauseStart, index))) {
        return undefined;
      }
      index = skipTrivia(source, index + 'from'.length);
      return readQuotedString(source, index)?.value;
    }
    if (char === ';') {
      return undefined;
    }
    index += 1;
  }

  return undefined;
};

const maskSource = (source: string, options: { strings: boolean }): string => {
  const output = [...source];
  let index = 0;

  const maskRange = (start: number, end: number): void => {
    for (let cursor = start; cursor < end; cursor += 1) {
      if (output[cursor] !== '\n') {
        output[cursor] = ' ';
      }
    }
  };

  const skipQuoted = (quote: '"' | "'" | '`'): void => {
    const start = index;
    index += 1;
    while (index < source.length) {
      if (source[index] === '\\') {
        index += 2;
        continue;
      }
      if (source[index] === quote) {
        index += 1;
        break;
      }
      index += 1;
    }
    if (options.strings) {
      maskRange(start, index);
    }
  };

  while (index < source.length) {
    if (source.startsWith('//', index)) {
      const end = source.indexOf('\n', index + 2);
      const stop = end === -1 ? source.length : end;
      maskRange(index, stop);
      index = stop;
      continue;
    }
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2);
      const stop = end === -1 ? source.length : end + 2;
      maskRange(index, stop);
      index = stop;
      continue;
    }
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      skipQuoted(char);
      continue;
    }
    index += 1;
  }

  return output.join('');
};

const matchStartsWithAnyKeyword = (
  maskedSource: string,
  match: RegExpMatchArray,
  keywords: readonly string[]
): boolean => {
  const index = match.index ?? 0;
  return keywords.some(
    (keyword) =>
      maskedSource.startsWith(keyword, index) &&
      !isIdentifierChar(maskedSource[index - 1]) &&
      !isIdentifierChar(maskedSource[index + keyword.length])
  );
};

const importsSpecifier = (
  source: string,
  specifier: string,
  options: { includeReExports?: boolean; requireImportBinding?: boolean } = {}
): boolean => {
  const includeReExports = options.includeReExports ?? true;
  const importSpecifier = options.requireImportBinding
    ? boundImportDeclarationSpecifier
    : importDeclarationSpecifier;
  let index = 0;
  while (index < source.length) {
    const skippedIndex = skipImportScanIgnoredToken(source, index);
    if (skippedIndex !== undefined) {
      index = skippedIndex;
      continue;
    }

    if (
      source.startsWith('import', index) &&
      !isIdentifierChar(source[index - 1]) &&
      previousNonWhitespaceChar(source, index) !== '.' &&
      !isIdentifierChar(source[index + 'import'.length])
    ) {
      if (importSpecifier(source, index) === specifier) {
        return true;
      }
      index += 'import'.length;
      continue;
    }
    if (
      includeReExports &&
      source.startsWith('export', index) &&
      !isIdentifierChar(source[index - 1]) &&
      !isIdentifierChar(source[index + 'export'.length])
    ) {
      if (reExportDeclarationSpecifier(source, index) === specifier) {
        return true;
      }
      index += 'export'.length;
      continue;
    }
    index += 1;
  }

  return false;
};

const pathsImporting = (
  sourceFiles: readonly string[],
  specifier: string,
  options?: { includeReExports?: boolean; requireImportBinding?: boolean }
): readonly string[] =>
  sourceFiles.filter((filePath) =>
    importsSpecifier(readFileSync(filePath, 'utf8'), specifier, options)
  );

const staticImportClauseForSpecifier = (
  source: string,
  start: number,
  specifier: string
): string | undefined => {
  let index = skipTrivia(source, start + 'import'.length);
  if (
    source.startsWith('type', index) &&
    !isIdentifierChar(source[index + 'type'.length])
  ) {
    return undefined;
  }
  if (readQuotedString(source, index) || source[index] === '(') {
    return undefined;
  }

  const clauseStart = index;
  while (index < source.length) {
    if (source.startsWith('//', index)) {
      index = skipLineComment(source, index);
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = skipBlockComment(source, index);
      continue;
    }
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      index = skipQuotedLiteral(source, index);
      continue;
    }
    if (
      source.startsWith('from', index) &&
      !isIdentifierChar(source[index - 1]) &&
      !isIdentifierChar(source[index + 'from'.length])
    ) {
      const clause = source.slice(clauseStart, index);
      if (!importClauseHasRuntimeBinding(clause)) {
        return undefined;
      }
      index = skipTrivia(source, index + 'from'.length);
      return readQuotedString(source, index)?.value === specifier
        ? clause
        : undefined;
    }
    if (char === ';') {
      return undefined;
    }
    index += 1;
  }

  return undefined;
};

const staticImportClausesForSpecifier = (
  source: string,
  specifier: string
): readonly string[] => {
  const clauses: string[] = [];
  let index = 0;
  while (index < source.length) {
    if (source.startsWith('//', index)) {
      index = skipLineComment(source, index);
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = skipBlockComment(source, index);
      continue;
    }
    const char = source[index];
    if (char === '"' || char === "'" || char === '`') {
      index = skipQuotedLiteral(source, index);
      continue;
    }
    if (
      source.startsWith('import', index) &&
      !isIdentifierChar(source[index - 1]) &&
      !isIdentifierChar(source[index + 'import'.length])
    ) {
      const clause = staticImportClauseForSpecifier(source, index, specifier);
      if (clause) {
        clauses.push(clause);
      }
      index += 'import'.length;
      continue;
    }
    index += 1;
  }

  return clauses;
};

const namedImportBindings = (
  source: string,
  specifier: string,
  exportedName: string
): readonly string[] => {
  const namedBindings: string[] = [];
  const namespaceBindings: string[] = [];
  for (const clause of staticImportClausesForSpecifier(source, specifier)) {
    const code = maskSource(clause, { strings: false });
    const namespaceImport =
      /(?:^|,)\s*\*\s+as\s+(?<local>[A-Za-z_$][\w$]*)(?:\s*$|,)/u.exec(
        code
      )?.groups;
    if (namespaceImport?.['local']) {
      namespaceBindings.push(`${namespaceImport['local']}.${exportedName}`);
    }

    const namedImports = /\{(?<imports>[\s\S]*?)\}/u.exec(code)?.groups?.[
      'imports'
    ];
    if (!namedImports) {
      continue;
    }

    for (const item of namedImports.split(',')) {
      const specifierText = item.trim();
      if (specifierText.length === 0 || specifierText.startsWith('type ')) {
        continue;
      }

      const imported =
        /^(?<imported>[A-Za-z_$][\w$]*)(?:\s+as\s+(?<local>[A-Za-z_$][\w$]*))?$/u.exec(
          specifierText
        )?.groups;
      if (imported?.['imported'] === exportedName) {
        namedBindings.push(imported['local'] ?? imported['imported']);
      }
    }
  }

  return [...new Set([...namedBindings, ...namespaceBindings])];
};

const dynamicImportNamespaceBindings = (
  source: string,
  specifier: string
): readonly string[] => {
  const code = maskSource(source, { strings: false });
  const stringsMaskedCode = maskSource(source, { strings: true });
  const escapedSpecifier = escapeRegExp(specifier);
  const pattern = new RegExp(
    `\\bconst\\s+(?<local>[A-Za-z_$][\\w$]*)(?:\\s*:\\s*[^=;]+)?\\s*=\\s*await\\s+import\\s*\\(\\s*['"]${escapedSpecifier}['"]\\s*\\)`,
    'gu'
  );

  return [...code.matchAll(pattern)]
    .filter((match) =>
      matchStartsWithAnyKeyword(stringsMaskedCode, match, ['const'])
    )
    .map((match) => match.groups?.['local'])
    .filter((local): local is string => local !== undefined);
};

const topLevelNamespaceAliases = (
  ast: AstNode,
  namespaceBindings: ReadonlySet<string>
): readonly string[] => {
  if (ast.type !== 'Program') {
    return [];
  }

  const aliases = new Set(namespaceBindings);
  const body = (ast as unknown as { body?: readonly AstNode[] }).body ?? [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const statement of body) {
      if (statement.type !== 'VariableDeclaration') {
        continue;
      }
      if (statement['kind'] !== 'const') {
        continue;
      }
      const declarations =
        (statement as unknown as { declarations?: readonly AstNode[] })
          .declarations ?? [];
      for (const declaration of declarations) {
        const declarator = declaration as unknown as {
          id?: AstNode;
          init?: AstNode;
        };
        const local = identifierName(declarator.id);
        const sourceBinding = identifierName(declarator.init);
        if (
          local &&
          sourceBinding &&
          aliases.has(sourceBinding) &&
          !aliases.has(local)
        ) {
          aliases.add(local);
          changed = true;
        }
      }
    }
  }

  return [...aliases].filter((binding) => !namespaceBindings.has(binding));
};

interface DynamicNamedImportBinding {
  readonly imported: string;
  readonly local: string;
}

const closingDestructuringBrace = (
  source: string,
  openingBrace: number
): number | undefined => {
  let depth = 0;
  for (let index = openingBrace; index < source.length; index += 1) {
    const skippedIndex = skipImportScanIgnoredToken(source, index);
    if (skippedIndex !== undefined) {
      index = skippedIndex - 1;
      continue;
    }
    const char = source[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return undefined;
};

const splitDestructuringBindings = (source: string): readonly string[] => {
  const bindings: string[] = [];
  let start = 0;
  let depth = 0;
  for (let index = 0; index < source.length; index += 1) {
    const skippedIndex = skipImportScanIgnoredToken(source, index);
    if (skippedIndex !== undefined) {
      index = skippedIndex - 1;
      continue;
    }
    const char = source[index];
    if (char === '{' || char === '[' || char === '(') {
      depth += 1;
    } else if (char === '}' || char === ']' || char === ')') {
      depth = Math.max(0, depth - 1);
    } else if (char === ',' && depth === 0) {
      bindings.push(source.slice(start, index));
      start = index + 1;
    }
  }
  bindings.push(source.slice(start));
  return bindings;
};

const dynamicImportNamedBindings = (
  source: string,
  specifier: string
): readonly DynamicNamedImportBinding[] => {
  const code = maskSource(source, { strings: false });
  const stringsMaskedCode = maskSource(source, { strings: true });
  const escapedSpecifier = escapeRegExp(specifier);
  const bindings: DynamicNamedImportBinding[] = [];
  const declarationPattern = /\bconst\s*\{/gu;
  const assignmentPattern = new RegExp(
    `^\\s*(?::\\s*typeof\\s+import\\s*\\(\\s*['"]${escapedSpecifier}['"]\\s*\\))?\\s*=\\s*(?:await\\s+)?import\\s*\\(\\s*['"]${escapedSpecifier}['"]\\s*\\)`,
    'u'
  );

  for (const match of code.matchAll(declarationPattern)) {
    if (!matchStartsWithAnyKeyword(stringsMaskedCode, match, ['const'])) {
      continue;
    }

    const openingBrace = (match.index ?? 0) + match[0].lastIndexOf('{');
    const closingBrace = closingDestructuringBrace(code, openingBrace);
    if (
      closingBrace === undefined ||
      !assignmentPattern.test(code.slice(closingBrace + 1))
    ) {
      continue;
    }

    const namedImports = code.slice(openingBrace + 1, closingBrace);
    for (const item of splitDestructuringBindings(namedImports)) {
      const specifierText = item.trim();
      if (specifierText.length === 0 || specifierText.startsWith('...')) {
        continue;
      }

      const imported =
        /^(?<imported>[A-Za-z_$][\w$]*)(?:\s*:\s*(?<local>[A-Za-z_$][\w$]*))?(?:\s*=.*)?$/u.exec(
          specifierText
        )?.groups;
      if (imported?.['imported']) {
        bindings.push({
          imported: imported['imported'],
          local: imported['local'] ?? imported['imported'],
        });
      }
    }
  }

  return bindings;
};

const dynamicImportNamedLocals = (
  source: string,
  specifier: string,
  exportedName: string
): readonly string[] =>
  dynamicImportNamedBindings(source, specifier)
    .filter((binding) => binding.imported === exportedName)
    .map((binding) => binding.local);

interface LocalValueExport {
  readonly identifier: string;
  readonly sourcePath: string;
}

interface LocalReexport {
  readonly identifier: string;
  readonly specifier: string;
  readonly typeOnly: boolean;
}

interface LocalImport {
  readonly identifier: string;
  readonly specifier: string;
  readonly typeOnly: boolean;
}

interface NamedExportItem {
  readonly local: string;
  readonly name: string;
  readonly typeOnly: boolean;
}

const parseNamedExportItem = (
  item: string,
  declarationTypeOnly: boolean
): NamedExportItem | undefined => {
  const trimmedItem = item.trim();
  if (!trimmedItem) {
    return undefined;
  }

  const itemTypeOnly = declarationTypeOnly || trimmedItem.startsWith('type ');
  const specifierText = trimmedItem.replace(/^type\s+/u, '');
  const exported =
    /^(?<local>[A-Za-z_$][\w$]*)(?:\s+as\s+(?<name>[A-Za-z_$][\w$]*))?$/u.exec(
      specifierText
    )?.groups;
  if (!exported?.['local']) {
    return undefined;
  }

  return {
    local: exported['local'],
    name: exported['name'] ?? exported['local'],
    typeOnly: itemTypeOnly,
  };
};

const declaresValueBinding = (source: string, identifier: string): boolean => {
  const code = maskSource(source, { strings: true });
  const escapedIdentifier = escapeRegExp(identifier);
  return new RegExp(
    `\\b(?:export\\s+)?(?:(?:async\\s+)?function|const|let|var|class|enum)\\s+${escapedIdentifier}\\b`,
    'u'
  ).test(code);
};

const declaresValueExport = (source: string, identifier: string): boolean => {
  const code = maskSource(source, { strings: true });
  const escapedIdentifier = escapeRegExp(identifier);
  return new RegExp(
    `\\bexport\\s+(?:(?:async\\s+)?function|const|let|var|class|enum)\\s+${escapedIdentifier}\\b`,
    'u'
  ).test(code);
};

const sameFileValueExportLocal = (
  source: string,
  identifier: string
): string | undefined => {
  const code = maskSource(source, { strings: true });
  const pattern =
    /\bexport\s+(?<typeOnly>type\s+)?\{(?<exports>[\s\S]*?)\}(?!\s+from\b)/gu;

  for (const match of code.matchAll(pattern)) {
    const declarationTypeOnly = Boolean(match.groups?.['typeOnly']);
    const namedExports = match.groups?.['exports'] ?? '';
    for (const item of namedExports.split(',')) {
      const exported = parseNamedExportItem(item, declarationTypeOnly);
      if (!exported || exported.typeOnly || exported.name !== identifier) {
        continue;
      }

      return exported.local;
    }
  }

  return undefined;
};

const namedLocalImports = (
  source: string,
  identifier: string
): readonly LocalImport[] => {
  const code = maskSource(source, { strings: false });
  const stringsMaskedCode = maskSource(source, { strings: true });
  const imports: LocalImport[] = [];
  const pattern =
    /\bimport\s+(?<typeOnly>type\s+)?\{(?<imports>[\s\S]*?)\}\s+from\s+['"](?<specifier>[^'"]+)['"]/gu;

  for (const match of code.matchAll(pattern)) {
    if (!stringsMaskedCode.startsWith('import', match.index ?? 0)) {
      continue;
    }

    const specifier = match.groups?.['specifier'];
    if (!specifier?.startsWith('.')) {
      continue;
    }

    const namedImports = match.groups?.['imports'] ?? '';
    for (const item of namedImports.split(',')) {
      const trimmedItem = item.trim();
      if (!trimmedItem) {
        continue;
      }

      const itemTypeOnly =
        Boolean(match.groups?.['typeOnly']) || trimmedItem.startsWith('type ');
      const specifierText = trimmedItem.replace(/^type\s+/u, '');
      const imported =
        /^(?<imported>[A-Za-z_$][\w$]*)(?:\s+as\s+(?<local>[A-Za-z_$][\w$]*))?$/u.exec(
          specifierText
        )?.groups;
      if (
        !imported?.['imported'] ||
        (imported['local'] ?? imported['imported']) !== identifier
      ) {
        continue;
      }

      imports.push({
        identifier: imported['imported'],
        specifier,
        typeOnly: itemTypeOnly,
      });
    }
  }

  return imports;
};

const namedLocalReexports = (
  source: string,
  identifier: string
): readonly LocalReexport[] => {
  const code = maskSource(source, { strings: false });
  const stringsMaskedCode = maskSource(source, { strings: true });
  const exports: LocalReexport[] = [];
  const pattern =
    /\bexport\s+(?<typeOnly>type\s+)?\{(?<exports>[\s\S]*?)\}\s+from\s+['"](?<specifier>[^'"]+)['"]/gu;

  for (const match of code.matchAll(pattern)) {
    if (!matchStartsWithAnyKeyword(stringsMaskedCode, match, ['export'])) {
      continue;
    }

    const specifier = match.groups?.['specifier'];
    if (!specifier?.startsWith('.')) {
      continue;
    }

    const namedExports = match.groups?.['exports'] ?? '';
    for (const item of namedExports.split(',')) {
      const exported = parseNamedExportItem(
        item,
        Boolean(match.groups?.['typeOnly'])
      );
      if (!exported || exported.name !== identifier) {
        continue;
      }

      exports.push({
        identifier: exported.local,
        specifier,
        typeOnly: exported.typeOnly,
      });
    }
  }

  return exports;
};

const starLocalReexports = (source: string): readonly LocalReexport[] => {
  const code = maskSource(source, { strings: false });
  const stringsMaskedCode = maskSource(source, { strings: true });
  return [
    ...code.matchAll(
      /\bexport\s+(?<typeOnly>type\s+)?\*\s+from\s+['"](?<specifier>[^'"]+)['"]/gu
    ),
  ]
    .filter((match) =>
      matchStartsWithAnyKeyword(stringsMaskedCode, match, ['export'])
    )
    .map((match) => ({
      identifier: '',
      specifier: match.groups?.['specifier'] ?? '',
      typeOnly: Boolean(match.groups?.['typeOnly']),
    }))
    .filter((entry) => entry.specifier.startsWith('.'));
};

const resolveLocalModuleSpecifier = (
  sourcePath: string,
  specifier: string
): string | undefined => {
  const basePath = resolve(dirname(sourcePath), specifier);
  const candidates = [
    basePath,
    basePath.endsWith('.js') ? `${basePath.slice(0, -3)}.ts` : undefined,
    basePath.endsWith('.js') ? `${basePath.slice(0, -3)}.tsx` : undefined,
    basePath.endsWith('.mjs') ? `${basePath.slice(0, -4)}.mts` : undefined,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    join(basePath, 'index.ts'),
    join(basePath, 'index.tsx'),
  ].filter((candidate): candidate is string => candidate !== undefined);

  return candidates.find((candidate) => existsSync(candidate));
};

const resolveLocalValueExport = (
  sourcePath: string,
  identifier: string,
  visited = new Set<string>()
): LocalValueExport | undefined => {
  const normalizedSourcePath = normalizeRealPath(sourcePath);
  const visitKey = `${normalizedSourcePath}:${identifier}`;
  if (visited.has(visitKey)) {
    return undefined;
  }
  visited.add(visitKey);

  let source: string;
  try {
    source = readFileSync(normalizedSourcePath, 'utf8');
  } catch {
    return undefined;
  }

  if (declaresValueExport(source, identifier)) {
    return { identifier, sourcePath: normalizedSourcePath };
  }

  const sameFileLocal = sameFileValueExportLocal(source, identifier);
  if (sameFileLocal && declaresValueBinding(source, sameFileLocal)) {
    return { identifier: sameFileLocal, sourcePath: normalizedSourcePath };
  }
  if (sameFileLocal) {
    for (const localImport of namedLocalImports(source, sameFileLocal)) {
      if (localImport.typeOnly) {
        continue;
      }
      const targetPath = resolveLocalModuleSpecifier(
        normalizedSourcePath,
        localImport.specifier
      );
      const resolved =
        targetPath &&
        resolveLocalValueExport(targetPath, localImport.identifier, visited);
      if (resolved) {
        return resolved;
      }
    }
  }

  for (const reexport of namedLocalReexports(source, identifier)) {
    if (reexport.typeOnly) {
      continue;
    }
    const targetPath = resolveLocalModuleSpecifier(
      normalizedSourcePath,
      reexport.specifier
    );
    const resolved =
      targetPath &&
      resolveLocalValueExport(targetPath, reexport.identifier, visited);
    if (resolved) {
      return resolved;
    }
  }

  for (const reexport of starLocalReexports(source)) {
    if (reexport.typeOnly) {
      continue;
    }
    const targetPath = resolveLocalModuleSpecifier(
      normalizedSourcePath,
      reexport.specifier
    );
    const resolved =
      targetPath && resolveLocalValueExport(targetPath, identifier, visited);
    if (resolved) {
      return resolved;
    }
  }

  return undefined;
};

const findClosingParen = (source: string, openIndex: number): number => {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    if (source[index] === '(') {
      depth += 1;
      continue;
    }
    if (source[index] !== ')') {
      continue;
    }
    depth -= 1;
    if (depth === 0) {
      return index;
    }
  }

  return -1;
};

const previousNonWhitespace = (source: string, index: number): string => {
  let previousIndex = index - 1;
  while (previousIndex >= 0 && /\s/u.test(source[previousIndex] ?? '')) {
    previousIndex -= 1;
  }
  return source[previousIndex] ?? '';
};

const containsCall = (source: string, identifier: string): boolean => {
  const escapedIdentifier = escapeRegExp(identifier);
  const callPattern = new RegExp(`${escapedIdentifier}\\s*\\(`, 'gu');
  for (const match of source.matchAll(callPattern)) {
    const index = match.index ?? 0;
    if (
      !isIdentifierChar(source[index - 1]) &&
      previousNonWhitespace(source, index) !== '.'
    ) {
      return true;
    }
  }
  return false;
};

const promiseMethodNames = new Set(['then', 'catch', 'finally']);

const inlineDynamicImportMemberIsCalled = (
  source: string,
  specifier: string
): boolean => {
  const searchableCode = maskSource(source, { strings: false });
  const codePositions = maskSource(source, { strings: true });
  const escapedSpecifier = escapeRegExp(specifier);
  const pattern = new RegExp(
    `\\(\\s*await\\s+import\\s*\\(\\s*['"]${escapedSpecifier}['"]\\s*\\)\\s*\\)\\s*\\.\\s*(?<member>[A-Za-z_$][\\w$]*)\\s*\\(`,
    'gu'
  );
  return [...searchableCode.matchAll(pattern)].some(
    (match) =>
      codePositions[match.index ?? 0] !== ' ' &&
      !promiseMethodNames.has(match.groups?.['member'] ?? '')
  );
};

interface RuntimeImportBindings {
  readonly direct: readonly string[];
  readonly namespaces: readonly string[];
}

const staticRuntimeImportBindings = (
  source: string,
  specifier: string
): RuntimeImportBindings => {
  const direct = new Set<string>();
  const namespaces = new Set<string>();
  for (const clause of staticImportClausesForSpecifier(source, specifier)) {
    const importCode = maskSource(clause, { strings: false });
    const namespaceBinding =
      /(?:^|,)\s*\*\s+as\s+(?<local>[A-Za-z_$][\w$]*)(?:\s*$|,)/u.exec(
        importCode
      )?.groups?.['local'];
    if (namespaceBinding) {
      namespaces.add(namespaceBinding);
    }

    const namedImports = /\{(?<imports>[\s\S]*?)\}/u.exec(importCode)?.groups?.[
      'imports'
    ];
    for (const item of namedImports?.split(',') ?? []) {
      const trimmedItem = item.trim();
      const imported =
        /^(?<imported>[A-Za-z_$][\w$]*)(?:\s+as\s+(?<local>[A-Za-z_$][\w$]*))?$/u.exec(
          trimmedItem.replace(/^type\s+/u, '')
        )?.groups;
      if (!trimmedItem.startsWith('type ') && imported?.['imported']) {
        direct.add(imported['local'] ?? imported['imported']);
      }
    }

    const defaultBinding = /^(?<local>[A-Za-z_$][\w$]*)(?:\s*,|\s*$)/u.exec(
      importCode.trim()
    )?.groups?.['local'];
    if (defaultBinding) {
      direct.add(defaultBinding);
    }
  }

  return { direct: [...direct], namespaces: [...namespaces] };
};

interface RunnerCall {
  readonly arguments: readonly string[];
  readonly argumentNodes: readonly AstNode[];
}

const namespacedCalleeName = (
  callee: AstNode
): { readonly property: string; readonly receiver: string } | undefined => {
  if (
    (callee.type !== 'MemberExpression' &&
      callee.type !== 'StaticMemberExpression') ||
    callee['computed'] === true
  ) {
    return undefined;
  }
  const receiver = identifierName(callee['object'] as AstNode | undefined);
  const property = identifierName(callee['property'] as AstNode | undefined);
  return receiver && property ? { property, receiver } : undefined;
};

interface ProvenBindingCall {
  readonly arguments: readonly AstNode[];
  readonly end: number;
  readonly start: number;
}

const provenBindingCalls = (
  ast: AstNode,
  binding: string
): readonly ProvenBindingCall[] => {
  const calls: ProvenBindingCall[] = [];
  walkWithScopes(ast, (node, scopes) => {
    if (node.type !== 'CallExpression') {
      return;
    }
    const callee = node['callee'] as AstNode | undefined;
    if (!callee) {
      return;
    }

    const member = namespacedCalleeName(callee);
    const bare = identifierName(callee);
    const matches = member
      ? `${member.receiver}.${member.property}` === binding &&
        !isShadowed(member.receiver, scopes)
      : bare === binding && !isShadowed(binding, scopes);
    if (!matches) {
      return;
    }

    calls.push({
      arguments:
        (node as unknown as { arguments?: readonly AstNode[] }).arguments ?? [],
      end: node.end,
      start: node.start,
    });
  });
  return calls;
};

const provenNamespaceIsCalled = (ast: AstNode, binding: string): boolean => {
  let called = false;
  walkWithScopes(ast, (node, scopes) => {
    if (called || node.type !== 'CallExpression') {
      return;
    }
    const callee = node['callee'] as AstNode | undefined;
    const member = callee && namespacedCalleeName(callee);
    if (
      member?.receiver === binding &&
      !promiseMethodNames.has(member.property) &&
      !isShadowed(binding, scopes)
    ) {
      called = true;
    }
  });
  return called;
};

const runnerCallArguments = (
  source: string,
  runner: string,
  ast: AstNode
): readonly RunnerCall[] =>
  provenBindingCalls(ast, runner).map((call) => ({
    argumentNodes: call.arguments,
    arguments: call.arguments.map((argument) =>
      source.slice(argument.start, argument.end)
    ),
  }));

const argumentContainsProvenCall = (
  argument: AstNode | undefined,
  ast: AstNode,
  binding: string
): boolean =>
  argument !== undefined &&
  provenBindingCalls(ast, binding).some(
    (call) => call.start >= argument.start && call.end <= argument.end
  );

const importedRuntimeBindingIsCalled = (
  source: string,
  specifier: string,
  ast: AstNode
): boolean => {
  const staticBindings = staticRuntimeImportBindings(source, specifier);
  const directBindings = new Set([
    ...staticBindings.direct,
    ...dynamicImportNamedBindings(source, specifier).map(
      (binding) => binding.local
    ),
  ]);
  if (
    [...directBindings].some(
      (binding) => provenBindingCalls(ast, binding).length > 0
    )
  ) {
    return true;
  }

  const namespaceBindings = new Set([
    ...staticBindings.namespaces,
    ...dynamicImportNamespaceBindings(source, specifier),
  ]);
  for (const alias of topLevelNamespaceAliases(ast, namespaceBindings)) {
    namespaceBindings.add(alias);
  }
  return (
    [...namespaceBindings].some((binding) =>
      provenNamespaceIsCalled(ast, binding)
    ) || inlineDynamicImportMemberIsCalled(source, specifier)
  );
};

const isSentinelAdapterArgument = (argument: string): boolean =>
  /^(?:undefined|null|void\s*(?:0|\(0\)))$/u.test(argument.trim());

const runnerInvokesCasesFactory = (
  source: string,
  ast: AstNode,
  runner: string,
  casesFactory: string
): boolean =>
  runnerCallArguments(source, runner, ast).some((call) => {
    const args = call.arguments;
    const adapterArgument = args[0]?.trim();
    return (
      adapterArgument !== undefined &&
      adapterArgument.length > 0 &&
      !isSentinelAdapterArgument(adapterArgument) &&
      !argumentContainsProvenCall(call.argumentNodes[0], ast, casesFactory) &&
      call.argumentNodes
        .slice(1)
        .some((argument) =>
          argumentContainsProvenCall(argument, ast, casesFactory)
        )
    );
  });

const runnerInvokedWithAdapterArgument = (
  source: string,
  ast: AstNode,
  runner: string,
  casesFactories: readonly string[] = []
): boolean =>
  runnerCallArguments(source, runner, ast).some((call) => {
    const args = call.arguments;
    const adapterArgument = args[0]?.trim();
    return (
      adapterArgument !== undefined &&
      adapterArgument.length > 0 &&
      !isSentinelAdapterArgument(adapterArgument) &&
      casesFactories.every(
        (casesFactory) =>
          !argumentContainsProvenCall(call.argumentNodes[0], ast, casesFactory)
      )
    );
  });

const ownerRunnerDefaultsCasesFactory = (
  targetEntry: AdapterTargetCatalogEntry
): boolean => {
  const { conformance, testingExportTarget } = targetEntry;
  if (!conformance || !testingExportTarget) {
    return false;
  }

  const runnerExport = resolveLocalValueExport(
    testingExportTarget,
    conformance.runner
  );
  if (!runnerExport) {
    return false;
  }
  const casesFactoryExport = resolveLocalValueExport(
    testingExportTarget,
    conformance.casesFactory
  );
  const casesFactoryIdentifiers = [
    conformance.casesFactory,
    casesFactoryExport?.identifier,
  ].filter((identifier): identifier is string => identifier !== undefined);

  let source: string;
  try {
    source = readFileSync(runnerExport.sourcePath, 'utf8');
  } catch {
    return false;
  }

  const code = maskSource(source, { strings: true });
  const escapedRunner = escapeRegExp(runnerExport.identifier);
  const declarationPatterns = [
    new RegExp(
      `\\b(?:export\\s+)?(?:async\\s+)?function\\s+${escapedRunner}\\b`,
      'gu'
    ),
    new RegExp(
      `\\b(?:export\\s+)?(?:const|let|var)\\s+${escapedRunner}\\b\\s*(?::[^=;]*)?=`,
      'gu'
    ),
  ];

  for (const pattern of declarationPatterns) {
    for (const match of code.matchAll(pattern)) {
      const openIndex = code.indexOf('(', (match.index ?? 0) + match[0].length);
      if (openIndex === -1) {
        continue;
      }
      const closeIndex = findClosingParen(code, openIndex);
      if (closeIndex === -1) {
        continue;
      }

      const params = code.slice(openIndex + 1, closeIndex);
      if (
        params.includes('=') &&
        casesFactoryIdentifiers.some((identifier) =>
          containsCall(params, identifier)
        )
      ) {
        return true;
      }
    }
  }

  return false;
};

const runnerBindingProvesConformance = (
  source: string,
  ast: AstNode,
  targetEntry: AdapterTargetCatalogEntry,
  runnerBinding: string,
  casesFactoryBindings: readonly string[]
): boolean => {
  for (const casesFactoryBinding of casesFactoryBindings) {
    if (
      runnerInvokesCasesFactory(source, ast, runnerBinding, casesFactoryBinding)
    ) {
      return true;
    }
  }

  return (
    ownerRunnerDefaultsCasesFactory(targetEntry) &&
    runnerInvokedWithAdapterArgument(
      source,
      ast,
      runnerBinding,
      casesFactoryBindings
    )
  );
};

const provesConformance = (
  source: string,
  targetEntry: AdapterTargetCatalogEntry
): boolean => {
  const { conformance, testingImport } = targetEntry;
  if (
    !testingImport ||
    !importsSpecifier(source, testingImport, {
      includeReExports: false,
      requireImportBinding: true,
    })
  ) {
    return false;
  }

  const ast = parse('adapter-conformance.ts', source);
  if (!ast) {
    return false;
  }

  if (!conformance) {
    return importedRuntimeBindingIsCalled(source, testingImport, ast);
  }

  const runnerBindings = new Set(
    namedImportBindings(source, testingImport, conformance.runner)
  );
  const casesFactoryBindings = new Set(
    namedImportBindings(source, testingImport, conformance.casesFactory)
  );
  const dynamicRunnerBindings = dynamicImportNamedLocals(
    source,
    testingImport,
    conformance.runner
  );
  for (const dynamicRunnerBinding of dynamicRunnerBindings) {
    runnerBindings.add(dynamicRunnerBinding);
  }
  const dynamicCasesFactoryBindings = dynamicImportNamedLocals(
    source,
    testingImport,
    conformance.casesFactory
  );
  for (const dynamicCasesFactoryBinding of dynamicCasesFactoryBindings) {
    casesFactoryBindings.add(dynamicCasesFactoryBinding);
  }
  for (const namespaceBinding of dynamicImportNamespaceBindings(
    source,
    testingImport
  )) {
    runnerBindings.add(`${namespaceBinding}.${conformance.runner}`);
    casesFactoryBindings.add(`${namespaceBinding}.${conformance.casesFactory}`);
  }

  const namespaceBindings = new Set(
    [...runnerBindings]
      .filter((binding) => binding.endsWith(`.${conformance.runner}`))
      .map((binding) => binding.slice(0, -conformance.runner.length - 1))
  );
  for (const alias of topLevelNamespaceAliases(ast, namespaceBindings)) {
    runnerBindings.add(`${alias}.${conformance.runner}`);
    casesFactoryBindings.add(`${alias}.${conformance.casesFactory}`);
  }

  const allCasesFactoryBindings = [...casesFactoryBindings];
  return [...runnerBindings].some((runnerBinding) =>
    runnerBindingProvesConformance(
      source,
      ast,
      targetEntry,
      runnerBinding,
      allCasesFactoryBindings
    )
  );
};

const pathsProvingConformance = (
  sourceFiles: readonly string[],
  targetEntry: AdapterTargetCatalogEntry
): readonly string[] =>
  sourceFiles.filter((filePath) =>
    provesConformance(readFileSync(filePath, 'utf8'), targetEntry)
  );

const isTestFile = (filePath: string): boolean => {
  const normalizedPath = normalizePath(filePath);
  return (
    normalizedPath.includes('/__tests__/') ||
    normalizedPath.endsWith('.test.ts') ||
    normalizedPath.endsWith('.test-d.ts')
  );
};

const assertPackageExports = (
  workspace: WorkspacePackage,
  diagnostics: AdapterCheckDiagnostic[]
): void => {
  const packageName = workspace.manifest.name as string;
  for (const key of ['.', './package.json'] as const) {
    if (hasResolvableExport(workspace, key)) {
      continue;
    }
    diagnostics.push(
      diagnostic(
        workspace.packageJsonPath,
        packageName,
        'missing-package-export',
        `${packageName} must export "${key}" so adapter kit and consumers can resolve it.`
      )
    );
  }
};

const assertDependencyDirection = (
  workspace: WorkspacePackage,
  targetEntry: AdapterTargetCatalogEntry,
  diagnostics: AdapterCheckDiagnostic[]
): void => {
  const packageName = workspace.manifest.name as string;
  const dependencies = dependencyMap(workspace.manifest.dependencies);
  const devDependencies = dependencyMap(workspace.manifest.devDependencies);
  const optionalDependencies = dependencyMap(
    workspace.manifest.optionalDependencies
  );
  const peerDependencies = dependencyMap(workspace.manifest.peerDependencies);
  const devHasOwner = Object.hasOwn(devDependencies, targetEntry.ownerPackage);
  const peerHasOwner = Object.hasOwn(
    peerDependencies,
    targetEntry.ownerPackage
  );

  if (
    Object.hasOwn(dependencies, targetEntry.ownerPackage) ||
    Object.hasOwn(optionalDependencies, targetEntry.ownerPackage)
  ) {
    diagnostics.push(
      diagnostic(
        workspace.packageJsonPath,
        packageName,
        'dependency-direction',
        `${packageName} must peer-depend on ${targetEntry.ownerPackage}; runtime dependencies invert the adapter boundary.`,
        targetEntry.target,
        'extracted'
      )
    );
  }

  if (devHasOwner && !peerHasOwner) {
    diagnostics.push(
      diagnostic(
        workspace.packageJsonPath,
        packageName,
        'dependency-direction',
        `${packageName} must not hide ${targetEntry.ownerPackage} in devDependencies; declare the owner as a peer dependency.`,
        targetEntry.target,
        'extracted'
      )
    );
  }

  if (!peerHasOwner) {
    diagnostics.push(
      diagnostic(
        workspace.packageJsonPath,
        packageName,
        'dependency-direction',
        `${packageName} must declare ${targetEntry.ownerPackage} in peerDependencies for extracted adapter placement.`,
        targetEntry.target,
        'extracted'
      )
    );
  }
};

const assertToolingBoundary = (
  workspace: WorkspacePackage,
  sourceFiles: readonly string[],
  diagnostics: AdapterCheckDiagnostic[]
): void => {
  const packageName = workspace.manifest.name as string;
  if (runtimeDependencyNames(workspace.manifest).has(adapterKitPackageName)) {
    diagnostics.push(
      diagnostic(
        workspace.packageJsonPath,
        packageName,
        'tooling-boundary',
        `${packageName} must not depend on ${adapterKitPackageName}; adapter kit stays out of runtime adapter packages.`
      )
    );
  }

  const runtimeSourceFiles = sourceFiles.filter(
    (sourceFile) => !isTestFile(sourceFile)
  );
  const toolingImportPaths = pathsImporting(
    runtimeSourceFiles,
    adapterKitPackageName
  );
  for (const sourcePath of toolingImportPaths) {
    diagnostics.push(
      diagnostic(
        workspace.packageJsonPath,
        packageName,
        'tooling-boundary',
        `${packageName} imports ${adapterKitPackageName} from ${normalizePath(relative(workspace.packageRoot, sourcePath))}; adapters must not import the adapter kit engine.`
      )
    );
  }
};

/** The source files that an export owns: its folder, or its file and siblings. */
const sourceFilesOfExport = (
  workspace: WorkspacePackage,
  exportKey: string,
  sourceFiles: readonly string[]
): readonly string[] | undefined => {
  const exportTarget = resolvableExportTarget(workspace, exportKey);
  if (!exportTarget) {
    return undefined;
  }

  const normalizedTarget = normalizePath(exportTarget);
  const targetDir = normalizePath(dirname(normalizedTarget));
  if (normalizedTarget.endsWith('/index.ts')) {
    return sourceFiles.filter((sourceFile) =>
      normalizePath(sourceFile).startsWith(`${targetDir}/`)
    );
  }

  const targetStem = normalizedTarget.replace(/\.ts$/u, '');
  return sourceFiles.filter((sourceFile) => {
    const normalizedSourceFile = normalizePath(sourceFile);
    return (
      normalizedSourceFile === normalizedTarget ||
      normalizedSourceFile.startsWith(`${targetStem}.`) ||
      normalizedSourceFile.startsWith(`${targetStem}/`)
    );
  });
};

const sourceFilesForCandidate = (
  workspace: WorkspacePackage,
  candidate: AdapterCheckCandidate,
  sourceFiles: readonly string[]
): readonly string[] => {
  if (candidate.exportKey) {
    return (
      sourceFilesOfExport(workspace, candidate.exportKey, sourceFiles) ??
      sourceFiles
    );
  }

  // A test for a subpath adapter does not prove the package's root adapter.
  const subpathFiles = new Set(
    (trailSubpathAdapterMetadata(workspace.manifest) ?? []).flatMap(
      ({ exportKey }) =>
        sourceFilesOfExport(workspace, exportKey, sourceFiles) ?? []
    )
  );
  return sourceFiles.filter((sourceFile) => !subpathFiles.has(sourceFile));
};

const checkAdapterPackage = (
  workspace: WorkspacePackage,
  targetById: ReadonlyMap<string, AdapterTargetCatalogEntry>
): {
  readonly diagnostics: readonly AdapterCheckDiagnostic[];
  readonly subjects: readonly AdapterCheckSubject[];
} => {
  const packageName = workspace.manifest.name as string;
  const diagnostics: AdapterCheckDiagnostic[] = [];
  const placement = placementForWorkspace(workspace.workspacePath);
  const metadata = trailAdapterMetadata(workspace.manifest);
  const subpathMetadata = trailSubpathAdapterMetadata(workspace.manifest);

  if ((!placement || metadata === undefined) && subpathMetadata === undefined) {
    return { diagnostics: [], subjects: [] };
  }

  assertPackageExports(workspace, diagnostics);
  const sourceFiles = collectSourceFiles(join(workspace.packageRoot, 'src'));
  assertToolingBoundary(workspace, sourceFiles, diagnostics);

  const subjects: AdapterCheckSubject[] = [];
  const checkCandidate = (
    candidate: AdapterCheckCandidate
  ): AdapterCheckSubject | undefined => {
    if (
      candidate.exportKey &&
      !hasResolvableExport(workspace, candidate.exportKey)
    ) {
      diagnostics.push(
        diagnostic(
          workspace.packageJsonPath,
          candidate.packageName,
          'missing-package-export',
          `${packageName} must export "${candidate.exportKey}" so ${candidate.packageName} can be resolved as a subpath adapter.`,
          candidate.metadata.target,
          candidate.placement
        )
      );
    }

    const targetEntry = targetById.get(candidate.metadata.target);
    if (!targetEntry) {
      diagnostics.push(
        diagnostic(
          workspace.packageJsonPath,
          candidate.packageName,
          'unknown-adapter-target',
          `${candidate.packageName} declares unknown adapter target "${candidate.metadata.target}".`,
          candidate.metadata.target,
          candidate.placement
        )
      );
      return undefined;
    }

    if (
      candidate.placement === 'subpath' &&
      targetEntry.ownerPackage !== packageName
    ) {
      diagnostics.push(
        diagnostic(
          workspace.packageJsonPath,
          candidate.packageName,
          'invalid-adapter-metadata',
          `${candidate.packageName} declares target "${targetEntry.target}", but subpath adapters must live in the owner package ${targetEntry.ownerPackage}.`,
          targetEntry.target,
          candidate.placement
        )
      );
      return undefined;
    }

    if (!targetEntry.placements.includes(candidate.placement)) {
      diagnostics.push(
        diagnostic(
          workspace.packageJsonPath,
          candidate.packageName,
          'unsupported-placement',
          `${targetEntry.ownerPackage}:${targetEntry.target} does not support ${candidate.placement} adapter placement.`,
          targetEntry.target,
          candidate.placement
        )
      );
    }

    if (candidate.placement === 'extracted') {
      assertDependencyDirection(workspace, targetEntry, diagnostics);
    }

    const { conformance, testingImport } = targetEntry;
    const candidateSourceFiles = sourceFilesForCandidate(
      workspace,
      candidate,
      sourceFiles
    );
    const conformanceTestPaths = testingImport
      ? pathsProvingConformance(
          candidateSourceFiles.filter(isTestFile),
          targetEntry
        )
      : [];

    if (!testingImport) {
      diagnostics.push(
        diagnostic(
          workspace.packageJsonPath,
          candidate.packageName,
          'missing-owner-conformance',
          `${targetEntry.ownerPackage}:${targetEntry.target} must declare testingImport before adapters can prove conformance.`,
          targetEntry.target,
          candidate.placement
        )
      );
    } else if (conformanceTestPaths.length === 0) {
      const conformanceHint = conformance
        ? ` and call ${conformance.runner}(adapter, ${conformance.casesFactory}(...))`
        : '';
      diagnostics.push(
        diagnostic(
          workspace.packageJsonPath,
          candidate.packageName,
          'missing-conformance',
          `${candidate.packageName} must import ${testingImport} from a conformance test${conformanceHint}.`,
          targetEntry.target,
          candidate.placement
        )
      );
    }

    return {
      conformanceTestPaths,
      key: candidate.key,
      ownerPackage: targetEntry.ownerPackage,
      packageJsonPath: workspace.packageJsonPath,
      packageName: candidate.packageName,
      packageRoot: workspace.packageRoot,
      placement: candidate.placement,
      target: targetEntry.target,
      targetKey: targetEntry.key,
      ...(conformance?.adapterType
        ? { adapterType: conformance.adapterType }
        : {}),
      ...(testingImport ? { testingImport } : {}),
    };
  };

  if (placement && metadata !== undefined) {
    if (metadata === null) {
      diagnostics.push(
        diagnostic(
          workspace.packageJsonPath,
          packageName,
          'invalid-adapter-metadata',
          `${packageName} must declare trails.adapter as an object with a kebab-case target string.`,
          undefined,
          placement
        )
      );
    } else {
      const subject = checkCandidate({
        key: packageName,
        metadata,
        packageName,
        placement,
      });
      if (subject) {
        subjects.push(subject);
      }
    }
  }

  if (subpathMetadata === null) {
    diagnostics.push(
      diagnostic(
        workspace.packageJsonPath,
        packageName,
        'invalid-adapter-metadata',
        `${packageName} must declare trails.adapters as an object keyed by exported subpath, with each value declaring a kebab-case target string.`,
        undefined,
        'subpath'
      )
    );
  } else if (subpathMetadata !== undefined) {
    for (const subpathAdapter of subpathMetadata) {
      const subpathPackageName = `${packageName}/${subpathAdapter.exportKey.slice(2)}`;
      const targetEntry = targetById.get(subpathAdapter.target);
      const subpathPlacement =
        targetEntry?.ownerPackage === packageName
          ? 'subpath'
          : (placement ?? 'subpath');
      const subject = checkCandidate({
        exportKey: subpathAdapter.exportKey,
        key: subpathPackageName,
        metadata: subpathAdapter,
        packageName: subpathPackageName,
        placement: subpathPlacement,
      });
      if (subject) {
        subjects.push(subject);
      }
    }
  }

  return { diagnostics, subjects };
};

/**
 * Check every adapter in a workspace for valid metadata, exports and
 * conformance. Reads manifests and source files without importing the adapters.
 */
export const checkAdapters = (rootDir: string): AdapterCheckReport => {
  const catalog = deriveAdapterTargetCatalog(rootDir);
  const targetById = targetEntriesByTarget(catalog.targets);
  const diagnostics: AdapterCheckDiagnostic[] = [
    ...catalogDiagnostics(catalog),
  ];
  const subjects: AdapterCheckSubject[] = [];

  for (const workspace of workspacePackages(rootDir)) {
    const result = checkAdapterPackage(workspace, targetById);
    diagnostics.push(...result.diagnostics);
    subjects.push(...result.subjects);
  }

  const sortedSubjects = subjects.toSorted((left, right) =>
    left.key.localeCompare(right.key)
  );

  return {
    diagnostics,
    facts: adapterFacts(catalog.targets, sortedSubjects),
    subjects: sortedSubjects,
    targets: catalog.targets,
  };
};
