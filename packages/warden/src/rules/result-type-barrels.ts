/**
 * Bounded relative type-barrel resolution for `@ontrails/core`'s `Result` type.
 *
 * Traces direct `@ontrails/core` imports and bounded relative re-exports
 * (`export [type] { Result [as X] } from ...`, `export [type] * from ...`, and
 * same-file re-exports of proven `@ontrails/core` `Result` imports) while
 * refusing to treat local custom `Result` types as `@ontrails/core`'s `Result`.
 */
import {
  collectPatternBindingNames,
  getNodeBodyStatements,
  getNodeDeclaration,
  getNodeDeclarations,
  getNodeExported,
  getNodeId,
  getNodeImported,
  getNodeLocal,
  getNodeSource,
  getNodeSpecifiers,
  getNodeValue,
  identifierName,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';
import {
  loadParsedModuleAst,
  resolveRelativeImportPath,
} from './result-provenance-imports.js';

const MAX_TYPE_BARREL_DEPTH = 1;

const TYPE_SHADOW_DECLARATIONS = new Set([
  'ClassDeclaration',
  'TSEnumDeclaration',
  'TSImportEqualsDeclaration',
  'TSInterfaceDeclaration',
  'TSModuleDeclaration',
  'TSTypeAliasDeclaration',
]);

export interface ResultTypeInfo {
  /** Local type names (and `Namespace.Export` forms) proven to denote `@ontrails/core`'s `Result`. */
  readonly resultTypeNames: ReadonlySet<string>;
  /** Local imported identifier names that directly or transitively resolve to `@ontrails/core`'s `Result`. */
  readonly coreResultImportLocals: ReadonlySet<string>;
  /** Local namespace import names whose target module exports at least one `@ontrails/core` `Result` type. */
  readonly coreResultImportNamespaces: ReadonlySet<string>;
}

const exportedResultTypeCache = new Map<string, ReadonlySet<string>>();

/** Clear cached relative type-barrel resolutions between long-lived runs. */
export const clearResultTypeBarrelCache = (): void => {
  exportedResultTypeCache.clear();
};

const sourceString = (node: AstNode): string | null => {
  const value = getNodeValue(getNodeSource(node));
  return typeof value === 'string' ? value : null;
};

const specifierName = (node: AstNode | undefined): string | null => {
  const id = identifierName(node);
  if (id !== null) {
    return id;
  }
  const value = getNodeValue(node);
  return typeof value === 'string' ? value : null;
};

const collectLocalTypeShadows = (ast: AstNode): ReadonlySet<string> => {
  const shadowed = new Set<string>();
  for (const statement of getNodeBodyStatements(ast)) {
    const declaration =
      statement.type === 'ExportNamedDeclaration'
        ? getNodeDeclaration(statement)
        : statement;
    if (!declaration || !TYPE_SHADOW_DECLARATIONS.has(declaration.type)) {
      continue;
    }
    const name = identifierName(getNodeId(declaration));
    if (name !== null) {
      shadowed.add(name);
    }
  }
  return shadowed;
};

const addDirectCoreImportSpecifiers = (
  statement: AstNode,
  locals: Set<string>,
  namespaces: Map<string, ReadonlySet<string>>
): void => {
  for (const specifier of getNodeSpecifiers(statement)) {
    if (specifier.type === 'ImportNamespaceSpecifier') {
      const local = identifierName(getNodeLocal(specifier));
      if (local !== null) {
        namespaces.set(local, new Set(['Result']));
      }
      continue;
    }
    if (
      specifier.type === 'ImportSpecifier' &&
      specifierName(getNodeImported(specifier)) === 'Result'
    ) {
      const local = identifierName(getNodeLocal(specifier)) ?? 'Result';
      locals.add(local);
    }
  }
};

const addRelativeBarrelImportSpecifiers = (
  statement: AstNode,
  exported: ReadonlySet<string>,
  locals: Set<string>,
  namespaces: Map<string, ReadonlySet<string>>
): void => {
  for (const specifier of getNodeSpecifiers(statement)) {
    if (specifier.type === 'ImportNamespaceSpecifier') {
      const local = identifierName(getNodeLocal(specifier));
      if (local !== null) {
        namespaces.set(local, exported);
      }
      continue;
    }
    if (specifier.type === 'ImportDefaultSpecifier') {
      const local = identifierName(getNodeLocal(specifier));
      if (local && exported.has('default')) {
        locals.add(local);
      }
      continue;
    }
    if (specifier.type !== 'ImportSpecifier') {
      continue;
    }
    const imported = specifierName(getNodeImported(specifier));
    const local = identifierName(getNodeLocal(specifier));
    if (imported && local && exported.has(imported)) {
      locals.add(local);
    }
  }
};

const applyExportAllStatement = (
  statement: AstNode,
  targetPath: string,
  visited: ReadonlySet<string>,
  depth: number,
  exported: Set<string>,
  resolveDownstream: (
    nextPath: string,
    nextVisited: ReadonlySet<string>,
    nextDepth: number
  ) => ReadonlySet<string>
): void => {
  // `export * as ns from '...'` exposes a namespace, not Result itself.
  if (getNodeExported(statement)) {
    return;
  }
  const source = sourceString(statement);
  if (!source) {
    return;
  }
  if (source === '@ontrails/core') {
    exported.add('Result');
    return;
  }
  if (depth >= MAX_TYPE_BARREL_DEPTH) {
    return;
  }
  const reTarget = resolveRelativeImportPath(source, targetPath);
  if (!reTarget || visited.has(reTarget)) {
    return;
  }
  for (const name of resolveDownstream(reTarget, visited, depth + 1)) {
    if (name !== 'default') {
      exported.add(name);
    }
  }
};

const applyExportNamedSpecifiers = (
  specifiers: readonly AstNode[],
  allowedLocals: ReadonlySet<string>,
  exported: Set<string>,
  localShadows?: ReadonlySet<string>
): void => {
  for (const specifier of specifiers) {
    const local = specifierName(getNodeLocal(specifier));
    const exportedName = specifierName(getNodeExported(specifier)) ?? local;
    if (
      local &&
      exportedName &&
      !localShadows?.has(local) &&
      allowedLocals.has(local)
    ) {
      exported.add(exportedName);
    }
  }
};

const applyExportNamedStatement = (
  statement: AstNode,
  targetPath: string,
  visited: ReadonlySet<string>,
  depth: number,
  localShadows: ReadonlySet<string>,
  importedLocals: ReadonlySet<string>,
  exported: Set<string>,
  resolveDownstream: (
    nextPath: string,
    nextVisited: ReadonlySet<string>,
    nextDepth: number
  ) => ReadonlySet<string>
): void => {
  const specifiers = getNodeSpecifiers(statement);
  if (specifiers.length === 0) {
    return;
  }
  const source = sourceString(statement);
  if (source === '@ontrails/core') {
    applyExportNamedSpecifiers(specifiers, new Set(['Result']), exported);
    return;
  }
  if (!source) {
    applyExportNamedSpecifiers(
      specifiers,
      importedLocals,
      exported,
      localShadows
    );
    return;
  }
  if (depth >= MAX_TYPE_BARREL_DEPTH) {
    return;
  }
  const reTarget = resolveRelativeImportPath(source, targetPath);
  if (!reTarget || visited.has(reTarget)) {
    return;
  }
  const downstream = resolveDownstream(reTarget, visited, depth + 1);
  applyExportNamedSpecifiers(specifiers, downstream, exported);
};

const collectDirectCoreResultImports = (
  ast: AstNode,
  filePath: string | undefined,
  visited: ReadonlySet<string>,
  depth: number,
  resolveDownstream: (
    nextPath: string,
    nextVisited: ReadonlySet<string>,
    nextDepth: number
  ) => ReadonlySet<string>
): {
  readonly locals: Set<string>;
  readonly namespaces: Map<string, ReadonlySet<string>>;
} => {
  const locals = new Set<string>();
  const namespaces = new Map<string, ReadonlySet<string>>();

  for (const statement of getNodeBodyStatements(ast)) {
    if (statement.type !== 'ImportDeclaration') {
      continue;
    }
    const source = sourceString(statement);
    if (!source) {
      continue;
    }
    if (source === '@ontrails/core') {
      addDirectCoreImportSpecifiers(statement, locals, namespaces);
      continue;
    }
    if (!filePath || depth >= MAX_TYPE_BARREL_DEPTH + 1) {
      continue;
    }
    const targetPath = resolveRelativeImportPath(source, filePath);
    if (!targetPath || targetPath === filePath || visited.has(targetPath)) {
      continue;
    }
    const exported = resolveDownstream(targetPath, visited, depth);
    if (exported.size > 0) {
      addRelativeBarrelImportSpecifiers(
        statement,
        exported,
        locals,
        namespaces
      );
    }
  }

  return { locals, namespaces };
};

const recordExplicitNamedExportNames = (
  statement: AstNode,
  explicitlyExported: Set<string>
): void => {
  const declaration = getNodeDeclaration(statement);
  if (declaration) {
    if (declaration.type === 'VariableDeclaration') {
      for (const declarator of getNodeDeclarations(declaration)) {
        const id = getNodeId(declarator);
        if (id) {
          for (const name of collectPatternBindingNames(id)) {
            explicitlyExported.add(name);
          }
        }
      }
      return;
    }
    const name = identifierName(getNodeId(declaration));
    if (name) {
      explicitlyExported.add(name);
    }
    return;
  }
  for (const specifier of getNodeSpecifiers(statement)) {
    const local = specifierName(getNodeLocal(specifier));
    const exportedName = specifierName(getNodeExported(specifier)) ?? local;
    if (exportedName) {
      explicitlyExported.add(exportedName);
    }
  }
};

const collectExportedCoreResultTypes = (
  targetPath: string,
  parentVisited: ReadonlySet<string> = new Set(),
  depth = 0
): ReadonlySet<string> => {
  if (parentVisited.has(targetPath)) {
    return new Set();
  }
  if (parentVisited.size === 0) {
    const cached = exportedResultTypeCache.get(targetPath);
    if (cached) {
      return cached;
    }
  }

  const ast = loadParsedModuleAst(targetPath);
  if (!ast) {
    return new Set();
  }

  const visited = new Set([...parentVisited, targetPath]);
  const localShadows = collectLocalTypeShadows(ast);
  const { locals: importedLocals } = collectDirectCoreResultImports(
    ast,
    targetPath,
    visited,
    depth + 1,
    collectExportedCoreResultTypes
  );
  const namedExported = new Set<string>();
  const starExported = new Set<string>();
  const explicitlyExported = new Set<string>();

  for (const statement of getNodeBodyStatements(ast)) {
    if (statement.type === 'ExportAllDeclaration') {
      applyExportAllStatement(
        statement,
        targetPath,
        visited,
        depth,
        starExported,
        collectExportedCoreResultTypes
      );
      continue;
    }
    if (statement.type === 'ExportNamedDeclaration') {
      recordExplicitNamedExportNames(statement, explicitlyExported);
      applyExportNamedStatement(
        statement,
        targetPath,
        visited,
        depth,
        localShadows,
        importedLocals,
        namedExported,
        collectExportedCoreResultTypes
      );
    }
  }

  const exported = new Set<string>(namedExported);
  // Explicit exported declarations and named re-exports override `export *`; private local types do not.
  for (const name of starExported) {
    if (!explicitlyExported.has(name)) {
      exported.add(name);
    }
  }

  if (parentVisited.size === 0) {
    exportedResultTypeCache.set(targetPath, exported);
  }
  return exported;
};

/**
 * Collect `@ontrails/core` `Result` type names reachable in `ast`, including
 * bounded relative type-barrel re-exports when `filePath` is provided.
 */
export const collectResultTypeInfo = (
  ast: AstNode,
  filePath?: string,
  includeDefault = true
): ResultTypeInfo => {
  const { locals, namespaces } = collectDirectCoreResultImports(
    ast,
    filePath,
    new Set<string>(),
    0,
    collectExportedCoreResultTypes
  );
  const resultTypeNames = new Set<string>(includeDefault ? ['Result'] : []);
  for (const local of locals) {
    resultTypeNames.add(local);
  }
  for (const [namespace, exportedNames] of namespaces) {
    for (const exported of exportedNames) {
      resultTypeNames.add(`${namespace}.${exported}`);
    }
  }
  return {
    coreResultImportLocals: locals,
    coreResultImportNamespaces: new Set(namespaces.keys()),
    resultTypeNames,
  };
};
