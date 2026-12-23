/**
 * Follow the code a trail can run, through the project files it imports.
 *
 * Reach is by reference: a named function counts once the running code mentions
 * it, called or passed along. Type positions, and the inside of `trail(...)`,
 * `resource(...)`, `signal(...)` and `topo(...)`, are left out, because those
 * are contracts of their own rather than code this trail runs directly.
 */

import { readFileSync } from 'node:fs';

import {
  getNodeBodyStatements,
  getNodeCallee,
  getNodeDeclaration,
  getNodeExported,
  getNodeImported,
  getNodeLocal,
  getNodeSource,
  getNodeSpecifiers,
  getPropertyName,
  getStringValue,
  identifierName,
  isMemberAccessNonComputed,
  isShadowed,
  offsetToLine,
  parse,
  walkWithScopes,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

import type { WardenImportResolution } from '../../resolve.js';
import type { ScannedSource } from '../types.js';
import {
  collectModuleDeclarations,
  resolveRelativeImportPath,
} from '../result-provenance-imports.js';
import { isLeftOutOfScan } from './scanned-source.js';

/** One name a module imports. `imported` is `*` for a namespace import. */
export interface ImportedName {
  readonly imported: string;
  readonly source: string;
}

/** The names a module lists in `export { ... }`, and its `export *` sources. */
interface ModuleExports {
  readonly named: ReadonlyMap<
    string,
    { readonly local: string; readonly source: string | null }
  >;
  readonly wildcards: readonly string[];
}

/** A parsed module with the names the reach walk looks up. */
export interface ReachModule {
  readonly ast: AstNode;
  readonly declarations: ReadonlyMap<string, AstNode>;
  readonly exports: ModuleExports;
  readonly imports: ReadonlyMap<string, ImportedName>;
  readonly path: string;
  readonly sourceCode: string;
}

/** Lines are 1-based. */
export interface ReachLocation {
  readonly filePath: string;
  readonly line: number;
}

type Scopes = readonly ReadonlySet<string>[];

/** Called for each node the running code contains. */
export type ReachVisitor = (
  node: AstNode,
  module: ReachModule,
  scopes: Scopes
) => void;

export type ImportResolutions = ReadonlyMap<
  string,
  readonly WardenImportResolution[]
>;

const CONTRACT_CALLEES = new Set(['resource', 'signal', 'topo', 'trail']);

/** `TS*` wrappers around a value, whose expression still runs. */
const TYPE_WRAPPERS_WITH_VALUES = new Set([
  'TSAsExpression',
  'TSEnumDeclaration',
  'TSExportAssignment',
  'TSInstantiationExpression',
  'TSNonNullExpression',
  'TSParameterProperty',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

const isTypePosition = (node: AstNode): boolean =>
  node.type.startsWith('TS') && !TYPE_WRAPPERS_WITH_VALUES.has(node.type);

const isContractCall = (node: AstNode): boolean => {
  if (node.type !== 'CallExpression') {
    return false;
  }
  const callee = getNodeCallee(node);
  const name =
    callee && isMemberAccessNonComputed(callee)
      ? getPropertyName(callee['property'])
      : identifierName(callee);
  return name !== null && CONTRACT_CALLEES.has(name);
};

const importedNameOf = (specifier: AstNode): string | null => {
  if (specifier.type === 'ImportNamespaceSpecifier') {
    return '*';
  }
  return specifier.type === 'ImportDefaultSpecifier'
    ? 'default'
    : getPropertyName(getNodeImported(specifier));
};

const sourceOf = (statement: AstNode): string | null => {
  const source = getNodeSource(statement);
  return source ? getStringValue(source) : null;
};

const collectImports = (ast: AstNode): ReadonlyMap<string, ImportedName> => {
  const names = new Map<string, ImportedName>();
  for (const statement of getNodeBodyStatements(ast)) {
    const source = sourceOf(statement);
    if (statement.type !== 'ImportDeclaration' || !source) {
      continue;
    }
    for (const specifier of getNodeSpecifiers(statement)) {
      const local = identifierName(getNodeLocal(specifier));
      const imported = importedNameOf(specifier);
      if (local && imported) {
        names.set(local, { imported, source });
      }
    }
  }
  return names;
};

const collectExports = (ast: AstNode): ModuleExports => {
  const named = new Map<string, { local: string; source: string | null }>();
  const wildcards: string[] = [];
  for (const statement of getNodeBodyStatements(ast)) {
    const source = sourceOf(statement);
    if (statement.type === 'ExportAllDeclaration' && source) {
      wildcards.push(source);
    }
    if (statement.type !== 'ExportNamedDeclaration') {
      continue;
    }
    for (const specifier of getNodeSpecifiers(statement)) {
      const exported = getPropertyName(getNodeExported(specifier));
      const local = getPropertyName(getNodeLocal(specifier));
      if (exported && local) {
        named.set(exported, { local, source });
      }
    }
  }
  return { named, wildcards };
};

/** A module's own declarations, with its default export under `default`. */
const collectDeclarations = (ast: AstNode): ReadonlyMap<string, AstNode> => {
  const declarations = new Map(collectModuleDeclarations(ast));
  for (const statement of getNodeBodyStatements(ast)) {
    const declaration =
      statement.type === 'ExportDefaultDeclaration'
        ? getNodeDeclaration(statement)
        : undefined;
    if (declaration) {
      declarations.set('default', declaration);
      const name = identifierName(declaration['id'] as AstNode | undefined);
      if (name) {
        declarations.set(name, declaration);
      }
    }
  }
  return declarations;
};

const createModule = (path: string, sourceCode: string): ReachModule | null => {
  const ast = parse(path, sourceCode);
  return ast
    ? {
        ast,
        declarations: collectDeclarations(ast),
        exports: collectExports(ast),
        imports: collectImports(ast),
        path,
        sourceCode,
      }
    : null;
};

const isProjectPath = (path: string): boolean =>
  !path.replaceAll('\\', '/').includes('/node_modules/');

interface ExportTarget {
  readonly module: ReachModule;
  readonly name: string;
}

/** Load each module at most once, and find what an import points at. */
class ReachModules {
  readonly #loaded = new Map<string, ReachModule | null>();
  readonly #resolutions: ImportResolutions | undefined;
  readonly #scanned: ScannedSource | undefined;

  constructor(
    resolutions: ImportResolutions | undefined,
    scanned: ScannedSource | undefined
  ) {
    this.#resolutions = resolutions;
    this.#scanned = scanned;
  }

  /** Resolve an exported name to the module that declares it. */
  findExport(
    from: ReachModule,
    source: string,
    name: string,
    seen: ReadonlySet<string> = new Set()
  ): ExportTarget | null {
    const module = this.#resolve(from, source);
    if (!module || seen.has(module.path)) {
      return null;
    }
    const visited = new Set([...seen, module.path]);
    const listed = module.exports.named.get(name);
    if (listed) {
      return listed.source
        ? this.findExport(module, listed.source, listed.local, visited)
        : this.findLocal(module, listed.local, visited);
    }
    if (module.declarations.has(name)) {
      return { module, name };
    }
    for (const wildcard of module.exports.wildcards) {
      const target = this.findExport(module, wildcard, name, visited);
      if (target) {
        return target;
      }
    }
    return null;
  }

  /** Resolve a name used in a module to the module that declares it. */
  findLocal(
    module: ReachModule,
    name: string,
    seen?: ReadonlySet<string>
  ): ExportTarget | null {
    if (module.declarations.has(name)) {
      return { module, name };
    }
    const imported = module.imports.get(name);
    return imported && imported.imported !== '*'
      ? this.findExport(module, imported.source, imported.imported, seen)
      : null;
  }

  /** Resolve `name`, or `namespace.name` for a namespace import. */
  findNamed(module: ReachModule, node: AstNode): ExportTarget | null {
    if (!isMemberAccessNonComputed(node)) {
      const name = identifierName(node);
      return name ? this.findLocal(module, name) : null;
    }
    const receiver = identifierName(node['object'] as AstNode | undefined);
    const member = getPropertyName(node['property']);
    const namespace = receiver ? module.imports.get(receiver) : undefined;
    return member && namespace?.imported === '*'
      ? this.findExport(module, namespace.source, member)
      : null;
  }

  #resolve(from: ReachModule, source: string): ReachModule | null {
    const path =
      this.#resolutions
        ?.get(from.path)
        ?.find((resolution) => resolution.importSource === source)
        ?.resolvedPath ?? resolveRelativeImportPath(source, from.path);
    if (!path || !isProjectPath(path) || isLeftOutOfScan(path, this.#scanned)) {
      return null;
    }
    const known = this.#loaded.get(path);
    if (known !== undefined) {
      return known;
    }
    let module: ReachModule | null;
    try {
      module = createModule(path, readFileSync(path, 'utf8'));
    } catch {
      module = null;
    }
    this.#loaded.set(path, module);
    return module;
  }
}

const isWithin = (node: AstNode, outer: AstNode | null): boolean =>
  outer !== null && node.start >= outer.start && node.end <= outer.end;

/** The property names in `a.b` and `{ b: 1 }` are not references to `b`. */
const nonReferenceChild = (node: AstNode): unknown => {
  if (isMemberAccessNonComputed(node)) {
    return node['property'];
  }
  if (
    node.type === 'Property' ||
    node.type === 'MethodDefinition' ||
    node.type === 'PropertyDefinition'
  ) {
    return node['computed'] === true || node['shorthand'] === true
      ? undefined
      : node['key'];
  }
  return undefined;
};

/** Everything one trail's code can run. Create one per source file. */
export interface TrailReach {
  /**
   * Find the function or value a node names, following its imports. The node is
   * read as part of the root module unless another is given.
   */
  readonly resolve: (
    node: AstNode,
    module?: ReachModule
  ) => {
    readonly module: ReachModule;
    readonly node: AstNode;
  };
  readonly root: ReachModule;
  /** Visit the given nodes, then all the project code they reach. */
  readonly walk: (roots: readonly AstNode[], visit: ReachVisitor) => void;
}

export const createTrailReach = (
  filePath: string,
  sourceCode: string,
  resolutions?: ImportResolutions | undefined,
  scanned?: ScannedSource | undefined
): TrailReach | null => {
  const root = createModule(filePath, sourceCode);
  if (!root) {
    return null;
  }
  const modules = new ReachModules(resolutions, scanned);

  const walk = (roots: readonly AstNode[], visit: ReachVisitor): void => {
    const queue = roots.map((node) => ({ module: root, node }));
    const queued = new Set<AstNode>(roots);

    const enqueue = (target: ExportTarget | null): void => {
      const node = target?.module.declarations.get(target.name);
      if (target && node && !queued.has(node)) {
        queued.add(node);
        queue.push({ module: target.module, node });
      }
    };

    const follow = (node: AstNode, module: ReachModule, scopes: Scopes) => {
      if (isMemberAccessNonComputed(node)) {
        const receiver = identifierName(node['object'] as AstNode | undefined);
        if (receiver && !isShadowed(receiver, scopes)) {
          enqueue(modules.findNamed(module, node));
        }
        return;
      }
      const name = identifierName(node);
      if (name && !isShadowed(name, scopes)) {
        enqueue(modules.findLocal(module, name));
      }
    };

    for (let next = queue.shift(); next; next = queue.shift()) {
      const { module, node: start } = next;
      const names = new Set<unknown>();
      let skipped: AstNode | null = null;
      walkWithScopes(
        start,
        (node, scopes) => {
          if (isWithin(node, skipped) || names.has(node)) {
            return;
          }
          if (isTypePosition(node) || isContractCall(node)) {
            skipped = node;
            return;
          }
          names.add(nonReferenceChild(node));
          visit(node, module, scopes);
          follow(node, module, scopes);
        },
        { initialScopes: [new Set(module.declarations.keys())] }
      );
    }
  };

  return {
    resolve: (node, module = root) => {
      const target = modules.findNamed(module, node);
      const declaration = target?.module.declarations.get(target.name);
      return target && declaration
        ? { module: target.module, node: declaration }
        : { module, node };
    },
    root,
    walk,
  };
};

/** Where a node sits in the module that contains it. */
export const locateInModule = (
  node: AstNode,
  module: ReachModule
): ReachLocation => ({
  filePath: module.path,
  line: offsetToLine(module.sourceCode, node.start),
});
