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
  getNodeObject,
  getNodeProperties,
  getNodeProperty,
  getNodeValueNode,
  getPropertyName,
  identifierName,
  isShadowed,
  propertyKeyName,
  walkWithParents,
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

const MUTATING_ARRAY_METHODS = new Set([
  'copyWithin',
  'fill',
  'pop',
  'push',
  'reverse',
  'shift',
  'sort',
  'splice',
  'unshift',
]);

const WRITE_TARGET_KEYS: ReadonlyMap<string, string> = new Map([
  ['AssignmentExpression', 'left'],
  ['UnaryExpression', 'argument'],
  ['UpdateExpression', 'argument'],
]);

const isNamed = (node: AstNode | undefined, name: string): boolean =>
  identifierName(unwrapTypeOnly(node)) === name;

/**
 * Whether the file may change the contents of a named array: it calls a
 * mutating method, writes to an element or `length`, or hands the array to a
 * function or another variable that could do either.
 */
const mayMutateArray = (name: string, ast: AstNode): boolean => {
  let isMutated = false;
  walkWithParents(ast, (node, { key, parent }) => {
    if (node.type === 'VariableDeclarator') {
      isMutated ||= isNamed(getNodeInit(node), name);
      return;
    }
    if (node.type === 'AssignmentExpression') {
      isMutated ||= isNamed(node['right'] as AstNode | undefined, name);
      return;
    }
    if (node.type === 'CallExpression') {
      const args = (node['arguments'] as readonly AstNode[] | undefined) ?? [];
      isMutated ||= args.some((argument) => isNamed(argument, name));
      return;
    }
    if (
      node.type !== 'MemberExpression' ||
      !isNamed(getNodeObject(node), name)
    ) {
      return;
    }
    const method = getPropertyName(getNodeProperty(node));
    isMutated ||=
      (method !== null && MUTATING_ARRAY_METHODS.has(method)) ||
      (parent !== null &&
        WRITE_TARGET_KEYS.get(parent.type) === key &&
        (parent.type !== 'UnaryExpression' || parent['operator'] === 'delete'));
  });
  return isMutated;
};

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
    const list = readList(
      findModuleConst(name, ast),
      ast,
      true,
      new Set([...visited, name])
    );
    return list.opaque || !mayMutateArray(name, ast)
      ? list
      : { ...list, opaque: true };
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

/** Whether spreading a value into a config could set the given property. */
const spreadMaySet = (
  value: AstNode | undefined,
  propertyName: string,
  ast: AstNode,
  visited: ReadonlySet<string> = new Set()
): boolean => {
  const target = unwrapTypeOnly(value);
  const maySet = (next: AstNode | undefined): boolean =>
    spreadMaySet(next, propertyName, ast, visited);
  switch (target?.type) {
    case 'ConditionalExpression': {
      return (
        maySet(target['consequent'] as AstNode | undefined) ||
        maySet(target['alternate'] as AstNode | undefined)
      );
    }
    case 'Identifier': {
      const name = identifierName(target);
      if (name === 'undefined') {
        return false;
      }
      return (
        !name ||
        visited.has(name) ||
        !refersToModuleBinding(target, ast) ||
        spreadMaySet(
          findModuleConst(name, ast),
          propertyName,
          ast,
          new Set([...visited, name])
        )
      );
    }
    case 'Literal': {
      return false;
    }
    case 'LogicalExpression': {
      // `flag && {...}` spreads nothing when the left side is falsy.
      return (
        maySet(target['right'] as AstNode | undefined) ||
        (target['operator'] !== '&&' &&
          maySet(target['left'] as AstNode | undefined))
      );
    }
    case 'ObjectExpression': {
      return (getNodeProperties(target) ?? []).some((property) => {
        if (property.type === 'SpreadElement') {
          return maySet(property['argument'] as AstNode | undefined);
        }
        const key = propertyKeyName(property);
        return key === null || key === propertyName;
      });
    }
    default: {
      return true;
    }
  }
};

/**
 * Read a list-valued trail config property, following type-only wrappers, lists
 * named by a module-level `const`, and spreads of either. When a later config
 * spread could replace the property, the list is opaque.
 */
export const readDeclaredList = (
  config: AstNode,
  propertyName: string,
  ast: AstNode
): DeclaredList => {
  const property = findConfigProperty(config, propertyName);
  const entries = getNodeProperties(config) ?? [];
  if (property) {
    const isOverridden = entries
      .slice(entries.indexOf(property) + 1)
      .some(
        (entry) =>
          entry.type === 'SpreadElement' &&
          spreadMaySet(
            entry['argument'] as AstNode | undefined,
            propertyName,
            ast
          )
      );
    // A list that may be replaced is no evidence of an unused element either.
    const list = readList(
      getNodeValueNode(property),
      ast,
      isOverridden,
      new Set()
    );
    return { declared: true, ...list, opaque: list.opaque || isOverridden };
  }
  const spreadsConfig = entries.some((entry) => entry.type === 'SpreadElement');
  return { declared: spreadsConfig, elements: [], opaque: spreadsConfig };
};
