import {
  getNodeId,
  getNodeCases,
  getNodeImported,
  getNodeIntersectionTypes,
  getNodeLeft,
  getNodeLocal,
  getNodeSpecifiers,
  getNodeQualifier,
  getNodeRight,
  getNodeSource,
  getNodeTypeAnnotation,
  getNodeTypeArguments,
  getNodeTypeName,
  getNodeTypeParameterNames,
  getNodeUnionTypes,
  getNodeValue,
  identifierName,
  isScopeFrameNode,
  walkWithParents,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

interface TypeShadow {
  readonly name: string;
  readonly namespace: boolean;
  readonly scope: AstNode;
}

const TYPE_DECLARATIONS = new Set([
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'ClassDeclaration',
  'ClassExpression',
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSImportEqualsDeclaration',
]);
const TYPE_ONLY_DECLARATIONS = new Set([
  'TSTypeAliasDeclaration',
  'TSInterfaceDeclaration',
  'ClassExpression',
]);

// Case bindings belong to the shared case block, after the discriminant.
const scopeStart = (scope: AstNode): number =>
  scope.type === 'SwitchStatement'
    ? (getNodeCases(scope)[0]?.start ?? scope.end)
    : scope.start;

const isSafeIntersectionMember = (
  type: AstNode,
  isResultType: (type: AstNode | undefined) => boolean
): boolean => {
  if (type.type === 'TSParenthesizedType') {
    const inner = getNodeTypeAnnotation(type);
    return inner !== undefined && isSafeIntersectionMember(inner, isResultType);
  }
  if (type.type === 'TSIntersectionType') {
    return getNodeIntersectionTypes(type).every((member) =>
      isSafeIntersectionMember(member, isResultType)
    );
  }
  return (
    type.type === 'TSTypeLiteral' ||
    type.type === 'TSUnknownKeyword' ||
    isResultType(type)
  );
};

/** Index explicit local annotations without trusting a shadowed Result spelling. */
export const collectResultVariableAnnotations = (
  ast: AstNode,
  resultTypeNames: ReadonlySet<string>
): ReadonlySet<AstNode> => {
  const parents = new Map<AstNode, AstNode | null>();
  const shadows: TypeShadow[] = [];
  const identifiers: AstNode[] = [];
  walkWithParents(ast, (node, { parent }) => {
    parents.set(node, parent);
    if (node.type === 'VariableDeclarator') {
      const id = getNodeId(node);
      if (id?.type === 'Identifier' && getNodeTypeAnnotation(id)) {
        identifiers.push(id);
      }
    }
    if (node.type === 'ImportDeclaration') {
      for (const specifier of getNodeSpecifiers(node)) {
        const name = identifierName(getNodeLocal(specifier));
        const isCoreResult =
          getNodeValue(getNodeSource(node)) === '@ontrails/core' &&
          (specifier.type === 'ImportNamespaceSpecifier' ||
            identifierName(getNodeImported(specifier)) === 'Result');
        if (name && !isCoreResult) {
          shadows.push({ name, namespace: true, scope: ast });
        }
      }
    }
    for (const name of getNodeTypeParameterNames(node)) {
      shadows.push({ name, namespace: false, scope: node });
    }
    if (!TYPE_DECLARATIONS.has(node.type)) {
      return;
    }
    const name = identifierName(getNodeId(node));
    if (!name) {
      return;
    }
    let scope = node.type === 'ClassExpression' ? node : parent;
    while (scope && !isScopeFrameNode(scope)) {
      scope = parents.get(scope) ?? null;
    }
    if (scope) {
      shadows.push({
        name,
        namespace: !TYPE_ONLY_DECLARATIONS.has(node.type),
        scope,
      });
    }
  });

  const proven = new Set<AstNode>();
  for (const id of identifiers) {
    const localShadows = shadows.filter(
      ({ scope }) => scopeStart(scope) <= id.start && id.end <= scope.end
    );
    const shadowed = new Set(localShadows.map(({ name }) => name));
    const namespaceShadows = new Set(
      localShadows.filter(({ namespace }) => namespace).map(({ name }) => name)
    );
    const isResultType = (type: AstNode | undefined): boolean => {
      if (!type) {
        return false;
      }
      if (type.type === 'TSParenthesizedType') {
        return isResultType(getNodeTypeAnnotation(type));
      }
      if (type.type === 'TSUnionType') {
        const members = getNodeUnionTypes(type);
        return members.length > 0 && members.every(isResultType);
      }
      if (type.type === 'TSIntersectionType') {
        const members = getNodeIntersectionTypes(type);
        return (
          members.every((member) =>
            isSafeIntersectionMember(member, isResultType)
          ) && members.some(isResultType)
        );
      }
      if (getNodeTypeArguments(type).length === 0) {
        return false;
      }
      if (type.type === 'TSImportType') {
        return (
          getNodeValue(getNodeSource(type)) === '@ontrails/core' &&
          identifierName(getNodeQualifier(type)) === 'Result'
        );
      }
      const ref = getNodeTypeName(type);
      if (ref?.type === 'TSQualifiedName') {
        const namespace = identifierName(getNodeLeft(ref));
        const name = identifierName(getNodeRight(ref));
        return (
          namespace !== null &&
          !namespaceShadows.has(namespace) &&
          resultTypeNames.has(`${namespace}.${name}`)
        );
      }
      const name = identifierName(ref);
      return name !== null && !shadowed.has(name) && resultTypeNames.has(name);
    };
    if (isResultType(getNodeTypeAnnotation(getNodeTypeAnnotation(id)))) {
      proven.add(id);
    }
  }
  return proven;
};
