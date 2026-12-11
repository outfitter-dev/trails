import {
  getNodeCases,
  getNodeId,
  getNodeImported,
  getNodeIntersectionTypes,
  getNodeLeft,
  getNodeLocal,
  getNodeQualifier,
  getNodeReturnType,
  getNodeRight,
  getNodeSource,
  getNodeSpecifiers,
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

export type ResultReturnTypeChecker = (node: AstNode) => boolean;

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

const scopeShadowsAt = (
  range: Pick<AstNode, 'end' | 'start'>,
  shadows: readonly TypeShadow[]
): {
  readonly namespaceShadows: ReadonlySet<string>;
  readonly shadowed: ReadonlySet<string>;
} => {
  const localShadows = shadows.filter(
    ({ scope }) => scopeStart(scope) <= range.start && range.end <= scope.end
  );
  return {
    namespaceShadows: new Set(
      localShadows.filter(({ namespace }) => namespace).map(({ name }) => name)
    ),
    shadowed: new Set(localShadows.map(({ name }) => name)),
  };
};

const isPromiseWrapperType = (
  type: AstNode,
  shadowed: ReadonlySet<string>
): boolean =>
  type.type === 'TSTypeReference' &&
  identifierName(getNodeTypeName(type)) === 'Promise' &&
  !shadowed.has('Promise');

const provesTopLevelResult = (
  type: AstNode | undefined,
  range: Pick<AstNode, 'end' | 'start'>,
  resultTypeNames: ReadonlySet<string>,
  shadows: readonly TypeShadow[],
  allowPromise: boolean
): boolean => {
  if (!type) {
    return false;
  }
  const { namespaceShadows, shadowed } = scopeShadowsAt(range, shadows);

  const isSyncResultType = (candidate: AstNode | undefined): boolean => {
    if (!candidate) {
      return false;
    }
    if (candidate.type === 'TSParenthesizedType') {
      return isSyncResultType(getNodeTypeAnnotation(candidate));
    }
    if (candidate.type === 'TSUnionType') {
      const members = getNodeUnionTypes(candidate);
      return members.length > 0 && members.every(isSyncResultType);
    }
    if (candidate.type === 'TSIntersectionType') {
      const members = getNodeIntersectionTypes(candidate);
      return (
        members.every((member) =>
          isSafeIntersectionMember(member, isSyncResultType)
        ) && members.some(isSyncResultType)
      );
    }
    if (getNodeTypeArguments(candidate).length === 0) {
      return false;
    }
    if (candidate.type === 'TSImportType') {
      return (
        getNodeValue(getNodeSource(candidate)) === '@ontrails/core' &&
        identifierName(getNodeQualifier(candidate)) === 'Result'
      );
    }
    const ref = getNodeTypeName(candidate);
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

  if (!allowPromise) {
    return isSyncResultType(type);
  }

  const isReturnResultShape = (candidate: AstNode | undefined): boolean => {
    if (!candidate) {
      return false;
    }
    if (candidate.type === 'TSParenthesizedType') {
      return isReturnResultShape(getNodeTypeAnnotation(candidate));
    }
    if (candidate.type === 'TSUnionType') {
      const members = getNodeUnionTypes(candidate);
      return members.length > 0 && members.every(isReturnResultShape);
    }
    if (candidate.type === 'TSIntersectionType') {
      const members = getNodeIntersectionTypes(candidate);
      return (
        members.every((member) =>
          isSafeIntersectionMember(member, isReturnResultShape)
        ) && members.some(isReturnResultShape)
      );
    }
    if (isPromiseWrapperType(candidate, shadowed)) {
      const typeArgs = getNodeTypeArguments(candidate);
      return typeArgs.length === 1 && isSyncResultType(typeArgs[0]);
    }
    return isSyncResultType(candidate);
  };

  return isReturnResultShape(type);
};

const collectShadowsAndAnnotatedIds = (ast: AstNode) => {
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
  return { identifiers, shadows };
};

/** Build a shadow-aware top-level Result return annotation check for helper signatures. */
export const createResultReturnTypeChecker = (
  ast: AstNode,
  resultTypeNames: ReadonlySet<string>
): ResultReturnTypeChecker => {
  const { shadows } = collectShadowsAndAnnotatedIds(ast);
  return (node) =>
    provesTopLevelResult(
      getNodeTypeAnnotation(getNodeReturnType(node)),
      node,
      resultTypeNames,
      shadows,
      true
    );
};

/** Index explicit local annotations without trusting a shadowed Result spelling. */
export const collectResultVariableAnnotations = (
  ast: AstNode,
  resultTypeNames: ReadonlySet<string>
): ReadonlySet<AstNode> => {
  const { identifiers, shadows } = collectShadowsAndAnnotatedIds(ast);
  const proven = new Set<AstNode>();
  for (const id of identifiers) {
    if (
      provesTopLevelResult(
        getNodeTypeAnnotation(getNodeTypeAnnotation(id)),
        id,
        resultTypeNames,
        shadows,
        false
      )
    ) {
      proven.add(id);
    }
  }
  return proven;
};
