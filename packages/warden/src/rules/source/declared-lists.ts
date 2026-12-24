/** Warden-private reading of `composes`, `resources`, and `fires` lists. */

import {
  findConfigProperty,
  getNodeBodyStatements,
  getNodeDeclaration,
  getNodeDeclarations,
  getNodeExpression,
  getNodeId,
  getNodeInit,
  getNodeKind,
  getNodeProperties,
  getNodeValueNode,
  identifierName,
  isShadowed,
  walkWithScopes,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

const TYPE_ONLY_WRAPPERS = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TSTypeAssertion',
]);

/** Strip parentheses and type-only wrappers that leave the value unchanged. */
export const unwrapTypeOnly = (
  node: AstNode | null | undefined
): AstNode | undefined => {
  let current = node ?? undefined;
  while (current && TYPE_ONLY_WRAPPERS.has(current.type)) {
    current = getNodeExpression(current);
  }
  return current;
};

/** Whether an identifier refers to the module-level binding of its name. */
export const refersToModuleBinding = (
  identifier: AstNode,
  ast: AstNode
): boolean => {
  const name = identifierName(identifier);
  let reached = false;
  let shadowed = false;
  walkWithScopes(ast, (node, scopes) => {
    if (node === identifier) {
      reached = true;
      shadowed = name !== null && isShadowed(name, scopes);
    }
  });
  return reached && !shadowed;
};

/** Read the initializer of a module-level `const`, exported or not. */
export const findModuleConst = (
  name: string,
  ast: AstNode
): AstNode | undefined => {
  for (const statement of getNodeBodyStatements(ast)) {
    const declaration =
      statement.type === 'ExportNamedDeclaration'
        ? getNodeDeclaration(statement)
        : statement;
    if (
      declaration?.type !== 'VariableDeclaration' ||
      getNodeKind(declaration) !== 'const'
    ) {
      continue;
    }
    for (const declarator of getNodeDeclarations(declaration)) {
      if (identifierName(getNodeId(declarator)) === name) {
        return getNodeInit(declarator);
      }
    }
  }
  return undefined;
};

/** One element of a declaration list such as `composes` or `resources`. */
export interface DeclaredListElement {
  readonly node: AstNode;
  /**
   * True when the element comes from a named list. Such a list can serve
   * several trails, so one trail not using an element is not a finding.
   */
  readonly shared: boolean;
}

/** A declaration list read from a trail config, as far as this file shows it. */
export interface DeclaredList {
  /** False only when the config is known not to declare the property. */
  readonly declared: boolean;
  readonly elements: readonly DeclaredListElement[];
  /**
   * True when part of the list is not visible in this file, such as an imported
   * list. Rules cannot claim that something is missing from an opaque list.
   */
  readonly opaque: boolean;
}

const OPAQUE: Omit<DeclaredList, 'declared'> = { elements: [], opaque: true };

const readList = (
  value: AstNode | undefined,
  ast: AstNode,
  shared: boolean,
  visited: ReadonlySet<string>
): Omit<DeclaredList, 'declared'> => {
  const target = unwrapTypeOnly(value);
  if (target?.type === 'Identifier') {
    const name = identifierName(target);
    if (!name || visited.has(name) || !refersToModuleBinding(target, ast)) {
      return OPAQUE;
    }
    return readList(
      findModuleConst(name, ast),
      ast,
      true,
      new Set([...visited, name])
    );
  }
  if (target?.type !== 'ArrayExpression') {
    return OPAQUE;
  }

  const entries =
    (target['elements'] as readonly (AstNode | null)[] | undefined) ?? [];
  const elements: DeclaredListElement[] = [];
  let opaque = false;
  for (const entry of entries) {
    if (entry?.type === 'SpreadElement') {
      const spread = readList(
        entry['argument'] as AstNode | undefined,
        ast,
        shared,
        visited
      );
      elements.push(...spread.elements);
      opaque ||= spread.opaque;
      continue;
    }
    const node = unwrapTypeOnly(entry);
    if (node) {
      elements.push({ node, shared });
    }
  }
  return { elements, opaque };
};

/**
 * Read a list-valued trail config property, following type-only wrappers, lists
 * named by a module-level `const`, and spreads of either.
 */
export const readDeclaredList = (
  config: AstNode,
  propertyName: string,
  ast: AstNode
): DeclaredList => {
  const property = findConfigProperty(config, propertyName);
  if (property) {
    return {
      declared: true,
      ...readList(getNodeValueNode(property), ast, false, new Set()),
    };
  }
  const spreadsConfig = (getNodeProperties(config) ?? []).some(
    (entry) => entry.type === 'SpreadElement'
  );
  return { declared: spreadsConfig, elements: [], opaque: spreadsConfig };
};
