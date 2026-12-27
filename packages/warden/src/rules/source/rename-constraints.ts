/** Per-file facts that decide whether renaming an identifier is mechanical. */

import {
  collectPatternBindingNames,
  getNodeBodyStatements,
  getNodeDeclaration,
  getNodeDeclarations,
  getNodeId,
  getNodeKey,
  identifierName,
  walk,
  walkWithParents,
  walkWithScopes,
} from '@ontrails/source';
import type { AstNode, AstParentContext } from '@ontrails/source';

/** Names in one source file that limit which identifiers can be renamed. */
export interface RenameConstraints {
  /** Names in `declare` statements, whose value lives outside this file. */
  readonly ambientNames: ReadonlySet<string>;
  /** Names another module can see: import and export specifiers and exported declarations. */
  readonly boundaryNames: ReadonlySet<string>;
  /** Every identifier the file spells, whatever its scope. */
  readonly identifierNames: ReadonlySet<string>;
  /** Names used as JSX elements or attributes, which identifier edits do not reach. */
  readonly jsxNames: ReadonlySet<string>;
  /** Names that are both a binding and a member: enum members and parameter properties. */
  readonly memberBindingNames: ReadonlySet<string>;
  /** Names used as shorthand properties, where one token is both key and value. */
  readonly shorthandNames: ReadonlySet<string>;
  /** Names with a use that no declaration in this file is known to cover. */
  readonly unresolvedNames: ReadonlySet<string>;
}

const MODULE_BOUNDARY_TYPES = new Set([
  'ExportAllDeclaration',
  'ExportSpecifier',
  'ImportDefaultSpecifier',
  'ImportNamespaceSpecifier',
  'ImportSpecifier',
  'TSImportEqualsDeclaration',
  'TSNamespaceExportDeclaration',
]);

const MEMBER_KEY_PARENT_TYPES = new Set([
  'AccessorProperty',
  'MethodDefinition',
  'Property',
  'PropertyDefinition',
  'TSAbstractMethodDefinition',
  'TSAbstractPropertyDefinition',
  'TSMethodSignature',
  'TSPropertySignature',
]);

/** Whether an identifier is the authored key of an object, class, type, or enum member. */
export const isMemberKey = ({ key, parent }: AstParentContext): boolean =>
  parent !== null &&
  parent['computed'] !== true &&
  ((key === 'key' && MEMBER_KEY_PARENT_TYPES.has(parent.type)) ||
    (key === 'id' && parent.type === 'TSEnumMember'));

/** Whether an identifier reads a member of another value or namespace. */
export const isMemberReference = ({ key, parent }: AstParentContext): boolean =>
  parent !== null &&
  ((key === 'property' &&
    parent['computed'] !== true &&
    (parent.type === 'MemberExpression' ||
      parent.type === 'StaticMemberExpression')) ||
    (key === 'right' && parent.type === 'TSQualifiedName') ||
    (key === 'qualifier' && parent.type === 'TSImportType'));

const EXPORT_DECLARATION_TYPES = new Set([
  'ExportDefaultDeclaration',
  'ExportNamedDeclaration',
]);

const specifierNames = (node: AstNode): readonly string[] =>
  ['exported', 'id', 'imported', 'local'].flatMap((field) => {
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

const LOCAL_TYPE_DECLARATIONS = new Set([
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
]);

/** Module-level type names, which the shared value-scope frames leave out. */
const moduleTypeNames = (ast: AstNode): ReadonlySet<string> =>
  new Set(
    getNodeBodyStatements(ast).flatMap((statement) => {
      const name = LOCAL_TYPE_DECLARATIONS.has(statement.type)
        ? identifierName(getNodeId(statement))
        : null;
      return name === null ? [] : [name];
    })
  );

const collectUnresolvedNames = (
  ast: AstNode,
  lexicalIdentifiers: ReadonlySet<AstNode>
): ReadonlySet<string> => {
  const unresolved = new Set<string>();
  walkWithScopes(
    ast,
    (node, scopes) => {
      const name = lexicalIdentifiers.has(node) ? identifierName(node) : null;
      if (name !== null && !scopes.some((scope) => scope.has(name))) {
        unresolved.add(name);
      }
    },
    { initialScopes: [moduleTypeNames(ast)] }
  );
  return unresolved;
};

const memberBindingNamesOf = (node: AstNode): readonly string[] => {
  if (node.type === 'TSEnumMember') {
    const name = identifierName(getNodeId(node));
    return name === null ? [] : [name];
  }
  return node.type === 'TSParameterProperty'
    ? [...collectPatternBindingNames(node['parameter'] as AstNode | undefined)]
    : [];
};

const boundaryNamesOf = (node: AstNode): readonly string[] => {
  if (MODULE_BOUNDARY_TYPES.has(node.type)) {
    return specifierNames(node);
  }
  return EXPORT_DECLARATION_TYPES.has(node.type)
    ? exportedDeclarationNames(node)
    : [];
};

const addAll = (into: Set<string>, names: Iterable<string>): void => {
  for (const name of names) {
    into.add(name);
  }
};

/** Collect the names a single-file rename must not touch or collide with. */
export const collectRenameConstraints = (ast: AstNode): RenameConstraints => {
  const ambientNames = new Set<string>();
  const boundaryNames = new Set<string>();
  const identifierNames = new Set<string>();
  const jsxNames = new Set<string>();
  const memberBindingNames = new Set<string>();
  const shorthandNames = new Set<string>();
  const lexicalIdentifiers = new Set<AstNode>();
  const ambientRoots: AstNode[] = [];

  walkWithParents(ast, (node, context) => {
    const name = identifierName(node);
    if (name !== null) {
      identifierNames.add(name);
      if (!isMemberKey(context) && !isMemberReference(context)) {
        lexicalIdentifiers.add(node);
      }
    }
    if (node.type === 'JSXIdentifier' && typeof node['name'] === 'string') {
      jsxNames.add(node['name']);
    }
    if (node.type === 'Property' && node['shorthand'] === true) {
      const key = identifierName(getNodeKey(node));
      addAll(shorthandNames, key === null ? [] : [key]);
    }
    if (node['declare'] === true) {
      ambientRoots.push(node);
    }
    addAll(boundaryNames, boundaryNamesOf(node));
    addAll(memberBindingNames, memberBindingNamesOf(node));
  });

  for (const root of ambientRoots) {
    walk(root, (node) => {
      const name = lexicalIdentifiers.has(node) ? identifierName(node) : null;
      addAll(ambientNames, name === null ? [] : [name]);
    });
  }

  return {
    ambientNames,
    boundaryNames,
    identifierNames,
    jsxNames,
    memberBindingNames,
    shorthandNames,
    unresolvedNames: collectUnresolvedNames(ast, lexicalIdentifiers),
  };
};

/**
 * Explain why renaming `from` to `to` cannot be done by editing this file
 * alone, or return null when every use is covered by a declaration in the file
 * and the new name is free.
 *
 * The answer depends only on the file and the two names, so a declaration and
 * all of its uses always get the same answer.
 */
export const renameReviewReason = (
  constraints: RenameConstraints,
  from: string,
  to: string
): string | null => {
  if (constraints.shorthandNames.has(from)) {
    return 'participates in an authored shorthand property';
  }
  if (constraints.boundaryNames.has(from)) {
    return 'is imported or exported by this file';
  }
  if (constraints.ambientNames.has(from)) {
    return 'appears in an ambient declaration';
  }
  if (constraints.memberBindingNames.has(from)) {
    return 'also names an enum member or a parameter property';
  }
  if (constraints.jsxNames.has(from)) {
    return 'is used as a JSX name';
  }
  if (constraints.unresolvedNames.has(from)) {
    return 'has a use with no matching declaration in this file';
  }
  if (constraints.identifierNames.has(to) || constraints.jsxNames.has(to)) {
    return `would collide with the existing name '${to}'`;
  }
  return null;
};
