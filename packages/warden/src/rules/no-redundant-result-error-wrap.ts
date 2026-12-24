import { createMixedResultNarrowingContext } from './result-narrowing.js';
import { collectResultTypeInfo } from './result-type-barrels.js';
import {
  collectResultVariableAnnotations,
  createResultReturnTypeChecker,
} from './result-variable-annotations.js';
import type { ResultReturnTypeChecker } from './result-variable-annotations.js';
import { createResultMethodProvenance } from './result-method-provenance.js';
import type { ResultMethodExpressions } from './result-method-provenance.js';
import { getMemberExpression } from './source/stores.js';
import {
  collectPatternBindingNames,
  collectScopeFrameBindings,
  findImplementationBodies,
  findTrailDefinitions,
  getNodeArgument,
  getNodeArguments,
  getNodeBodyNode,
  getNodeCallee,
  getNodeId,
  getNodeInit,
  getNodeLeft,
  getNodeOperator,
  getNodeProperty,
  getNodeRight,
  identifierName,
  isMemberAccessNonComputed,
  offsetToLine,
  parse,
  walkWithParents,
  walkWithScopes,
} from '@ontrails/source';
import type { AstNode, AstParentContext } from '@ontrails/source';
import {
  collectAllResultHelperNames,
  collectDirectResultAssignments,
  collectNamespaceHelperImports,
  findNearestBindingScope,
  isResultProducingExpression,
  trackScopedResultHelperDeclaration,
} from './implementation-returns-result.js';
import { isTestFile } from './scan.js';
import type {
  MutableScopedHelperMap,
  NamespaceHelperMap,
  ScopedHelperMap,
} from './implementation-returns-result.js';
import type { WardenDiagnostic, WardenRule } from './types.js';

const RULE_NAME = 'no-redundant-result-error-wrap';

const getStaticMemberName = (node: AstNode | undefined): string | null => {
  if (!node || !isMemberAccessNonComputed(node)) {
    return null;
  }
  return identifierName(getNodeProperty(node));
};

const isResultObject = (node: AstNode | undefined): boolean => {
  if (!node) {
    return false;
  }
  if (identifierName(node) === 'Result') {
    return true;
  }
  return getStaticMemberName(node) === 'Result';
};

const isResultErrCall = (node: AstNode): boolean => {
  if (node.type !== 'CallExpression') {
    return false;
  }
  const callee = getNodeCallee(node);
  const member = getMemberExpression(callee);
  if (!member || getStaticMemberName(callee) !== 'err') {
    return false;
  }
  return isResultObject(member.object);
};

const getSingleArgument = (node: AstNode): AstNode | null => {
  const args = getNodeArguments(node);
  return args?.length === 1 ? (args[0] ?? null) : null;
};

const getErrorSourceObject = (
  node: AstNode | null
): { readonly name: string; readonly object: AstNode } | null => {
  if (!node || getStaticMemberName(node) !== 'error') {
    return null;
  }
  const member = getMemberExpression(node);
  const object = member?.object;
  const name = identifierName(object);
  return object && name ? { name, object } : null;
};

type ResultProvenance = Map<ReadonlySet<string>, Set<string>>;

const markResultVariable = (
  provenance: ResultProvenance,
  scope: ReadonlySet<string>,
  name: string
): void => {
  const names = provenance.get(scope);
  if (names) {
    names.add(name);
    return;
  }
  provenance.set(scope, new Set([name]));
};

const clearResultVariable = (
  provenance: ResultProvenance,
  scope: ReadonlySet<string>,
  name: string
): void => {
  provenance.get(scope)?.delete(name);
};

const hasResultProvenance = (
  provenance: ResultProvenance,
  scope: ReadonlySet<string>,
  name: string
): boolean => provenance.get(scope)?.has(name) ?? false;

const createDiagnostic = (
  filePath: string,
  sourceCode: string,
  node: AstNode,
  ownerLabel: string,
  variableName: string
): WardenDiagnostic => ({
  filePath,
  line: offsetToLine(sourceCode, node.start),
  message: `${ownerLabel}: Result.err(${variableName}.error) re-wraps a Result that already carries that error. Return ${variableName} directly to preserve the original Result boundary.`,
  rule: RULE_NAME,
  severity: 'warn',
});

const trackVariableDeclarator = (
  node: AstNode,
  provenance: ResultProvenance,
  helperNames: ReadonlySet<string>,
  namespaceHelpers: NamespaceHelperMap,
  scopedHelpers: ScopedHelperMap,
  scopes: readonly ReadonlySet<string>[],
  methodResults: ResultMethodExpressions,
  resultAnnotations: ReadonlySet<AstNode>,
  narrowedIdentifiers: ReadonlySet<AstNode>
): void => {
  const id = getNodeId(node);
  const init = getNodeInit(node);
  const name = identifierName(id);
  if (!name) {
    return;
  }
  const scope = findNearestBindingScope(name, scopes);
  if (!scope) {
    return;
  }
  if (
    (id && resultAnnotations.has(id)) ||
    (init &&
      isResultProducingExpression(
        init,
        helperNames,
        provenance,
        namespaceHelpers,
        scopes,
        scopedHelpers,
        methodResults,
        false,
        narrowedIdentifiers
      ))
  ) {
    markResultVariable(provenance, scope, name);
    return;
  }
  clearResultVariable(provenance, scope, name);
};

const trackAssignmentExpression = (
  node: AstNode,
  provenance: ResultProvenance,
  helperNames: ReadonlySet<string>,
  namespaceHelpers: NamespaceHelperMap,
  scopedHelpers: ScopedHelperMap,
  directAssignments: ReadonlySet<AstNode>,
  scopes: readonly ReadonlySet<string>[],
  methodResults: ResultMethodExpressions,
  narrowedIdentifiers: ReadonlySet<AstNode>
): void => {
  const left = getNodeLeft(node);
  const name = identifierName(left);
  if (!name) {
    if (left) {
      for (const written of collectPatternBindingNames(left)) {
        const writtenScope = findNearestBindingScope(written, scopes);
        if (writtenScope) {
          clearResultVariable(provenance, writtenScope, written);
        }
      }
    }
    return;
  }
  const scope = findNearestBindingScope(name, scopes);
  if (!scope) {
    return;
  }
  const right = getNodeRight(node);
  const resultRhs =
    getNodeOperator(node) === '=' &&
    right &&
    isResultProducingExpression(
      right,
      helperNames,
      provenance,
      namespaceHelpers,
      scopes,
      scopedHelpers,
      methodResults,
      false,
      narrowedIdentifiers
    );
  if (
    resultRhs &&
    (hasResultProvenance(provenance, scope, name) ||
      directAssignments.has(node))
  ) {
    markResultVariable(provenance, scope, name);
    return;
  }
  clearResultVariable(provenance, scope, name);
};

const checkReturnStatement = (
  node: AstNode,
  provenance: ResultProvenance,
  scopes: readonly ReadonlySet<string>[],
  filePath: string,
  sourceCode: string,
  ownerLabel: string,
  diagnostics: WardenDiagnostic[],
  narrowedIdentifiers: ReadonlySet<AstNode>
): void => {
  const argument = getNodeArgument(node);
  if (!argument || !isResultErrCall(argument)) {
    return;
  }
  const source = getErrorSourceObject(getSingleArgument(argument));
  if (!source) {
    return;
  }
  const scope = findNearestBindingScope(source.name, scopes);
  if (
    !narrowedIdentifiers.has(source.object) &&
    (!scope || !hasResultProvenance(provenance, scope, source.name))
  ) {
    return;
  }
  diagnostics.push(
    createDiagnostic(filePath, sourceCode, argument, ownerLabel, source.name)
  );
};

const functionBody = (node: AstNode): AstNode | null => {
  const body = getNodeBodyNode(node);
  return body &&
    (body.type === 'BlockStatement' || body.type === 'FunctionBody')
    ? body
    : null;
};

const checkFunctionBody = (
  owner: AstNode,
  ownerLabel: string,
  filePath: string,
  sourceCode: string,
  helperNames: ReadonlySet<string>,
  namespaceHelpers: NamespaceHelperMap,
  hasResultReturn: ResultReturnTypeChecker,
  diagnostics: WardenDiagnostic[],
  methodProvenance: ReturnType<typeof createResultMethodProvenance>,
  resultAnnotations: ReadonlySet<AstNode>,
  narrowing: ReturnType<typeof createMixedResultNarrowingContext>
): void => {
  const methodResults = methodProvenance(owner);
  const narrowedIdentifiers = narrowing.collectNarrowedIdentifiers(owner);
  const body = functionBody(owner);
  if (!body) {
    return;
  }

  const provenance: ResultProvenance = new Map();
  const scopedHelpers: MutableScopedHelperMap = new Map();
  const implScope = collectScopeFrameBindings(owner);
  const initialScopes = implScope.size > 0 ? [implScope] : [];
  const directAssignments = collectDirectResultAssignments(body);

  walkWithScopes(
    body,
    (node, scopes) => {
      if (node.type === 'VariableDeclarator') {
        trackScopedResultHelperDeclaration(
          node,
          scopes,
          hasResultReturn,
          scopedHelpers
        );
        trackVariableDeclarator(
          node,
          provenance,
          helperNames,
          namespaceHelpers,
          scopedHelpers,
          scopes,
          methodResults,
          resultAnnotations,
          narrowedIdentifiers
        );
        return;
      }
      if (node.type === 'AssignmentExpression') {
        trackAssignmentExpression(
          node,
          provenance,
          helperNames,
          namespaceHelpers,
          scopedHelpers,
          directAssignments,
          scopes,
          methodResults,
          narrowedIdentifiers
        );
        return;
      }
      if (node.type === 'ReturnStatement') {
        checkReturnStatement(
          node,
          provenance,
          scopes,
          filePath,
          sourceCode,
          ownerLabel,
          diagnostics,
          narrowedIdentifiers
        );
      }
    },
    { initialScopes, stopAtNestedFunctions: true }
  );
};

const isFunctionLike = (node: AstNode): boolean =>
  node.type === 'FunctionDeclaration' ||
  node.type === 'FunctionExpression' ||
  node.type === 'ArrowFunctionExpression';

const functionName = (node: AstNode, context: AstParentContext): string => {
  const declaredName = identifierName(getNodeId(node));
  if (declaredName) {
    return declaredName;
  }
  if (context.parent?.type === 'VariableDeclarator') {
    const assignedName = identifierName(getNodeId(context.parent));
    if (assignedName) {
      return assignedName;
    }
  }
  return 'anonymous function';
};

const functionOwnerLabel = (node: AstNode, context: AstParentContext): string =>
  `Function "${functionName(node, context)}"`;

export const noRedundantResultErrorWrap: WardenRule = {
  check(sourceCode: string, filePath: string): readonly WardenDiagnostic[] {
    if (isTestFile(filePath)) {
      return [];
    }

    const ast = parse(filePath, sourceCode);
    if (!ast) {
      return [];
    }

    const diagnostics: WardenDiagnostic[] = [];
    const methodProvenance = createResultMethodProvenance(ast, filePath);
    const resultTypeInfo = collectResultTypeInfo(ast, filePath);
    const strictResultTypeInfo = collectResultTypeInfo(ast, filePath, false);
    const hasResultReturn = createResultReturnTypeChecker(ast, resultTypeInfo);
    const helperNames = collectAllResultHelperNames(
      ast,
      filePath,
      hasResultReturn
    );
    const namespaceHelpers = collectNamespaceHelperImports(ast, filePath);
    const resultAnnotations = collectResultVariableAnnotations(
      ast,
      strictResultTypeInfo
    );
    const narrowing = createMixedResultNarrowingContext(
      ast,
      filePath,
      strictResultTypeInfo,
      false
    );
    const implementationStarts = new Set<number>();
    for (const def of findTrailDefinitions(ast)) {
      for (const implementation of findImplementationBodies(def.config, ast)) {
        // Trails can share one named function; judge its body once.
        if (implementationStarts.has(implementation.start)) {
          continue;
        }
        implementationStarts.add(implementation.start);
        checkFunctionBody(
          implementation,
          `Trail "${def.id}"`,
          filePath,
          sourceCode,
          helperNames,
          namespaceHelpers,
          hasResultReturn,
          diagnostics,
          methodProvenance,
          resultAnnotations,
          narrowing
        );
      }
    }
    walkWithParents(ast, (node, context) => {
      if (!isFunctionLike(node) || implementationStarts.has(node.start)) {
        return;
      }
      checkFunctionBody(
        node,
        functionOwnerLabel(node, context),
        filePath,
        sourceCode,
        helperNames,
        namespaceHelpers,
        hasResultReturn,
        diagnostics,
        methodProvenance,
        resultAnnotations,
        narrowing
      );
    });
    return diagnostics;
  },
  description:
    'Warn when code re-wraps an existing Result error with Result.err(x.error) instead of returning the Result directly.',
  name: RULE_NAME,
  severity: 'warn',
};
