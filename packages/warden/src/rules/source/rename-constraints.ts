/** Per-file facts that decide whether renaming an identifier is mechanical. */

import {
  collectPatternBindingNames,
  getNodeDeclaration,
  getNodeDeclarations,
  getNodeId,
  identifierName,
  walk,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

/** Names in one source file that limit which identifiers can be renamed. */
export interface RenameConstraints {
  /** Names another module can see: import and export specifiers and exported declarations. */
  readonly boundaryNames: ReadonlySet<string>;
  /** Every identifier the file spells, whatever its scope. */
  readonly identifierNames: ReadonlySet<string>;
  /** Names used as JSX elements or attributes, which identifier edits do not reach. */
  readonly jsxNames: ReadonlySet<string>;
}

const MODULE_SPECIFIER_TYPES = new Set([
  'ExportSpecifier',
  'ImportDefaultSpecifier',
  'ImportNamespaceSpecifier',
  'ImportSpecifier',
]);

const EXPORT_DECLARATION_TYPES = new Set([
  'ExportDefaultDeclaration',
  'ExportNamedDeclaration',
]);

const specifierNames = (node: AstNode): readonly string[] =>
  ['exported', 'imported', 'local'].flatMap((field) => {
    const name = identifierName(node[field] as AstNode | undefined);
    return name === null ? [] : [name];
  });

const exportedDeclarationNames = (node: AstNode): readonly string[] => {
  const declaration = getNodeDeclaration(node);
  if (!declaration) {
    return [];
  }
  if (declaration.type === 'VariableDeclaration') {
    return getNodeDeclarations(declaration).flatMap((declarator) => [
      ...collectPatternBindingNames(getNodeId(declarator) ?? undefined),
    ]);
  }
  // `export default contour` exports the value, so the identifier itself stays
  // a local name; only a named declaration has an `id`.
  const name = identifierName(getNodeId(declaration) ?? undefined);
  return name === null ? [] : [name];
};

/** Collect the names a single-file rename must not touch or collide with. */
export const collectRenameConstraints = (ast: AstNode): RenameConstraints => {
  const boundaryNames = new Set<string>();
  const identifierNames = new Set<string>();
  const jsxNames = new Set<string>();

  walk(ast, (node) => {
    const name = identifierName(node);
    if (name !== null) {
      identifierNames.add(name);
    }
    if (node.type === 'JSXIdentifier' && typeof node['name'] === 'string') {
      jsxNames.add(node['name']);
    }
    if (MODULE_SPECIFIER_TYPES.has(node.type)) {
      for (const specifier of specifierNames(node)) {
        boundaryNames.add(specifier);
      }
    }
    if (EXPORT_DECLARATION_TYPES.has(node.type)) {
      for (const exported of exportedDeclarationNames(node)) {
        boundaryNames.add(exported);
      }
    }
  });

  return { boundaryNames, identifierNames, jsxNames };
};

/**
 * Explain why renaming `from` to `to` cannot be done by editing this file
 * alone, or return null when the rename is local and collision-free.
 *
 * The answer depends only on the file and the two names, so a declaration and
 * all of its uses always get the same answer.
 */
export const renameReviewReason = (
  constraints: RenameConstraints,
  from: string,
  to: string
): string | null => {
  if (constraints.boundaryNames.has(from)) {
    return 'is imported or exported by this file';
  }
  if (constraints.jsxNames.has(from)) {
    return 'is used as a JSX name';
  }
  if (constraints.identifierNames.has(to) || constraints.jsxNames.has(to)) {
    return `would collide with the existing name '${to}'`;
  }
  return null;
};
