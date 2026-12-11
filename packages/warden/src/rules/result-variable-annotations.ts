import {
  getNodeArgument,
  getNodeCases,
  getNodeId,
  getNodeImported,
  getNodeIntersectionTypes,
  getNodeLeft,
  getNodeLocal,
  getNodeParams,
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
  isAstNode,
  isScopeFrameNode,
  walkWithParents,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';
import type { ResultTypeInfo } from './result-type-barrels.js';

interface TypeShadow {
  readonly name: string;
  readonly namespace: boolean;
  readonly scope: AstNode;
}

export type ResultReturnTypeChecker = (node: AstNode) => boolean;

export type NonResultBranchKind =
  | 'bigint'
  | 'boolean'
  | 'function'
  | 'null'
  | 'number'
  | 'other'
  | 'string'
  | 'symbol'
  | 'undefined';

export interface MixedResultReturnInfo {
  /** Whether the mixed union is wrapped in `Promise<...>` (requires `await` before narrowing). */
  readonly async: boolean;
  /** Exhaustive set of non-Result branch kinds remaining before flow narrowing. */
  readonly nonResultKinds: ReadonlySet<NonResultBranchKind>;
}

export type MixedResultReturnTypeChecker = (
  node: AstNode
) => MixedResultReturnInfo | null;

export type ResultTypePredicateChecker = (node: AstNode) => boolean;

export type ResultTypeInput = ReadonlySet<string> | ResultTypeInfo;

const normalizeResultTypeInput = (input: ResultTypeInput): ResultTypeInfo =>
  input instanceof Set
    ? {
        coreResultImportLocals: new Set<string>(),
        coreResultImportNamespaces: new Set<string>(),
        resultTypeNames: input,
      }
    : (input as ResultTypeInfo);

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

const makeSyncResultPredicate = (
  range: Pick<AstNode, 'end' | 'start'>,
  resultTypeNames: ReadonlySet<string>,
  shadows: readonly TypeShadow[]
) => {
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

  return { isSyncResultType, shadowed };
};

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
  const { isSyncResultType, shadowed } = makeSyncResultPredicate(
    range,
    resultTypeNames,
    shadows
  );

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

const classifyLiteralBranchKind = (node: AstNode): NonResultBranchKind => {
  const { literal } = node;
  if (!isAstNode(literal)) {
    return 'other';
  }
  if (literal.type === 'UnaryExpression') {
    const inner = getNodeValue(getNodeArgument(literal));
    if (typeof inner === 'number') {
      return 'number';
    }
    if (typeof inner === 'bigint') {
      return 'bigint';
    }
    return 'other';
  }
  const value = getNodeValue(literal);
  switch (typeof value) {
    case 'string': {
      return 'string';
    }
    case 'number': {
      return 'number';
    }
    case 'boolean': {
      return 'boolean';
    }
    case 'bigint': {
      return 'bigint';
    }
    default: {
      return 'other';
    }
  }
};

const collectNonResultKinds = (
  node: AstNode,
  kinds: Set<NonResultBranchKind>
): void => {
  if (node.type === 'TSParenthesizedType') {
    const inner = getNodeTypeAnnotation(node);
    if (inner) {
      collectNonResultKinds(inner, kinds);
    }
    return;
  }
  if (node.type === 'TSUnionType') {
    for (const member of getNodeUnionTypes(node)) {
      collectNonResultKinds(member, kinds);
    }
    return;
  }
  switch (node.type) {
    case 'TSNullKeyword': {
      kinds.add('null');
      return;
    }
    case 'TSUndefinedKeyword':
    case 'TSVoidKeyword': {
      kinds.add('undefined');
      return;
    }
    case 'TSStringKeyword':
    case 'TSTemplateLiteralType': {
      kinds.add('string');
      return;
    }
    case 'TSNumberKeyword': {
      kinds.add('number');
      return;
    }
    case 'TSBooleanKeyword': {
      kinds.add('boolean');
      return;
    }
    case 'TSBigIntKeyword': {
      kinds.add('bigint');
      return;
    }
    case 'TSSymbolKeyword': {
      kinds.add('symbol');
      return;
    }
    case 'TSFunctionType': {
      kinds.add('function');
      return;
    }
    case 'TSLiteralType': {
      kinds.add(classifyLiteralBranchKind(node));
      return;
    }
    default: {
      kinds.add('other');
    }
  }
};

const flattenUnionMembers = (node: AstNode): readonly AstNode[] => {
  if (node.type === 'TSParenthesizedType') {
    const inner = getNodeTypeAnnotation(node);
    return inner ? flattenUnionMembers(inner) : [];
  }
  if (node.type === 'TSUnionType') {
    return getNodeUnionTypes(node).flatMap(flattenUnionMembers);
  }
  return [node];
};

const classifyMixedResultType = (
  type: AstNode | undefined,
  range: Pick<AstNode, 'end' | 'start'>,
  resultTypeNames: ReadonlySet<string>,
  shadows: readonly TypeShadow[],
  allowPromise: boolean
): MixedResultReturnInfo | null => {
  if (!type) {
    return null;
  }
  if (
    provesTopLevelResult(type, range, resultTypeNames, shadows, allowPromise)
  ) {
    return null;
  }

  const { isSyncResultType, shadowed } = makeSyncResultPredicate(
    range,
    resultTypeNames,
    shadows
  );

  let unwrapped: AstNode | undefined = type;
  let isAsync = false;
  while (unwrapped?.type === 'TSParenthesizedType') {
    unwrapped = getNodeTypeAnnotation(unwrapped);
  }
  if (allowPromise && unwrapped && isPromiseWrapperType(unwrapped, shadowed)) {
    const [firstTypeArg, ...extraTypeArgs] = getNodeTypeArguments(unwrapped);
    if (!firstTypeArg || extraTypeArgs.length > 0) {
      return null;
    }
    isAsync = true;
    unwrapped = firstTypeArg;
    while (unwrapped?.type === 'TSParenthesizedType') {
      unwrapped = getNodeTypeAnnotation(unwrapped);
    }
  }

  if (unwrapped?.type !== 'TSUnionType') {
    return null;
  }
  const members = flattenUnionMembers(unwrapped);
  let hasResultMember = false;
  const nonResultKinds = new Set<NonResultBranchKind>();
  for (const member of members) {
    if (isSyncResultType(member)) {
      hasResultMember = true;
    } else {
      collectNonResultKinds(member, nonResultKinds);
    }
  }

  if (!hasResultMember || nonResultKinds.size === 0) {
    return null;
  }
  return { async: isAsync, nonResultKinds };
};

const collectImportShadows = (
  node: AstNode,
  ast: AstNode,
  typeInfo: ResultTypeInfo,
  shadows: TypeShadow[]
): void => {
  const source = getNodeValue(getNodeSource(node));
  for (const specifier of getNodeSpecifiers(node)) {
    const name = identifierName(getNodeLocal(specifier));
    if (!name) {
      continue;
    }
    const isDirectCoreResult =
      source === '@ontrails/core' &&
      (specifier.type === 'ImportNamespaceSpecifier' ||
        identifierName(getNodeImported(specifier)) === 'Result');
    const isBarrelCoreResult =
      specifier.type === 'ImportNamespaceSpecifier'
        ? typeInfo.coreResultImportNamespaces.has(name)
        : (specifier.type === 'ImportSpecifier' ||
            specifier.type === 'ImportDefaultSpecifier') &&
          typeInfo.coreResultImportLocals.has(name);
    if (!isDirectCoreResult && !isBarrelCoreResult) {
      shadows.push({ name, namespace: true, scope: ast });
    }
  }
};

const collectShadowsAndAnnotatedIds = (
  ast: AstNode,
  typeInfo: ResultTypeInfo
) => {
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
      collectImportShadows(node, ast, typeInfo, shadows);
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
  resultTypes: ResultTypeInput
): ResultReturnTypeChecker => {
  const typeInfo = normalizeResultTypeInput(resultTypes);
  const { shadows } = collectShadowsAndAnnotatedIds(ast, typeInfo);
  return (node) =>
    provesTopLevelResult(
      getNodeTypeAnnotation(getNodeReturnType(node)),
      node,
      typeInfo.resultTypeNames,
      shadows,
      true
    );
};

/** Build a shadow-aware mixed `Result | Raw` return annotation classifier for helper signatures. */
export const createMixedResultReturnTypeChecker = (
  ast: AstNode,
  resultTypes: ResultTypeInput
): MixedResultReturnTypeChecker => {
  const typeInfo = normalizeResultTypeInput(resultTypes);
  const { shadows } = collectShadowsAndAnnotatedIds(ast, typeInfo);
  return (node) =>
    classifyMixedResultType(
      getNodeTypeAnnotation(getNodeReturnType(node)),
      node,
      typeInfo.resultTypeNames,
      shadows,
      true
    );
};

/** Build a shadow-aware type-predicate guard check (`(v: ...) => v is Result<...>`). */
export const createResultTypePredicateChecker = (
  ast: AstNode,
  resultTypes: ResultTypeInput
): ResultTypePredicateChecker => {
  const typeInfo = normalizeResultTypeInput(resultTypes);
  const { shadows } = collectShadowsAndAnnotatedIds(ast, typeInfo);
  return (node) => {
    const predicate = getNodeTypeAnnotation(getNodeReturnType(node));
    if (
      predicate?.type !== 'TSTypePredicate' ||
      predicate['asserts'] === true
    ) {
      return false;
    }
    const [firstParam] = getNodeParams(node);
    // Reject defaulted tested parameters (`value = fallback`): success does not prove caller's `undefined` was a Result.
    if (firstParam?.type !== 'Identifier') {
      return false;
    }
    const firstParamName = identifierName(firstParam);
    const predicateParam = predicate['parameterName'];
    const predicateParamName = isAstNode(predicateParam)
      ? identifierName(predicateParam)
      : null;
    if (!firstParamName || predicateParamName !== firstParamName) {
      return false;
    }
    const targetType = getNodeTypeAnnotation(getNodeTypeAnnotation(predicate));
    return provesTopLevelResult(
      targetType,
      node,
      typeInfo.resultTypeNames,
      shadows,
      false
    );
  };
};

/** Index explicit local annotations without trusting a shadowed Result spelling. */
export const collectResultVariableAnnotations = (
  ast: AstNode,
  resultTypes: ResultTypeInput
): ReadonlySet<AstNode> => {
  const typeInfo = normalizeResultTypeInput(resultTypes);
  const { identifiers, shadows } = collectShadowsAndAnnotatedIds(ast, typeInfo);
  const proven = new Set<AstNode>();
  for (const id of identifiers) {
    if (
      provesTopLevelResult(
        getNodeTypeAnnotation(getNodeTypeAnnotation(id)),
        id,
        typeInfo.resultTypeNames,
        shadows,
        false
      )
    ) {
      proven.add(id);
    }
  }
  return proven;
};

/** Index explicit local variable annotations typed as mixed `Result | Raw` unions. */
export const collectMixedResultVariableAnnotations = (
  ast: AstNode,
  resultTypes: ResultTypeInput
): ReadonlyMap<AstNode, ReadonlySet<NonResultBranchKind>> => {
  const typeInfo = normalizeResultTypeInput(resultTypes);
  const { identifiers, shadows } = collectShadowsAndAnnotatedIds(ast, typeInfo);
  const mixed = new Map<AstNode, ReadonlySet<NonResultBranchKind>>();
  for (const id of identifiers) {
    const info = classifyMixedResultType(
      getNodeTypeAnnotation(getNodeTypeAnnotation(id)),
      id,
      typeInfo.resultTypeNames,
      shadows,
      false
    );
    if (info && !info.async) {
      mixed.set(id, info.nonResultKinds);
    }
  }
  return mixed;
};
