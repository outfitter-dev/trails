import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import {
  ConflictError,
  Result,
  ValidationError,
  zodToJsonSchema,
} from '@ontrails/core';
import type { AnyTrail, Topo } from '@ontrails/core';
import { deriveTopoGraph, deriveTopoGraphDiff } from '@ontrails/topography';
import type { TopoGraph, TopoGraphForceEntry } from '@ontrails/topography';
import {
  applySourceEdits,
  createSourceEdit,
  findConfigProperty,
  findTrailDefinitions,
  parse,
  parseWithDiagnostics,
} from '@ontrails/source';
import type { AstNode, SourceEdit } from '@ontrails/source';

import { readLifecycleSourceFile } from '../lifecycle-source-io.js';
import type { PlannedProjectOperation } from '../project-writes.js';
import type { ProjectFiles } from '../project-files.js';
import { withFreshAppLease, withOperatorRootDir } from './operator-context.js';
import { readPreviousCommittedTopo } from './topo-store-support.js';

export type LifecycleEntryKind = 'revision' | 'fork';
export type LifecycleStatusKind = 'deprecated' | 'archived';

export interface LifecycleCommandInput {
  readonly module?: string | undefined;
  readonly rootDir?: string | undefined;
  readonly target?: string | undefined;
}

export interface LifecycleWriteResult {
  readonly filePath: string;
  readonly trailId: string;
  readonly updated: boolean;
  readonly warnings?: readonly string[] | undefined;
}

export interface LifecycleReviseOptions {
  readonly dryRun?: boolean | undefined;
}

export interface LifecycleReviseResult extends LifecycleWriteResult {
  readonly dryRun: boolean;
  readonly plannedOperations: readonly PlannedProjectOperation[];
}

/** Refuse an edit that adds a syntax error the current source does not have. */
const checkLifecycleRewrite = (
  sourcePath: string,
  currentSource: string,
  nextSource: string
): Result<void, Error> => {
  const before = parseWithDiagnostics(sourcePath, currentSource).diagnostics;
  const after = parseWithDiagnostics(sourcePath, nextSource).diagnostics;
  return after.length > before.length
    ? Result.err(
        new ValidationError(
          `Could not edit ${sourcePath}: the result would not parse (${after[0]?.message ?? 'syntax error'}). The file is unchanged.`
        )
      )
    : Result.ok();
};

/** Replace one source file, and report the operations that did it. */
const writeLifecycleSource = (
  projectFiles: ProjectFiles,
  rootDir: string,
  sourcePath: string,
  currentSource: string,
  nextSource: string
): Result<readonly PlannedProjectOperation[], Error> => {
  const checked = checkLifecycleRewrite(sourcePath, currentSource, nextSource);
  if (checked.isErr()) {
    return checked;
  }
  const changes = projectFiles.open(rootDir);
  if (changes.isErr()) {
    return changes;
  }
  const written = changes.value.write(
    relative(resolve(rootDir), resolve(sourcePath)).replaceAll('\\', '/'),
    nextSource
  );
  if (written.isErr()) {
    return written;
  }
  const committed = changes.value.commit();
  return committed.isErr() ? committed : Result.ok(committed.value.operations);
};

const finalizeLifecycleRewrite = (
  projectFiles: ProjectFiles,
  params: {
    readonly currentSource: string;
    readonly dryRun: boolean;
    readonly nextSource: string;
    readonly rootDir: string;
    readonly sourcePath: string;
    readonly trailId: string;
    readonly warnings?: readonly string[] | undefined;
  }
): Result<LifecycleReviseResult, Error> => {
  const willWrite = params.nextSource !== params.currentSource;
  const operations = willWrite
    ? writeLifecycleSource(
        projectFiles,
        params.rootDir,
        params.sourcePath,
        params.currentSource,
        params.nextSource
      )
    : Result.ok([]);
  if (operations.isErr()) {
    return operations;
  }

  return Result.ok({
    dryRun: params.dryRun,
    filePath: params.sourcePath,
    plannedOperations: operations.value,
    trailId: params.trailId,
    updated: willWrite && !params.dryRun,
    ...(params.warnings === undefined ? {} : { warnings: params.warnings }),
  });
};

interface TrailSourceMatch {
  readonly config: AstNode;
  readonly source: string;
  readonly sourcePath: string;
}

interface ParsedVersionTarget {
  readonly trailId: string;
  readonly version?: number | undefined;
}

const managedSourceGlob = new Bun.Glob('src/**/*.ts');

const literal = (value: string): string => JSON.stringify(value);

const parseVersionTarget = (
  target: string
): Result<ParsedVersionTarget, Error> => {
  const separator = target.lastIndexOf('@');
  if (separator === -1) {
    return Result.ok({ trailId: target });
  }
  const trailId = target.slice(0, separator);
  const rawVersion = target.slice(separator + 1);
  const version = Number(rawVersion);
  if (
    trailId.length === 0 ||
    !Number.isInteger(version) ||
    version < 1 ||
    String(version) !== rawVersion
  ) {
    return Result.err(
      new ValidationError('Version target must use trail.id@positiveInteger')
    );
  }
  return Result.ok({ trailId, version });
};

const scanManagedSourceFiles = (rootDir: string): readonly string[] =>
  [...managedSourceGlob.scanSync({ cwd: rootDir, onlyFiles: true })]
    .map((path) => join(rootDir, path))
    .toSorted();

/** Unwrap `as const`, `satisfies`, and parentheses around an object literal. */
const objectExpression = (value: unknown): AstNode | undefined => {
  let node = value as AstNode | undefined;
  while (
    node?.type === 'ParenthesizedExpression' ||
    node?.type === 'TSAsExpression' ||
    node?.type === 'TSSatisfiesExpression'
  ) {
    node = node['expression'] as AstNode | undefined;
  }
  return node?.type === 'ObjectExpression' ? node : undefined;
};

const notUtf8Error = (filePath: string): ValidationError =>
  new ValidationError(
    `Cannot edit "${filePath}" because it is not valid UTF-8. Convert the file, then run the command again.`
  );

const findTrailSource = (
  rootDir: string,
  trailId: string
): Result<TrailSourceMatch, Error> => {
  let unreadableMention: string | undefined;
  for (const filePath of scanManagedSourceFiles(rootDir)) {
    if (!existsSync(filePath)) {
      continue;
    }
    const read = readLifecycleSourceFile(filePath);
    if (read.isErr()) {
      return read;
    }
    const { editable, source } = read.value;
    if (!source.includes(trailId)) {
      continue;
    }
    const ast = parse(filePath, source);
    const match =
      ast === null
        ? undefined
        : findTrailDefinitions(ast).find(
            (definition) =>
              definition.kind === 'trail' && definition.id === trailId
          );
    if (match === undefined) {
      // A lossy copy may not parse, so remember it in case no file matches.
      unreadableMention ??= editable ? undefined : filePath;
      continue;
    }
    if (!editable) {
      return Result.err(notUtf8Error(filePath));
    }
    const config = objectExpression(match.config);
    return config === undefined
      ? Result.err(
          new ValidationError(
            `Cannot edit ${trailId} in ${filePath}: its config must be an object literal`
          )
        )
      : Result.ok({ config, source, sourcePath: filePath });
  }

  return Result.err(
    unreadableMention === undefined
      ? new ValidationError(
          `Could not find source trail definition for ${trailId}`
        )
      : notUtf8Error(unreadableMention)
  );
};

/** Read a property's value as an expression, including method shorthand. */
const propertyValueText = (source: string, property: AstNode): string => {
  const value = property.value as AstNode;
  const text = source.slice(value.start, value.end);
  return property['method'] === true
    ? `${value['async'] === true ? 'async ' : ''}function${value['generator'] === true ? '*' : ''} ${text}`
    : text;
};

const replaceNode = (node: AstNode, replacement: string): SourceEdit =>
  createSourceEdit(node.start, node.end, replacement);

const hasTrailingComma = (
  source: string,
  object: AstNode,
  last: AstNode
): boolean =>
  // Only whitespace, comments, and one comma can follow the last property.
  source
    .slice(last.end, object.end - 1)
    .replaceAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
    .includes(',');

/** Add a property at the end of an object literal, on its own line if it can be. */
const appendProperty = (
  source: string,
  object: AstNode,
  indent: string,
  property: string
): readonly SourceEdit[] => {
  const close = object.end - 1;
  const last = (object['properties'] as readonly AstNode[]).at(-1);
  const comma =
    last === undefined || hasTrailingComma(source, object, last) ? '' : ',';
  const lineStart = source.lastIndexOf('\n', close - 1) + 1;
  const closesOwnLine =
    lineStart > object.start && source.slice(lineStart, close).trim() === '';
  const insertAt = closesOwnLine ? lineStart : close;
  const text = closesOwnLine
    ? `${indent}${property},\n`
    : `${/\s/.test(source[close - 1] ?? '') ? '' : ' '}${property} `;
  if (last === undefined || comma === '' || last.end === insertAt) {
    return [createSourceEdit(insertAt, insertAt, `${comma}${text}`)];
  }
  return [
    createSourceEdit(last.end, last.end, comma),
    createSourceEdit(insertAt, insertAt, text),
  ];
};

const coreNamedImportPattern =
  /import\s+(?<importKind>type\s+)?\{(?<imports>[^}]*)\}\s*from\s*['"]@ontrails\/core['"]/g;

const declaresRuntimeResultBinding = (specifier: string): boolean => {
  const trimmed = specifier.trim();
  if (trimmed.startsWith('type ')) {
    return false;
  }
  const [imported, local] = trimmed.split(/\s+as\s+/);
  return imported === 'Result' && (local === undefined || local === 'Result');
};

const hasDirectResultImport = (source: string): boolean => {
  for (const match of source.matchAll(coreNamedImportPattern)) {
    if (match.groups?.['importKind'] !== undefined) {
      continue;
    }
    const imports = match.groups?.['imports'];
    if (
      imports
        ?.split(',')
        .some((specifier) => declaresRuntimeResultBinding(specifier)) === true
    ) {
      return true;
    }
  }
  return false;
};

const missingResultImportWarning = (source: string): readonly string[] =>
  hasDirectResultImport(source)
    ? []
    : [
        'Fork implementation placeholder references Result.err, but this file does not import Result from @ontrails/core.',
      ];

const buildVersionEntry = (
  version: number,
  kind: LifecycleEntryKind,
  input: string,
  output: string,
  implementation: string | undefined
): string => {
  if (kind === 'fork') {
    return `    ${version}: {
      input: ${input},
      output: ${output},
      implementation: ${implementation ?? 'async () => Result.err(new Error("TODO: implement fork implementation"))'},
    },`;
  }

  return `    ${version}: {
      input: ${input},
      output: ${output},
      transpose: {
        input: ({ input }) => input as never,
        output: ({ output }) => output as never,
      },
    },`;
};

const insertVersionEntry = (
  match: TrailSourceMatch,
  entry: string
): Result<readonly SourceEdit[], Error> => {
  const property = findConfigProperty(match.config, 'versions');
  if (property === null) {
    return Result.ok(
      appendProperty(
        match.source,
        match.config,
        '  ',
        `versions: {\n${entry}\n  }`
      )
    );
  }
  const versions = objectExpression(property.value);
  if (versions === undefined) {
    return Result.err(
      new ValidationError(
        `Cannot edit versions in ${match.sourcePath}: it must be an object literal`
      )
    );
  }
  const insertAt = versions.start + 1;
  return Result.ok([createSourceEdit(insertAt, insertAt, `\n${entry}`)]);
};

const upsertCurrentVersion = (
  match: TrailSourceMatch,
  nextVersion: number
): SourceEdit => {
  const existing = findConfigProperty(match.config, 'version');
  if (existing !== null) {
    return replaceNode(existing, `version: ${nextVersion}`);
  }
  const insertAt = match.config.start + 1;
  return createSourceEdit(insertAt, insertAt, `\n  version: ${nextVersion},`);
};

export const reviseTrailSource = (
  projectFiles: ProjectFiles,
  rootDir: string,
  trail: AnyTrail,
  kind: LifecycleEntryKind,
  options?: LifecycleReviseOptions
): Result<LifecycleReviseResult, Error> => {
  const match = findTrailSource(rootDir, trail.id);
  if (match.isErr()) {
    return match;
  }
  const { config, source } = match.value;
  const input = findConfigProperty(config, 'input');
  const output = findConfigProperty(config, 'output');
  if (input === null || output === null) {
    return Result.err(
      new ValidationError(`Trail ${trail.id} must declare input and output`)
    );
  }

  // A spread or a computed key can hold these, and an added one would clash.
  for (const field of ['version', 'versions'] as const) {
    if (
      trail[field] !== undefined &&
      findConfigProperty(config, field) === null
    ) {
      return Result.err(
        new ValidationError(
          `Cannot edit ${field} in ${match.value.sourcePath}: declare it as a plain property of ${trail.id}`
        )
      );
    }
  }

  const currentVersion = trail.version ?? 1;
  const implementation = findConfigProperty(config, 'implementation');
  const usesForkPlaceholder = kind === 'fork' && implementation === null;
  const entryEdits = insertVersionEntry(
    match.value,
    buildVersionEntry(
      currentVersion,
      kind,
      propertyValueText(source, input),
      propertyValueText(source, output),
      implementation === null
        ? undefined
        : propertyValueText(source, implementation)
    )
  );
  if (entryEdits.isErr()) {
    return entryEdits;
  }
  const nextSource = applySourceEdits(source, [
    upsertCurrentVersion(match.value, currentVersion + 1),
    ...entryEdits.value,
  ]);
  return finalizeLifecycleRewrite(projectFiles, {
    currentSource: match.value.source,
    dryRun: options?.dryRun === true,
    nextSource,
    rootDir,
    sourcePath: match.value.sourcePath,
    trailId: trail.id,
    ...(usesForkPlaceholder
      ? { warnings: missingResultImportWarning(match.value.source) }
      : {}),
  });
};

interface ForkVersionEntryRewrite {
  readonly source: string;
  readonly usedPlaceholder: boolean;
}

const forkVersionEntry = (
  source: string,
  entry: AstNode
): ForkVersionEntryRewrite => {
  const forkImplementation =
    'implementation: async () => Result.err(new Error("TODO: implement fork implementation"))';
  const transpose = findConfigProperty(entry, 'transpose');
  if (transpose !== null) {
    return {
      source: applySourceEdits(source, [
        replaceNode(transpose, forkImplementation),
      ]),
      usedPlaceholder: true,
    };
  }
  if (findConfigProperty(entry, 'implementation') !== null) {
    return { source, usedPlaceholder: false };
  }
  return {
    source: applySourceEdits(
      source,
      appendProperty(source, entry, '      ', forkImplementation)
    ),
    usedPlaceholder: true,
  };
};

const statusBlock = (
  status: LifecycleStatusKind,
  input: {
    readonly migration?: readonly string[] | undefined;
    readonly note?: string | undefined;
    readonly reason?: string | undefined;
    readonly successor?: number | undefined;
  }
): string => {
  if (status === 'archived') {
    return `status: { state: 'archived'${input.reason ? `, reason: ${literal(input.reason)}` : ''} }`;
  }
  const migration =
    input.migration === undefined || input.migration.length === 0
      ? ''
      : `, migration: [${input.migration.map(literal).join(', ')}]`;
  const successor =
    input.successor === undefined ? '' : `, successor: ${input.successor}`;
  const note = input.note === undefined ? '' : `, note: ${literal(input.note)}`;
  return `status: { state: 'deprecated'${successor}${migration}${note} }`;
};

/** Find the object literal that declares one historical version. */
const findVersionEntry = (
  match: TrailSourceMatch,
  target: ParsedVersionTarget
): Result<AstNode, Error> => {
  const versions = objectExpression(
    findConfigProperty(match.config, 'versions')?.value
  );
  const property =
    versions === undefined
      ? null
      : findConfigProperty(versions, String(target.version));
  if (property === null) {
    return Result.err(
      new ValidationError(
        `Trail ${target.trailId} does not declare version ${target.version}`
      )
    );
  }
  const entry = objectExpression(property.value);
  return entry === undefined
    ? Result.err(
        new ValidationError(
          `Cannot edit version ${target.version} of ${target.trailId}: it must be an object literal`
        )
      )
    : Result.ok(entry);
};

export const setVersionStatusSource = (
  projectFiles: ProjectFiles,
  rootDir: string,
  target: ParsedVersionTarget,
  status: LifecycleStatusKind,
  input: {
    readonly migration?: readonly string[] | undefined;
    readonly note?: string | undefined;
    readonly reason?: string | undefined;
    readonly successor?: number | undefined;
  },
  options: { readonly dryRun: boolean }
): Result<LifecycleWriteResult, Error> => {
  if (target.version === undefined) {
    return Result.err(
      new ValidationError(
        'Deprecate requires an explicit trail.id@version target'
      )
    );
  }
  const match = findTrailSource(rootDir, target.trailId);
  if (match.isErr()) {
    return match;
  }
  const entry = findVersionEntry(match.value, target);
  if (entry.isErr()) {
    return entry;
  }
  const existing = findConfigProperty(entry.value, 'status');
  const nextStatus = statusBlock(status, input);
  const nextSource = applySourceEdits(
    match.value.source,
    existing === null
      ? appendProperty(match.value.source, entry.value, '      ', nextStatus)
      : [replaceNode(existing, nextStatus)]
  );
  if (nextSource === match.value.source) {
    return Result.ok({
      filePath: match.value.sourcePath,
      trailId: target.trailId,
      updated: false,
    });
  }
  const written = writeLifecycleSource(
    projectFiles,
    rootDir,
    match.value.sourcePath,
    match.value.source,
    nextSource
  );
  if (written.isErr()) {
    return written;
  }

  return Result.ok({
    filePath: match.value.sourcePath,
    trailId: target.trailId,
    updated: !options.dryRun,
  });
};

export const forkVersionEntrySource = (
  projectFiles: ProjectFiles,
  rootDir: string,
  target: ParsedVersionTarget,
  options?: LifecycleReviseOptions
): Result<LifecycleReviseResult, Error> => {
  if (target.version === undefined) {
    return Result.err(
      new ValidationError(
        'Forking a historical entry requires trail.id@version'
      )
    );
  }
  const match = findTrailSource(rootDir, target.trailId);
  if (match.isErr()) {
    return match;
  }
  const entry = findVersionEntry(match.value, target);
  if (entry.isErr()) {
    return entry;
  }
  const rewrite = forkVersionEntry(match.value.source, entry.value);
  return finalizeLifecycleRewrite(projectFiles, {
    currentSource: match.value.source,
    dryRun: options?.dryRun === true,
    nextSource: rewrite.source,
    rootDir,
    sourcePath: match.value.sourcePath,
    trailId: target.trailId,
    ...(rewrite.usedPlaceholder
      ? { warnings: missingResultImportWarning(match.value.source) }
      : {}),
  });
};

export const parseLifecycleTarget = parseVersionTarget;

export const withLifecycleApp = async <T>(
  input: LifecycleCommandInput,
  cwd: string | undefined,
  consume: (
    app: Topo,
    rootDir: string
  ) => Result<T, Error> | Promise<Result<T, Error>>
): Promise<Result<T, Error>> =>
  withOperatorRootDir(input, { cwd }, (rootDir) =>
    withFreshAppLease(input.module, rootDir, (lease) =>
      consume(lease.app, rootDir)
    )
  );

export const findLifecycleTrail = (
  app: Topo,
  trailId: string
): Result<AnyTrail, Error> => {
  const found = app.get(trailId);
  return found === undefined
    ? Result.err(new ValidationError(`Trail not found: ${trailId}`))
    : Result.ok(found as AnyTrail);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** JSON Schema arrays whose order says nothing about what they accept. */
const UNORDERED_SCHEMA_ARRAYS: ReadonlySet<string | undefined> = new Set([
  'anyOf',
  'enum',
  'required',
  'type',
]);

/** Serialize a schema so that two spellings of one meaning are equal. */
const canonicalSchemaJson = (value: unknown, key?: string): string => {
  if (Array.isArray(value)) {
    const items = value.map((item) => canonicalSchemaJson(item));
    const ordered = UNORDERED_SCHEMA_ARRAYS.has(key) ? items.toSorted() : items;
    return `[${ordered.join(',')}]`;
  }
  if (isRecord(value)) {
    const fields = Object.keys(value)
      .toSorted()
      .map(
        (name) =>
          `${JSON.stringify(name)}:${canonicalSchemaJson(value[name], name)}`
      );
    return `{${fields.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

const isSameSetInAnotherOrder = (
  left: readonly unknown[],
  right: readonly unknown[]
): boolean => {
  const before = left.map((option) => canonicalSchemaJson(option));
  const after = right.map((option) => canonicalSchemaJson(option));
  return (
    !Bun.deepEquals(before, after) &&
    Bun.deepEquals(before.toSorted(), after.toSorted())
  );
};

/**
 * Whether a union lists its options in another order.
 *
 * JSON Schema gives that order no meaning, so a topo diff ignores it. Zod
 * returns the first option that parses, so two orders can read one input
 * differently.
 */
const hasReorderedUnion = (left: unknown, right: unknown): boolean => {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.some((item, index) => hasReorderedUnion(item, right[index]));
  }
  if (!isRecord(left) || !isRecord(right)) {
    return false;
  }
  const { anyOf: before } = left;
  const { anyOf: after } = right;
  if (
    Array.isArray(before) &&
    Array.isArray(after) &&
    isSameSetInAnotherOrder(before, after)
  ) {
    return true;
  }
  return Object.keys(left).some((key) =>
    hasReorderedUnion(left[key], right[key])
  );
};

const deriveSchemaFacts = (
  trail: AnyTrail
): Pick<TopoGraph['entries'][number], 'input' | 'output'> => ({
  input: zodToJsonSchema(trail.input),
  ...(trail.output === undefined
    ? {}
    : { output: zodToJsonSchema(trail.output) }),
});

/** List how a trail's schemas differ between the lock and the source. */
const listUncompiledSchemaChanges = (
  trail: AnyTrail,
  committed: TopoGraph
): readonly string[] => {
  const locked = committed.entries.find(
    ({ id, kind }) => id === trail.id && kind === 'trail'
  );
  // A version that was never compiled has no committed contract to protect.
  if (!locked || (locked.version ?? 1) !== (trail.version ?? 1)) {
    return [];
  }
  const { input, output, ...rest } = locked;
  const source = deriveSchemaFacts(trail);
  // Compare this trail alone, so a draft elsewhere in the app does not matter.
  const diff = deriveTopoGraphDiff(
    { ...committed, entries: [locked] },
    { ...committed, entries: [{ ...rest, ...source }] }
  );
  return [
    ...diff.entries.flatMap(({ details }) => details),
    ...(hasReorderedUnion(input, source.input)
      ? ['Input union options are in another order']
      : []),
    ...(hasReorderedUnion(output, source.output)
      ? ['Output union options are in another order']
      : []),
  ];
};

/**
 * Refuse to revise a trail whose schemas changed since the last compile.
 *
 * `trails revise` copies the schemas in the source into the entry for the old
 * version. After an edit those are the new schemas, and callers of the old
 * version would break.
 */
export const checkTrailMatchesLock = async (
  rootDir: string,
  trail: AnyTrail
): Promise<Result<void, Error>> => {
  const committed = await readPreviousCommittedTopo(rootDir);
  const changes =
    committed === null ? [] : listUncompiledSchemaChanges(trail, committed);
  return changes.length === 0
    ? Result.ok()
    : Result.err(
        new ConflictError(
          [
            `Trail "${trail.id}" has schema changes that trails.lock does not have, so revising it now would save the new schemas as the old version.`,
            ...changes.map((change) => `- ${change}`),
            'To keep the committed contract as the old version, undo the schema edit, run `trails revise`, then make the edit again. If the old version should have these changes, run `trails compile` first.',
          ].join('\n')
        )
      );
};

export interface DoctorForceDetail extends TopoGraphForceEntry {
  readonly scope: 'entry' | 'graph';
}

export interface DoctorSummary {
  readonly archived: number;
  readonly deprecated: number;
  readonly forceDetails: readonly DoctorForceDetail[];
  readonly forceEvents: number;
  readonly mode: 'doctor';
  readonly trails: number;
  readonly versioned: number;
}

const doctorForceKey = (force: TopoGraphForceEntry): string =>
  JSON.stringify([
    force.kind,
    force.id,
    force.change,
    force.detail,
    force.reason,
    force.severity,
    force.source,
  ]);

const isDoctorForceEntry = (value: unknown): value is TopoGraphForceEntry =>
  isRecord(value) &&
  typeof value['acceptedAt'] === 'string' &&
  (value['change'] === 'modified' || value['change'] === 'removed') &&
  typeof value['detail'] === 'string' &&
  typeof value['id'] === 'string' &&
  (value['kind'] === 'entity' ||
    value['kind'] === 'trail' ||
    value['kind'] === 'signal' ||
    value['kind'] === 'resource') &&
  (value['reason'] === undefined || typeof value['reason'] === 'string') &&
  value['severity'] === 'breaking' &&
  value['source'] === 'trails compile --force';

const doctorForceEntries = (value: unknown): readonly TopoGraphForceEntry[] =>
  Array.isArray(value) ? value.filter(isDoctorForceEntry) : [];

const pushDoctorForceDetail = (
  details: DoctorForceDetail[],
  seen: Set<string>,
  force: TopoGraphForceEntry,
  scope: DoctorForceDetail['scope']
): void => {
  const key = doctorForceKey(force);
  if (seen.has(key)) {
    return;
  }
  seen.add(key);
  details.push({
    acceptedAt: force.acceptedAt,
    change: force.change,
    detail: force.detail,
    id: force.id,
    kind: force.kind,
    ...(force.reason === undefined ? {} : { reason: force.reason }),
    scope,
    severity: force.severity,
    source: force.source,
  });
};

const collectDoctorForceDetails = (
  graph: TopoGraph
): readonly DoctorForceDetail[] => {
  const details: DoctorForceDetail[] = [];
  const seen = new Set<string>();
  for (const entry of graph.entries) {
    for (const force of doctorForceEntries(entry.forces)) {
      pushDoctorForceDetail(details, seen, force, 'entry');
    }
  }
  for (const force of doctorForceEntries(graph.forces)) {
    pushDoctorForceDetail(details, seen, force, 'graph');
  }
  return details;
};

export const deriveDoctorSummary = (
  app: Topo,
  options?: { readonly forceGraph?: TopoGraph | null | undefined }
): DoctorSummary => {
  const graph = deriveTopoGraph(app);
  const forceDetails = collectDoctorForceDetails(options?.forceGraph ?? graph);
  let archived = 0;
  let deprecated = 0;
  let versioned = 0;
  for (const entry of graph.entries) {
    if (entry.kind !== 'trail') {
      continue;
    }
    if (entry.version !== undefined) {
      versioned += 1;
    }
    for (const version of Object.values(entry.versions ?? {})) {
      if (version.status?.state === 'archived') {
        archived += 1;
      } else if (version.status?.state === 'deprecated') {
        deprecated += 1;
      }
    }
  }
  return {
    archived,
    deprecated,
    forceDetails,
    forceEvents: forceDetails.length,
    mode: 'doctor',
    trails: app.list().length,
    versioned,
  };
};
