import { existsSync, statSync } from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from 'node:path';

import {
  NotFoundError,
  Result,
  ValidationError,
  deriveDraftReport,
  isDraftId,
  trail,
} from '@ontrails/core';
import type { Topo, TrailContext } from '@ontrails/core';
import {
  DRAFT_FILE_PREFIX,
  isDraftMarkedFile,
  stripDraftFileMarkers,
} from '@ontrails/warden';
import {
  decodeSourceText,
  extractStringOrTemplateLiteral,
  findStringLiterals,
  parse,
  parseWithDiagnostics,
  walk,
} from '@ontrails/source';
import { z } from 'zod';

import { projectFiles } from '../project-files.js';
import type { ProjectFiles } from '../project-files.js';
import { plannedProjectOperationSchema } from '../project-writes.js';
import type { PlannedProjectOperation } from '../project-writes.js';
import type { FreshAppLease } from './load-app.js';
import { tryLoadFreshAppLease } from './load-app.js';
import { findTopoPath } from './project.js';
import { resolveTrailRootDir } from './root-dir.js';

interface PromotionEdit {
  readonly end: number;
  readonly replacement: string;
  readonly start: number;
}

interface FileRename {
  readonly from: string;
  readonly to: string;
}

/** Directories that hold installed or generated files, at any depth. */
const UNMANAGED_DIRECTORIES = new Set(['.git', 'dist', 'node_modules']);

const isManagedSourceFile = (match: string): boolean =>
  !match.endsWith('.d.ts') &&
  !match
    .split(/[\\/]/u)
    .slice(0, -1)
    .some((segment) => UNMANAGED_DIRECTORIES.has(segment));

const collectTsFiles = (rootDir: string): string[] => {
  const files: string[] = [];
  for (const match of new Bun.Glob('**/*.{ts,tsx}').scanSync({
    cwd: rootDir,
    dot: false,
    onlyFiles: true,
  })) {
    if (isManagedSourceFile(match)) {
      files.push(join(rootDir, match));
    }
  }
  return files.toSorted();
};

const applyEdits = (
  sourceCode: string,
  edits: readonly PromotionEdit[]
): string => {
  let updated = sourceCode;
  for (const edit of [...edits].toSorted((a, b) => b.start - a.start)) {
    updated =
      updated.slice(0, edit.start) + edit.replacement + updated.slice(edit.end);
  }
  return updated;
};

const literalQuote = (raw: string): '"' | "'" | '`' => {
  const [first] = raw;
  return first === '"' || first === '`' ? first : "'";
};

const replaceQuotedLiteral = (
  sourceCode: string,
  start: number,
  end: number,
  nextValue: string
): string => {
  const quote = literalQuote(sourceCode.slice(start, end));
  const escaped = nextValue
    .replaceAll('\\', '\\\\')
    .replaceAll(quote, () => `\\${quote}`)
    .replaceAll('${', () => (quote === '`' ? '\\${' : '${'));
  return `${quote}${escaped}${quote}`;
};

const replaceIdLiterals = (
  sourceCode: string,
  filePath: string,
  fromId: string,
  toId: string
): { readonly changed: boolean; readonly nextSource: string } => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return { changed: false, nextSource: sourceCode };
  }

  const edits = findStringLiterals(ast, (value) => value === fromId).map(
    (match) => ({
      end: match.end,
      replacement: replaceQuotedLiteral(
        sourceCode,
        match.start,
        match.end,
        toId
      ),
      start: match.start,
    })
  );

  if (edits.length === 0) {
    return { changed: false, nextSource: sourceCode };
  }

  return {
    changed: true,
    nextSource: applyEdits(sourceCode, edits),
  };
};

const hasDraftIds = (sourceCode: string, filePath: string): boolean => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return sourceCode.includes(DRAFT_FILE_PREFIX);
  }
  return findStringLiterals(ast, (value) => isDraftId(value)).length > 0;
};

/**
 * Extensions an import may use to name a source file, including none.
 *
 * `./view.js` and `./view` name `view.ts` before `view.tsx`, so they do not
 * name the `.tsx` file while a `.ts` file with the same stem is there.
 */
const specifierExtensions = (
  filePath: string,
  sources: SourceFileMap
): readonly string[] => {
  if (!filePath.endsWith('.tsx')) {
    return ['.js', '.ts', ''];
  }
  return sources.has(filePath.replace(/\.tsx$/u, '.ts'))
    ? ['.jsx', '.tsx']
    : ['.js', '.jsx', '.tsx', ''];
};

const toRelativeModulePath = (
  fromFile: string,
  toFile: string,
  extension: string
): string => {
  const rel = relative(
    dirname(fromFile),
    toFile.replace(/\.tsx?$/u, extension)
  ).replaceAll('\\', '/');
  return rel.startsWith('.') ? rel : `./${rel}`;
};

const replaceLiteralValue = (
  sourceCode: string,
  filePath: string,
  currentValue: string,
  nextValue: string
): { readonly changed: boolean; readonly nextSource: string } => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return { changed: false, nextSource: sourceCode };
  }

  const edits: PromotionEdit[] = [];
  walk(ast, (node) => {
    // A lazy import can hold its path in backticks.
    if (extractStringOrTemplateLiteral(node) === currentValue) {
      const { end, start } = node;
      edits.push({
        end,
        replacement: replaceQuotedLiteral(sourceCode, start, end, nextValue),
        start,
      });
    }
  });

  if (edits.length === 0) {
    return { changed: false, nextSource: sourceCode };
  }

  return {
    changed: true,
    nextSource: applyEdits(sourceCode, edits),
  };
};

const collectOutputId = (app: Topo, id: string) =>
  app.get(id) ?? app.signals.get(id) ?? app.getResource(id);

const toRelativeOutputPath = (rootDir: string, filePath: string): string =>
  relative(rootDir, filePath).replaceAll('\\', '/');

const toProjectModulePath = (sourceImport: string): string =>
  sourceImport.startsWith('./')
    ? `./src/${sourceImport.slice(2)}`
    : sourceImport;

/**
 * IDs a promotion may write. This is wider than the scaffold's trail ID
 * grammar, because promotion also covers IDs that were written by hand, such
 * as `entity.notify-updated`, `entity/show`, or the store-scoped `store:x.a`.
 */
const ESTABLISHED_ID_PATTERN = /^[A-Za-z][\w-]*(?:[./:][\w-]+)*$/u;

interface PromotionRewriteState {
  readonly plannedOperations: readonly PlannedProjectOperation[];
  readonly renames: FileRename[];
  readonly updatedSourceFiles: Set<string>;
}

interface PromotionLoadState {
  readonly appModule: string | null;
  readonly loadError: string | null;
}

const validatePromotionInput = (input: {
  readonly fromId: string;
  readonly toId: string;
}): Result<void, ValidationError> => {
  if (!isDraftId(input.fromId)) {
    return Result.err(
      new ValidationError(
        `fromId must use the reserved draft prefix: "${input.fromId}"`
      )
    );
  }

  if (isDraftId(input.toId)) {
    return Result.err(
      new ValidationError(
        `toId must be established, not draft: "${input.toId}"`
      )
    );
  }

  if (!ESTABLISHED_ID_PATTERN.test(input.toId)) {
    return Result.err(
      new ValidationError(
        `toId must be segments of letters, digits, "_", or "-", joined by ".", "/", or ":", starting with a letter: "${input.toId}"`
      )
    );
  }

  return Result.ok();
};

const validatePromotionRoot = (
  rootDir: string
): Result<void, ValidationError> => {
  if (!existsSync(rootDir)) {
    return Result.err(
      new ValidationError(`rootDir does not exist: "${rootDir}"`)
    );
  }

  if (!statSync(rootDir).isDirectory()) {
    return Result.err(
      new ValidationError(`rootDir must be a directory: "${rootDir}"`)
    );
  }

  return Result.ok();
};

const resolveValidatedPromotionRoot = (
  input: {
    readonly fromId: string;
    readonly rootDir?: string | undefined;
    readonly toId: string;
  },
  ctx: { readonly cwd?: string | undefined }
): Result<string, ValidationError> => {
  const validation = validatePromotionInput(input);
  if (validation.isErr()) {
    return validation;
  }

  let rootDir: string;
  if (input.rootDir === undefined) {
    const cwdResult = resolveTrailRootDir(undefined, ctx.cwd);
    if (cwdResult.isErr()) {
      return cwdResult;
    }
    rootDir = resolve(cwdResult.value);
  } else if (isAbsolute(input.rootDir)) {
    rootDir = resolve(input.rootDir);
  } else {
    const cwdResult = resolveTrailRootDir(undefined, ctx.cwd);
    if (cwdResult.isErr()) {
      return cwdResult;
    }
    rootDir = resolve(cwdResult.value, input.rootDir);
  }
  const rootValidation = validatePromotionRoot(rootDir);
  if (rootValidation.isErr()) {
    return rootValidation;
  }

  return Result.ok(rootDir);
};

type SourceFileMap = Map<string, string>;

interface PromotionWrite {
  readonly content: string;
  readonly kind: 'write';
  readonly path: string;
}

type PromotionOperation =
  | PromotionWrite
  | ({ readonly kind: 'rename' } & FileRename);

const pushWriteOperation = (
  operations: PromotionOperation[],
  operation: PromotionWrite
): void => {
  for (let index = operations.length - 1; index >= 0; index -= 1) {
    const existing = operations[index];
    if (
      existing?.kind === 'rename' &&
      (existing.from === operation.path || existing.to === operation.path)
    ) {
      break;
    }
    if (existing?.kind === 'write' && existing.path === operation.path) {
      operations[index] = operation;
      return;
    }
  }

  operations.push(operation);
};

const readSourceFiles = async (
  filePaths: readonly string[]
): Promise<
  Result<
    { readonly sources: SourceFileMap; readonly undecodable: Set<string> },
    Error
  >
> => {
  const sources = new Map<string, string>();
  const undecodable = new Set<string>();
  for (const filePath of filePaths) {
    try {
      const bytes = await Bun.file(filePath).bytes();
      const source = decodeSourceText(bytes);
      if (source === null) {
        undecodable.add(filePath);
      }
      // A lossy copy still shows whether the promotion would need this file.
      sources.set(filePath, source ?? new TextDecoder().decode(bytes));
    } catch (error) {
      return Result.err(
        new ValidationError(
          `Cannot read source file "${filePath}"`,
          error instanceof Error ? { cause: error } : undefined
        )
      );
    }
  }
  return Result.ok({ sources, undecodable });
};

const undecodableSourceError = (filePath: string): ValidationError =>
  new ValidationError(
    `Cannot promote through "${filePath}" because it is not valid UTF-8. Convert the file, then run the promotion again.`
  );

/**
 * Whether a lossy copy that does not parse names something the promotion
 * changes. A lossy decode can break the syntax, so the AST may miss it.
 */
const isUnparsedReference = (
  filePath: string,
  source: string,
  fromId: string,
  renames: readonly FileRename[]
): boolean =>
  parseWithDiagnostics(filePath, source).diagnostics.length > 0 &&
  (['"', "'", '`'].some((quote) =>
    source.includes(`${quote}${fromId}${quote}`)
  ) ||
    renames.some((rename) =>
      source.includes(`/${basename(rename.from).replace(/\.tsx?$/u, '')}`)
    ));

/** Refuse a promotion that needs to write a file a UTF-8 round trip would change. */
const checkDecodableWrites = (params: {
  readonly fromId: string;
  readonly operations: readonly PromotionOperation[];
  readonly renames: readonly FileRename[];
  readonly sources: SourceFileMap;
  readonly undecodable: ReadonlySet<string>;
}): Result<void, Error> => {
  const { fromId, operations, renames, sources, undecodable } = params;
  const sourcePaths = new Map(
    renames.map((rename) => [rename.to, rename.from])
  );
  const targetPaths = new Map(
    renames.map((rename) => [rename.from, rename.to])
  );
  for (const filePath of undecodable) {
    const source = sources.get(targetPaths.get(filePath) ?? filePath) ?? '';
    if (isUnparsedReference(filePath, source, fromId, renames)) {
      return Result.err(undecodableSourceError(filePath));
    }
  }
  for (const operation of operations) {
    if (operation.kind !== 'write') {
      continue;
    }
    const filePath = sourcePaths.get(operation.path) ?? operation.path;
    if (undecodable.has(filePath)) {
      return Result.err(undecodableSourceError(filePath));
    }
  }
  return Result.ok();
};

const planPromotedSourceFiles = (
  filePaths: readonly string[],
  sources: SourceFileMap,
  fromId: string,
  toId: string,
  updatedSourceFiles: Set<string>,
  operations: PromotionOperation[]
): Result<void, Error> => {
  for (const filePath of filePaths) {
    const sourceCode = sources.get(filePath);
    if (sourceCode === undefined) {
      return Result.err(
        new ValidationError(`Cannot read source file "${filePath}"`)
      );
    }

    const replaced = replaceIdLiterals(sourceCode, filePath, fromId, toId);
    if (!replaced.changed) {
      continue;
    }

    sources.set(filePath, replaced.nextSource);
    pushWriteOperation(operations, {
      content: replaced.nextSource,
      kind: 'write',
      path: filePath,
    });
    updatedSourceFiles.add(filePath);
  }

  return Result.ok();
};

const buildPromotableFileRename = (
  filePath: string,
  fileName: string
): Result<FileRename | null, Error> => {
  const nextFileName = stripDraftFileMarkers(fileName);
  if (nextFileName === fileName) {
    return Result.ok(null);
  }

  const nextPath = join(dirname(filePath), nextFileName);
  if (nextPath !== filePath && existsSync(nextPath)) {
    return Result.err(
      new ValidationError(
        `Cannot promote draft file "${filePath}" because "${nextPath}" already exists.`
      )
    );
  }

  return Result.ok({ from: filePath, to: nextPath });
};

const collectPromotableFileRename = (
  filePath: string,
  sourceCode: string
): Result<FileRename | null, Error> => {
  if (!isDraftMarkedFile(filePath)) {
    return Result.ok(null);
  }

  const fileName = basename(filePath);
  if (!fileName) {
    return Result.ok(null);
  }

  if (hasDraftIds(sourceCode, filePath)) {
    return Result.ok(null);
  }

  return buildPromotableFileRename(filePath, fileName);
};

/** The path that shares a stem with `filePath`, `.ts` for `.tsx` and back. */
const toSiblingPath = (filePath: string): string =>
  filePath.endsWith('.tsx') ? filePath.slice(0, -1) : `${filePath}x`;

/**
 * Refuse a rename that puts a `.ts` and a `.tsx` file side by side.
 *
 * Both answer to `./view.js` and `./view`, and the `.ts` file wins. An import
 * could then name the other file without any error. A pair of drafts that was
 * side by side before the promotion keeps its meaning. Case is ignored between
 * renames, because `View.tsx` and `view.ts` share a stem on macOS and Windows.
 */
const validateRenameSiblings = (
  renames: readonly FileRename[]
): Result<void, Error> => {
  const sourceByTarget = new Map(
    renames.map(({ from, to }) => [to.toLowerCase(), from])
  );
  for (const { from, to } of renames) {
    const sibling = toSiblingPath(to);
    const siblingSource = sourceByTarget.get(sibling.toLowerCase());
    const collides =
      siblingSource === undefined
        ? existsSync(sibling)
        : siblingSource.toLowerCase() !== toSiblingPath(from).toLowerCase();
    if (collides) {
      return Result.err(
        new ValidationError(
          `Cannot promote draft file "${from}" to "${to}" beside "${sibling}", because an import such as "./${basename(to).replace(/\.tsx?$/u, '.js')}" could mean either file. Rename one of them first.`
        )
      );
    }
  }
  return Result.ok();
};

/** Validate that no two renames target the same path and no target already exists. */
const validateRenameTargets = (
  renames: readonly FileRename[]
): Result<void, Error> => {
  const targets = new Set<string>();
  for (const r of renames) {
    if (targets.has(r.to)) {
      return Result.err(
        new ValidationError(
          `Duplicate rename target "${r.to}" — multiple draft files would be renamed to the same path`
        )
      );
    }
    if (existsSync(r.to)) {
      return Result.err(
        new ValidationError(
          `Rename target "${r.to}" already exists — cannot overwrite`
        )
      );
    }
    targets.add(r.to);
  }
  return validateRenameSiblings(renames);
};

const collectFileRenames = (
  filePaths: readonly string[],
  sources: SourceFileMap
): Result<FileRename[], Error> => {
  const renames: FileRename[] = [];
  for (const filePath of filePaths) {
    const sourceCode = sources.get(filePath);
    if (sourceCode === undefined) {
      return Result.err(
        new ValidationError(`Cannot read source file "${filePath}"`)
      );
    }
    const renameResult = collectPromotableFileRename(filePath, sourceCode);
    if (renameResult.isErr()) {
      return renameResult;
    }
    if (renameResult.value !== null) {
      renames.push(renameResult.value);
    }
  }
  return Result.ok(renames);
};

const applyRenameEffects = (
  updatedSourceFiles: Set<string>,
  renames: readonly FileRename[]
): void => {
  for (const rename of renames) {
    if (updatedSourceFiles.delete(rename.from)) {
      updatedSourceFiles.add(rename.to);
    }
  }
};

const applySourceRenameEffects = (
  sources: SourceFileMap,
  renames: readonly FileRename[]
): void => {
  for (const rename of renames) {
    const sourceCode = sources.get(rename.from);
    if (sourceCode === undefined) {
      continue;
    }
    sources.delete(rename.from);
    sources.set(rename.to, sourceCode);
  }
};

const applyFilePathRenames = (
  filePaths: readonly string[],
  renames: readonly FileRename[]
): string[] => {
  const renamedBySource = new Map(
    renames.map((rename) => [rename.from, rename.to])
  );
  return filePaths.map((filePath) => renamedBySource.get(filePath) ?? filePath);
};

const applyRelativeImportRename = (
  sourceCode: string,
  filePath: string,
  rename: FileRename,
  extension: string
): { readonly changed: boolean; readonly sourceCode: string } => {
  const currentValue = toRelativeModulePath(filePath, rename.from, extension);
  const nextValue = toRelativeModulePath(filePath, rename.to, extension);
  if (currentValue === nextValue) {
    return { changed: false, sourceCode };
  }

  const replaced = replaceLiteralValue(
    sourceCode,
    filePath,
    currentValue,
    nextValue
  );
  if (!replaced.changed) {
    return { changed: false, sourceCode };
  }

  return { changed: true, sourceCode: replaced.nextSource };
};

const rewriteRelativeImportsForFile = (
  filePath: string,
  renames: readonly FileRename[],
  sourceCode: string,
  sources: SourceFileMap
): { readonly changed: boolean; readonly sourceCode: string } => {
  let nextSourceCode = sourceCode;
  let changed = false;

  for (const rename of renames) {
    for (const extension of specifierExtensions(rename.from, sources)) {
      const updated = applyRelativeImportRename(
        nextSourceCode,
        filePath,
        rename,
        extension
      );
      if (!updated.changed) {
        continue;
      }

      nextSourceCode = updated.sourceCode;
      changed = true;
    }
  }

  return { changed, sourceCode: nextSourceCode };
};

const planRelativeImportsForFile = (
  filePath: string,
  renames: readonly FileRename[],
  sources: SourceFileMap,
  operations: PromotionOperation[]
): Result<boolean, Error> => {
  const sourceCode = sources.get(filePath);
  if (sourceCode === undefined) {
    return Result.err(
      new ValidationError(`Cannot read source file "${filePath}"`)
    );
  }

  const updated = rewriteRelativeImportsForFile(
    filePath,
    renames,
    sourceCode,
    sources
  );
  if (updated.changed) {
    sources.set(filePath, updated.sourceCode);
    pushWriteOperation(operations, {
      content: updated.sourceCode,
      kind: 'write',
      path: filePath,
    });
    return Result.ok(true);
  }

  return Result.ok(false);
};

const planRelativeImports = (
  filePaths: readonly string[],
  renames: readonly FileRename[],
  sources: SourceFileMap,
  updatedSourceFiles: Set<string>,
  operations: PromotionOperation[]
): Result<void, Error> => {
  for (const filePath of filePaths) {
    const changed = planRelativeImportsForFile(
      filePath,
      renames,
      sources,
      operations
    );
    if (changed.isErr()) {
      return changed;
    }
    if (changed.value) {
      updatedSourceFiles.add(filePath);
    }
  }

  return Result.ok();
};

/** Name the draft IDs that do exist, so the caller can correct `fromId`. */
const missingDraftError = (
  fromId: string,
  rootDir: string,
  sources: SourceFileMap
): NotFoundError => {
  const draftIds = new Set<string>();
  for (const [filePath, sourceCode] of sources) {
    const ast = parse(filePath, sourceCode);
    if (!ast) {
      continue;
    }
    for (const { value } of findStringLiterals(ast, isDraftId)) {
      draftIds.add(value);
    }
  }
  const next =
    draftIds.size === 0
      ? 'There are no draft IDs there. Pass --root-dir to choose another project.'
      : `Run \`trails draft promote\` with one of these IDs: ${[...draftIds].toSorted().join(', ')}.`;
  return new NotFoundError(
    `No source file under "${rootDir}" contains the draft ID "${fromId}". ${next}`,
    { context: { draftIds: [...draftIds].toSorted(), fromId, rootDir } }
  );
};

/** Stage the whole promotion, then commit it as one change set. */
const writePromotion = (
  files: ProjectFiles,
  rootDir: string,
  operations: readonly PromotionOperation[]
): Result<readonly PlannedProjectOperation[], Error> => {
  const changes = files.open(rootDir);
  if (changes.isErr()) {
    return changes;
  }
  const toPath = (path: string): string => toRelativeOutputPath(rootDir, path);
  for (const operation of operations) {
    const staged =
      operation.kind === 'write'
        ? changes.value.write(toPath(operation.path), operation.content)
        : changes.value.rename(toPath(operation.from), toPath(operation.to));
    if (staged.isErr()) {
      return staged;
    }
  }
  const committed = changes.value.commit();
  return committed.isErr() ? committed : Result.ok(committed.value.operations);
};

const rewritePromotionState = async (
  files: ProjectFiles,
  rootDir: string,
  input: {
    readonly fromId: string;
    readonly renameFiles: boolean;
    readonly toId: string;
  }
): Promise<Result<PromotionRewriteState, Error>> => {
  const initialFiles = collectTsFiles(rootDir);
  const sourcesResult = await readSourceFiles(initialFiles);
  if (sourcesResult.isErr()) {
    return sourcesResult;
  }
  const { sources, undecodable } = sourcesResult.value;
  const operations: PromotionOperation[] = [];
  const updatedSourceFiles = new Set<string>();

  const rewritten = planPromotedSourceFiles(
    initialFiles,
    sources,
    input.fromId,
    input.toId,
    updatedSourceFiles,
    operations
  );
  if (rewritten.isErr()) {
    return rewritten;
  }

  const renamesResult = input.renameFiles
    ? collectFileRenames(initialFiles, sources)
    : Result.ok([] as FileRename[]);
  if (renamesResult.isErr()) {
    return renamesResult;
  }

  const valid = validateRenameTargets(renamesResult.value);
  if (valid.isErr()) {
    return valid;
  }

  for (const rename of renamesResult.value) {
    operations.push({ from: rename.from, kind: 'rename', to: rename.to });
  }

  applyRenameEffects(updatedSourceFiles, renamesResult.value);
  applySourceRenameEffects(sources, renamesResult.value);
  const importUpdates = planRelativeImports(
    applyFilePathRenames(initialFiles, renamesResult.value),
    renamesResult.value,
    sources,
    updatedSourceFiles,
    operations
  );
  if (importUpdates.isErr()) {
    return importUpdates;
  }

  const decodable = checkDecodableWrites({
    fromId: input.fromId,
    operations,
    renames: renamesResult.value,
    sources,
    undecodable,
  });
  if (decodable.isErr()) {
    return decodable;
  }

  if (operations.length === 0) {
    return Result.err(missingDraftError(input.fromId, rootDir, sources));
  }

  const plannedOperations = writePromotion(files, rootDir, operations);
  if (plannedOperations.isErr()) {
    return plannedOperations;
  }
  return Result.ok({
    plannedOperations: plannedOperations.value,
    renames: renamesResult.value,
    updatedSourceFiles,
  });
};

const resolvePromotionAppModule = async (
  input: {
    readonly appModule?: string | undefined;
  },
  rootDir: string
): Promise<string | null> => {
  const discoveredAppModule = await findTopoPath(rootDir);
  return (
    input.appModule ??
    (discoveredAppModule === null
      ? null
      : toProjectModulePath(discoveredAppModule))
  );
};

/**
 * Run `consume` while holding a fresh-load lease on `appModule`.
 *
 * @remarks
 * The lease deletes its on-disk mirror on release. Any Topo consumption that
 * may trigger deferred filesystem imports (for example inside a trail's
 * `implementation` or a lazy relative `import()`) must run before the lease is
 * released, otherwise those resolutions race the mirror teardown. Collapsing
 * consumption into the leased critical section keeps that contract
 * structural rather than relying on the caller to discover it.
 */
type LeaseAttempt =
  | {
      readonly ok: true;
      readonly lease: FreshAppLease;
    }
  | { readonly ok: false; readonly loadError: string };

const tryAcquireLease = async (
  appModule: string,
  rootDir: string
): Promise<LeaseAttempt> => {
  const loaded = await tryLoadFreshAppLease(appModule, rootDir);
  if (loaded.isErr()) {
    return { loadError: loaded.error.message, ok: false };
  }
  return { lease: loaded.value, ok: true };
};

const withVerifiedApp = async <T>(
  appModule: string | null,
  rootDir: string,
  consume: (app: Topo) => T | Promise<T>
): Promise<{ readonly load: PromotionLoadState; readonly value: T | null }> => {
  if (appModule === null) {
    return { load: { appModule, loadError: null }, value: null };
  }

  const attempt = await tryAcquireLease(appModule, rootDir);
  if (!attempt.ok) {
    return { load: { appModule, loadError: attempt.loadError }, value: null };
  }

  try {
    const value = await consume(attempt.lease.app);
    return { load: { appModule, loadError: null }, value };
  } finally {
    attempt.lease.release();
  }
};

const toRenamedFiles = (rootDir: string, renames: readonly FileRename[]) =>
  renames.map((rename) => ({
    from: toRelativeOutputPath(rootDir, rename.from),
    to: toRelativeOutputPath(rootDir, rename.to),
  }));

const toUpdatedFiles = (rootDir: string, updatedSourceFiles: Set<string>) =>
  [...updatedSourceFiles]
    .toSorted()
    .map((filePath) => toRelativeOutputPath(rootDir, filePath));

const buildUnverifiedPromotionMessage = (
  loadError: string | null,
  dryRun: boolean
): string => {
  if (dryRun) {
    return 'Promotion plan is valid. Re-run without dryRun to apply it.';
  }

  return loadError === null
    ? 'Promotion rewrote source files, but no topo entrypoint could be loaded for verification.'
    : `Promotion rewrote source files, but verification failed: ${loadError}`;
};

interface DraftPromotionReport {
  readonly appModule: string | null;
  readonly dryRun: boolean;
  readonly message: string;
  readonly plannedOperations: readonly PlannedProjectOperation[];
  readonly promotedEstablished: boolean;
  readonly remainingDraftIds: string[];
  readonly renamedFiles: ReturnType<typeof toRenamedFiles>;
  readonly updatedFiles: string[];
}

const buildUnverifiedPromotionResult = (
  rootDir: string,
  loadError: string | null,
  renames: readonly FileRename[],
  updatedSourceFiles: Set<string>,
  appModule: string | null,
  plannedOperations: readonly PlannedProjectOperation[],
  dryRun: boolean
): Result<DraftPromotionReport, never> =>
  Result.ok({
    appModule,
    dryRun,
    message: buildUnverifiedPromotionMessage(loadError, dryRun),
    plannedOperations,
    promotedEstablished: false,
    remainingDraftIds: [],
    renamedFiles: toRenamedFiles(rootDir, renames),
    updatedFiles: toUpdatedFiles(rootDir, updatedSourceFiles),
  });

const buildVerifiedPromotionResult = (
  rootDir: string,
  analysis: ReturnType<typeof deriveDraftReport>,
  promotedEstablished: boolean,
  renames: readonly FileRename[],
  updatedSourceFiles: Set<string>,
  appModule: string | null,
  plannedOperations: readonly PlannedProjectOperation[],
  toId: string
) => {
  const blockingFinding = analysis.findings.find(
    (finding) => finding.id === toId
  );

  return Result.ok({
    appModule,
    dryRun: false,
    message:
      blockingFinding?.message ??
      (promotedEstablished
        ? `Promoted "${toId}" is now established.`
        : `Promoted "${toId}" could not be verified as established.`),
    plannedOperations,
    promotedEstablished,
    remainingDraftIds: [...analysis.declaredDraftIds].toSorted(),
    renamedFiles: toRenamedFiles(rootDir, renames),
    updatedFiles: toUpdatedFiles(rootDir, updatedSourceFiles),
  });
};

const buildVerifiedPromotionResultFromApp = (
  rootDir: string,
  loadedApp: Topo,
  renames: readonly FileRename[],
  updatedSourceFiles: Set<string>,
  appModule: string | null,
  plannedOperations: readonly PlannedProjectOperation[],
  toId: string
) => {
  const analysis = deriveDraftReport(loadedApp);
  const promotedNode = collectOutputId(loadedApp, toId);
  const promotedEstablished =
    promotedNode !== undefined && !analysis.contaminatedIds.has(toId);

  return buildVerifiedPromotionResult(
    rootDir,
    analysis,
    promotedEstablished,
    renames,
    updatedSourceFiles,
    appModule,
    plannedOperations,
    toId
  );
};

const promoteDraftState = async (
  input: {
    readonly appModule?: string | undefined;
    readonly fromId: string;
    readonly renameFiles: boolean;
    readonly rootDir?: string | undefined;
    readonly toId: string;
  },
  ctx: TrailContext
) => {
  const rootDirResult = resolveValidatedPromotionRoot(input, ctx);
  if (rootDirResult.isErr()) {
    return rootDirResult;
  }

  const rewriteResult = await rewritePromotionState(
    projectFiles.from(ctx),
    rootDirResult.value,
    input
  );
  if (rewriteResult.isErr()) {
    return rewriteResult;
  }

  const { renames, updatedSourceFiles } = rewriteResult.value;
  const appModule = await resolvePromotionAppModule(input, rootDirResult.value);
  // Verification imports the app from disk, where a dry run writes nothing.
  if (ctx.dryRun === true) {
    return buildUnverifiedPromotionResult(
      rootDirResult.value,
      null,
      renames,
      updatedSourceFiles,
      appModule,
      rewriteResult.value.plannedOperations,
      true
    );
  }

  const { load, value } = await withVerifiedApp(
    appModule,
    rootDirResult.value,
    (loadedApp) =>
      buildVerifiedPromotionResultFromApp(
        rootDirResult.value,
        loadedApp,
        renames,
        updatedSourceFiles,
        appModule,
        rewriteResult.value.plannedOperations,
        input.toId
      )
  );

  const promotion: Result<DraftPromotionReport, never> =
    value ??
    buildUnverifiedPromotionResult(
      rootDirResult.value,
      load.loadError,
      renames,
      updatedSourceFiles,
      appModule,
      rewriteResult.value.plannedOperations,
      false
    );
  return promotion;
};

export const draftPromoteTrail = trail('draft.promote', {
  description:
    'Promote a draft id to an established id, rewrite inbound references, and verify the result against a fresh topo load.',
  // Stated because loading the app mirrors it to a temporary directory.
  dryRun: true,
  examples: [
    {
      error: 'ValidationError',
      input: {
        // warden-ignore-next-line
        fromId: '_draft.entity.prepare',
        renameFiles: true,
        rootDir: './__does_not_exist__/draft-promote-example',
        toId: 'entity.prepare',
      },
      name: 'Rejects a missing project root before any rewrite begins',
    },
  ],
  implementation: promoteDraftState,
  // `dryRun` used to be an input. Refuse it, so an old call cannot write.
  input: z.strictObject({
    appModule: z
      .string()
      .optional()
      .describe('Optional app module to verify after promotion'),
    fromId: z.string().describe('Draft id to promote'),
    renameFiles: z
      .boolean()
      .default(true)
      .describe('Rename draft-marked files that no longer contain draft ids'),
    rootDir: z.string().optional().describe('Project root directory'),
    toId: z
      .string()
      .describe('Established id to write in place of the draft id'),
  }),
  intent: 'write',
  output: z.object({
    appModule: z.string().nullable(),
    dryRun: z.boolean(),
    message: z.string(),
    plannedOperations: z.array(plannedProjectOperationSchema),
    promotedEstablished: z.boolean(),
    remainingDraftIds: z.array(z.string()),
    renamedFiles: z.array(
      z.object({
        from: z.string(),
        to: z.string(),
      })
    ),
    updatedFiles: z.array(z.string()),
  }),
  permit: { scopes: ['version:write'] },
  resources: [projectFiles],
});
