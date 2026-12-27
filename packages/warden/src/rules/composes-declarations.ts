/**
 * Validates that `ctx.compose()` calls match the declared `composes` array.
 *
 * Statically analyzes trail `implementation` functions to find `ctx.compose('trailId', ...)`
 * and `ctx.compose(trailObject, ...)` calls and compares them against the `composes: [...]` declaration in the trail
 * config. Reports errors for undeclared compositions and warnings for unused ones.
 */

import {
  buildFrameworkNamespaceContext,
  extractTrailDefinition,
  findImplementationBodies,
  findTrailDefinitions,
  getNodeArguments,
  getNodeBodyNode,
  getNodeBodyStatements,
  getNodeCallee,
  getNodeDeclaration,
  getNodeDeclarations,
  getNodeId,
  getNodeInit,
  getNodeKey,
  getNodeKind,
  getNodeLeft,
  getNodeName,
  getNodeObject,
  getNodeParams,
  getNodeProperties,
  getNodeProperty,
  getNodeValue,
  getNodeValueNode,
  isScopeFrameNode,
  isShadowed,
  offsetToLine,
  parse,
  walkWithScopes,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';
import { createDirectBindingResolver } from './result-provenance-imports.js';
import {
  readDeclaredList,
  refersToModuleBinding,
  unwrapTypeOnly,
} from './source/declared-lists.js';
import { hasUnseenImplementation } from './source/implementations.js';
import { isTestFile } from './scan.js';
import type { WardenDiagnostic, WardenRule } from './types.js';

// ---------------------------------------------------------------------------
// Shared identifier helpers
// ---------------------------------------------------------------------------

/** Get the name of an Identifier node, or null. */
const identifierName = (node: AstNode | undefined): string | null => {
  if (node?.type !== 'Identifier') {
    return null;
  }
  return getNodeName(node) ?? null;
};

// ---------------------------------------------------------------------------
// String literal helpers
// ---------------------------------------------------------------------------

/** Check if a node is a string literal (covers `StringLiteral` and `Literal` with string value). */
const isStringLiteral = (node: AstNode): boolean => {
  if (node.type === 'StringLiteral') {
    return true;
  }
  if (node.type === 'Literal') {
    return typeof getNodeValue(node) === 'string';
  }
  return false;
};

/** Extract the string value from a string literal node. */
const getStringValue = (node: AstNode): string | null => {
  const val = getNodeValue(node);
  return typeof val === 'string' ? val : null;
};

// ---------------------------------------------------------------------------
// Const identifier resolution
// ---------------------------------------------------------------------------

/**
 * Best-effort resolution of `const NAME = 'value'` declarations via regex.
 *
 * Returns the string value if a simple `const <name> = '...'` or `"..."` is
 * found in the source. Returns null for anything more complex.
 */
const deriveConstString = (name: string, sourceCode: string): string | null => {
  const pattern = new RegExp(
    `const\\s+${name}\\s*=\\s*(?:'([^']*)'|"([^"]*)")`
  );
  const match = pattern.exec(sourceCode);
  if (!match) {
    return null;
  }
  return match[1] ?? match[2] ?? null;
};

/** Try to resolve an Identifier element to a string via const declaration. */
const resolveIdentifierElement = (
  el: AstNode,
  sourceCode: string
): string | null => {
  const name = identifierName(el);
  if (!name) {
    return null;
  }
  return deriveConstString(name, sourceCode);
};

/** Resolve an array element to a static trail ID when possible. */
const deriveComposeElementId = (
  element: AstNode,
  sourceCode: string
): string | null => {
  if (isStringLiteral(element)) {
    return getStringValue(element);
  }

  if (element.type === 'Identifier') {
    return resolveIdentifierElement(element, sourceCode);
  }

  return null;
};

// ---------------------------------------------------------------------------
// Declared composing extraction
// ---------------------------------------------------------------------------

interface DeclaredComposes {
  /** Statically resolved trail IDs from string literals / const identifiers. */
  readonly ids: ReadonlySet<string>;
  /**
   * True if any element could not be read, such as a trail object imported from
   * a package. When true, trail objects passed to `ctx.compose()` are not
   * reported, since the unread element may be the same trail.
   */
  readonly hasUnresolved: boolean;
  /** True when part of the list is not visible in this file. */
  readonly opaque: boolean;
  /** IDs that come from a named list, which other trails can share. */
  readonly sharedIds: ReadonlySet<string>;
  /** Names listed in the array, such as a trail object or an ID constant. */
  readonly names: ReadonlySet<string>;
  /** Trail IDs behind listed trail objects that Warden can read. */
  readonly trailObjectIds: ReadonlySet<string>;
}

type TrailIdResolver = (name: string) => string | null;

/**
 * Build a resolver from a module-level name to the trail ID it stands for: a
 * trail object or an ID constant, in this file or behind a relative import.
 */
const createTrailIdResolver = (
  ast: AstNode,
  filePath: string
): TrailIdResolver => {
  const resolveBinding = createDirectBindingResolver('const-only');
  return (name) => {
    const binding = resolveBinding({ ast, path: filePath }, name);
    const value = unwrapTypeOnly(binding?.node);
    if (!(binding && value)) {
      return null;
    }
    if (isStringLiteral(value)) {
      return getStringValue(value);
    }
    const definition = extractTrailDefinition(
      value,
      buildFrameworkNamespaceContext(binding.module.ast)
    );
    return definition?.kind === 'trail' ? definition.id : null;
  };
};

/**
 * Collect string IDs from array elements, resolving identifiers when possible.
 *
 * Trail-object references (`composes: [showGist]`) cannot be resolved at lint
 * time; they're normalized at runtime by `trail()`. When any entry is
 * unresolved, `hasUnresolved` is set so callers can soften diagnostics.
 */
const extractDeclaredComposes = (
  config: AstNode,
  ast: AstNode,
  sourceCode: string,
  resolveTrailId: TrailIdResolver
): DeclaredComposes => {
  const { elements, opaque } = readDeclaredList(config, 'composes', ast);
  const ids = new Set<string>();
  const names = new Set<string>();
  const sharedIds = new Set<string>();
  const trailObjectIds = new Set<string>();
  let hasUnresolved = opaque;
  for (const { node, shared } of elements) {
    const localName = identifierName(node);
    // A name bound in an inner scope, such as a factory parameter, is not the
    // module-level value of the same name.
    const isInnerBinding =
      localName !== null && !refersToModuleBinding(node, ast);
    const name = isInnerBinding ? null : localName;
    hasUnresolved ||= isInnerBinding;
    if (name) {
      names.add(name);
    }
    const id = deriveComposeElementId(node, sourceCode);
    if (!id) {
      const trailObjectId = name ? resolveTrailId(name) : null;
      if (trailObjectId) {
        trailObjectIds.add(trailObjectId);
      } else {
        hasUnresolved = true;
      }
      continue;
    }
    ids.add(id);
    if (shared) {
      sharedIds.add(id);
    }
  }
  return { hasUnresolved, ids, names, opaque, sharedIds, trailObjectIds };
};

// ---------------------------------------------------------------------------
// Called composing extraction — member expression helpers
// ---------------------------------------------------------------------------

const MEMBER_TYPES = new Set(['StaticMemberExpression', 'MemberExpression']);

/** Extract object and property Identifier names from a MemberExpression. */
const extractMemberPair = (
  callee: AstNode
): { objName: string; propName: string } | null => {
  if (!MEMBER_TYPES.has(callee.type)) {
    return null;
  }

  const objName = identifierName(getNodeObject(callee));
  const propName = identifierName(getNodeProperty(callee));

  return objName && propName ? { objName, propName } : null;
};

/**
 * Extract the second parameter name from a implementation function node.
 *
 * Handles `(input, ctx) => ...`, `async (input, context) => ...`,
 * `function(input, ctx) { ... }`, and defaulted params like
 * `(input, ctx = fallback) => ...` (AssignmentPattern whose `.left` is the
 * Identifier).
 */
const extractContextParamName = (
  implementationBody: AstNode
): string | null => {
  const params = implementationBody['params'] as readonly AstNode[] | undefined;
  if (!params || params.length < 2) {
    return null;
  }
  const [, param] = params;
  if (param?.type === 'AssignmentPattern') {
    const left = getNodeLeft(param);
    return identifierName(left);
  }
  return identifierName(param);
};

/** Extract the local name bound to `compose` inside an ObjectPattern Property. */
const extractComposeLocalName = (prop: AstNode): string | null => {
  if (prop.type !== 'Property') {
    return null;
  }
  const key = getNodeKey(prop);
  const value = getNodeValueNode(prop);
  const keyName = identifierName(key);
  if (keyName !== 'compose') {
    return null;
  }
  return identifierName(value) ?? keyName;
};

/** Collect `compose` local names from an ObjectPattern's properties. */
const collectComposeNamesFromPattern = (
  pattern: AstNode,
  names: Set<string>
): void => {
  const properties = getNodeProperties(pattern);
  for (const prop of properties ?? []) {
    const localName = extractComposeLocalName(prop);
    if (localName) {
      names.add(localName);
    }
  }
};

/** Check if a callee is a member-style compose call: <ctxName>.compose(...). */
const isMemberComposeCall = (
  callee: AstNode,
  ctxNames: ReadonlySet<string>
): boolean => {
  const pair = extractMemberPair(callee);
  return !!pair && ctxNames.has(pair.objName) && pair.propName === 'compose';
};

interface ExtractedComposeCall {
  readonly ids: readonly string[];
  /** Targets that are not string IDs, such as `ctx.compose(showGist, input)`. */
  readonly unresolved: readonly (AstNode | undefined)[];
}

const getBatchTupleTarget = (element: AstNode): AstNode | undefined => {
  if (element.type !== 'ArrayExpression') {
    return undefined;
  }
  const tupleElements = element['elements'] as readonly AstNode[] | undefined;
  return tupleElements?.[0];
};

/** Extract the targets of `ctx.compose([[trail, input], ...])`. */
const extractBatchCompose = (
  batch: AstNode,
  sourceCode: string
): ExtractedComposeCall => {
  const elements = batch['elements'] as readonly AstNode[] | undefined;
  const ids: string[] = [];
  const unresolved: (AstNode | undefined)[] = [];
  for (const element of elements ?? []) {
    const target = getBatchTupleTarget(element);
    const id = target ? deriveComposeElementId(target, sourceCode) : null;
    if (id) {
      ids.push(id);
    } else {
      unresolved.push(target);
    }
  }
  return { ids, unresolved };
};

const isComposeCallExpression = (
  callee: AstNode,
  ctxNames: ReadonlySet<string>,
  composeLocalNames: ReadonlySet<string>
): boolean =>
  isMemberComposeCall(callee, ctxNames) ||
  composeLocalNames.has(identifierName(callee) ?? '');

const extractComposeFirstArg = (node: AstNode): AstNode | undefined => {
  const args = node['arguments'] as readonly AstNode[] | undefined;
  return args?.[0];
};

const resolveComposeCallNode = (
  node: AstNode,
  ctxNames: ReadonlySet<string>,
  composeLocalNames: ReadonlySet<string>
): AstNode | null => {
  if (node.type !== 'CallExpression') {
    return null;
  }

  const callee = node['callee'] as AstNode | undefined;
  if (
    !callee ||
    !isComposeCallExpression(callee, ctxNames, composeLocalNames)
  ) {
    return null;
  }

  return node;
};

const resolveComposeCallTargets = (
  firstArg: AstNode | undefined,
  sourceCode: string
): ExtractedComposeCall => {
  if (firstArg?.type === 'ArrayExpression') {
    return extractBatchCompose(firstArg, sourceCode);
  }
  const id =
    firstArg && isStringLiteral(firstArg) ? getStringValue(firstArg) : null;
  return id
    ? { ids: [id], unresolved: [] }
    : { ids: [], unresolved: [firstArg] };
};

/**
 * Check if a node is a `<ctxName>.compose(...)` call and return any statically
 * resolvable target IDs.
 *
 * Also matches bare `compose(...)` calls only when `compose` was verifiably
 * destructured from the trail context. When the first argument is a non-string
 * expression (e.g. a trail object identifier like `ctx.compose(showGist,
 * input)`), marks the call as unresolved so callers can track that a compose
 * call exists but its target cannot be statically resolved.
 */
const extractComposeCall = (
  node: AstNode,
  ctxNames: ReadonlySet<string>,
  composeLocalNames: ReadonlySet<string>,
  sourceCode: string
): ExtractedComposeCall | null => {
  const composeCall = resolveComposeCallNode(node, ctxNames, composeLocalNames);
  if (!composeCall) {
    return null;
  }

  return resolveComposeCallTargets(
    extractComposeFirstArg(composeCall),
    sourceCode
  );
};

/**
 * Build the set of context parameter names to match against.
 *
 * Returns ONLY the actual second-parameter name from the implementation signature.
 * No seeded defaults: if the implementation has no second parameter, the returned set
 * is empty and no `ctx.compose(...)` / `context.compose(...)` calls are tracked
 * for that implementation. An unrelated closure-scoped `ctx` identifier is not the
 * trail context and must not be treated as one.
 *
 * Mirrors `fires-declarations.ts` and `resource-declarations.ts` for the same
 * reason.
 */
const buildCtxNames = (body: AstNode): ReadonlySet<string> => {
  const ctxNames = new Set<string>();
  const paramName = extractContextParamName(body);
  if (paramName) {
    ctxNames.add(paramName);
  }
  return ctxNames;
};

const getCtxDestructurePattern = (
  node: AstNode,
  ctxNames: ReadonlySet<string>
): AstNode | null => {
  if (node.type !== 'VariableDeclarator') {
    return null;
  }
  const id = getNodeId(node);
  const init = getNodeInit(node);
  if (!id || id.type !== 'ObjectPattern' || !init) {
    return null;
  }
  const initName = identifierName(init);
  return initName && ctxNames.has(initName) ? id : null;
};

const getTopLevelStatements = (body: AstNode): readonly AstNode[] => {
  if (body.type === 'BlockStatement') {
    return getNodeBodyStatements(body);
  }
  const blockBody = getNodeBodyNode(body);
  if (!blockBody || blockBody.type !== 'BlockStatement') {
    return [];
  }
  return getNodeBodyStatements(blockBody);
};

const collectComposeNamesFromDeclaration = (
  stmt: AstNode,
  ctxNames: ReadonlySet<string>,
  names: Set<string>
): void => {
  if (stmt.type !== 'VariableDeclaration') {
    return;
  }
  const kind = getNodeKind(stmt);
  if (kind !== 'const') {
    return;
  }
  const declarations = getNodeDeclarations(stmt);
  for (const decl of declarations) {
    const pattern = getCtxDestructurePattern(decl, ctxNames);
    if (pattern) {
      collectComposeNamesFromPattern(pattern, names);
    }
  }
};

const collectDestructuredComposeNames = (
  body: AstNode,
  ctxNames: ReadonlySet<string>
): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const stmt of getTopLevelStatements(body)) {
    collectComposeNamesFromDeclaration(stmt, ctxNames, names);
  }
  return names;
};

interface ComposeHelper {
  readonly body: AstNode;
  readonly params: readonly AstNode[];
}

const isFunctionLikeNode = (
  node: AstNode | null | undefined
): node is AstNode =>
  node !== null &&
  node !== undefined &&
  (node.type === 'ArrowFunctionExpression' ||
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression');

const helperFromFunctionNode = (
  node: AstNode | null | undefined
): ComposeHelper | null => {
  if (!isFunctionLikeNode(node)) {
    return null;
  }
  const body = getNodeBodyNode(node);
  return body ? { body, params: getNodeParams(node) } : null;
};

const addFunctionHelper = (
  node: AstNode,
  helpers: Map<string, ComposeHelper>
): void => {
  if (node.type !== 'FunctionDeclaration') {
    return;
  }
  const name = identifierName(getNodeId(node));
  const helper = helperFromFunctionNode(node);
  if (name && helper) {
    helpers.set(name, helper);
  }
};

const addVariableHelpers = (
  node: AstNode,
  helpers: Map<string, ComposeHelper>
): void => {
  if (node.type !== 'VariableDeclaration' || getNodeKind(node) !== 'const') {
    return;
  }
  for (const declaration of getNodeDeclarations(node)) {
    const name = identifierName(getNodeId(declaration));
    const helper = helperFromFunctionNode(getNodeInit(declaration));
    if (name && helper) {
      helpers.set(name, helper);
    }
  }
};

const unwrapTopLevelDeclaration = (node: AstNode): AstNode =>
  node.type === 'ExportNamedDeclaration'
    ? (getNodeDeclaration(node) ?? node)
    : node;

const collectComposeHelpers = (
  ast: AstNode
): ReadonlyMap<string, ComposeHelper> => {
  const helpers = new Map<string, ComposeHelper>();
  for (const statement of getNodeBodyStatements(ast)) {
    const declaration = unwrapTopLevelDeclaration(statement);
    addFunctionHelper(declaration, helpers);
    addVariableHelpers(declaration, helpers);
  }
  return helpers;
};

const collectHelperCtxNames = (
  call: AstNode,
  helper: ComposeHelper,
  ctxNames: ReadonlySet<string>
): ReadonlySet<string> => {
  const names = new Set<string>();
  const args = getNodeArguments(call);
  for (const [index, param] of helper.params.entries()) {
    const argName = identifierName(args[index]);
    const paramName = identifierName(param);
    if (argName && paramName && ctxNames.has(argName)) {
      names.add(paramName);
    }
  }
  return names;
};

const findHelperCall = (
  node: AstNode | null | undefined,
  helpers: ReadonlyMap<string, ComposeHelper>
): { readonly helper: ComposeHelper; readonly name: string } | null => {
  if (node?.type !== 'CallExpression') {
    return null;
  }
  const calleeName = identifierName(getNodeCallee(node));
  if (!calleeName) {
    return null;
  }
  const helper = helpers.get(calleeName);
  return helper ? { helper, name: calleeName } : null;
};

interface CalledComposes {
  /** Statically resolved trail IDs from string literal arguments. */
  readonly ids: Set<string>;
  /** Module-level names passed to `ctx.compose()`, such as a trail object. */
  readonly names: Set<string>;
  /**
   * True if any `ctx.compose()` call used a target that is neither a string ID
   * nor a module-level name, such as a trail ID computed at runtime.
   */
  hasDynamic: boolean;
  /**
   * True if a non-string target was passed to `.compose()` on an inner binding
   * that reuses the context's name. It may or may not be the trail context.
   */
  hasShadowed: boolean;
}

/**
 * Build the test for whether a name inside an implementation body still means
 * the context binding of that body. The outermost frames belong to the body
 * itself: the seeded helper names, its parameters, and its top-level block.
 */
const innerShadowTest = (
  body: AstNode
): ((name: string, scopes: readonly ReadonlySet<string>[]) => boolean) => {
  const block = isFunctionLikeNode(body) ? getNodeBodyNode(body) : undefined;
  const hasOwnBlock =
    block?.type === 'BlockStatement' || block?.type === 'FunctionBody';
  const ownFrames = 1 + Number(isScopeFrameNode(body)) + Number(hasOwnBlock);
  return (name, scopes) =>
    scopes.slice(0, -ownFrames).some((scope) => scope.has(name));
};

/** The name a compose call is made through: `ctx` or a destructured `compose`. */
const composeReceiverName = (node: AstNode): string | null => {
  const callee = getNodeCallee(node);
  return callee
    ? (extractMemberPair(callee)?.objName ?? identifierName(callee))
    : null;
};

const recordUnresolvedTarget = (
  target: AstNode | undefined,
  ast: AstNode,
  called: CalledComposes
): void => {
  const name = identifierName(target);
  if (target && name && refersToModuleBinding(target, ast)) {
    called.names.add(name);
  } else {
    called.hasDynamic = true;
  }
};

/** Collect compose call results from a single implementation body. */
const collectComposeCallsFromBody = (
  body: AstNode,
  called: CalledComposes,
  sourceCode: string,
  helpers: ReadonlyMap<string, ComposeHelper>,
  ast: AstNode,
  inheritedCtxNames?: ReadonlySet<string>,
  visitedHelpers = new Set<string>()
): void => {
  const ctxNames = inheritedCtxNames ?? buildCtxNames(body);
  const composeLocalNames = collectDestructuredComposeNames(body, ctxNames);
  const isInnerShadow = innerShadowTest(body);

  walkWithScopes(
    body,
    (node, scopeStack) => {
      const extracted = extractComposeCall(
        node,
        ctxNames,
        composeLocalNames,
        sourceCode
      );
      if (extracted) {
        for (const id of extracted.ids) {
          called.ids.add(id);
        }
        const receiver = composeReceiverName(node);
        const isShadowedReceiver =
          receiver !== null && isInnerShadow(receiver, scopeStack);
        for (const target of extracted.unresolved) {
          if (isShadowedReceiver) {
            called.hasShadowed = true;
          } else {
            recordUnresolvedTarget(target, ast, called);
          }
        }
      }

      const helperCall = findHelperCall(node, helpers);
      if (
        !helperCall ||
        visitedHelpers.has(helperCall.name) ||
        isShadowed(helperCall.name, scopeStack)
      ) {
        return;
      }
      const helperCtxNames = collectHelperCtxNames(
        node,
        helperCall.helper,
        ctxNames
      );
      if (helperCtxNames.size === 0) {
        return;
      }
      visitedHelpers.add(helperCall.name);
      collectComposeCallsFromBody(
        helperCall.helper.body,
        called,
        sourceCode,
        helpers,
        ast,
        helperCtxNames,
        visitedHelpers
      );
    },
    { initialScopes: [new Set(helpers.keys())] }
  );
};

/** Walk implementation bodies and collect all statically resolvable ctx.compose() trail IDs. */
const extractCalledComposes = (
  config: AstNode,
  ast: AstNode,
  sourceCode: string
): CalledComposes => {
  const called: CalledComposes = {
    hasDynamic: false,
    hasShadowed: false,
    ids: new Set(),
    names: new Set(),
  };
  const helpers = collectComposeHelpers(ast);
  for (const body of findImplementationBodies(config, ast)) {
    collectComposeCallsFromBody(body, called, sourceCode, helpers, ast);
  }
  return called;
};

// ---------------------------------------------------------------------------
// Diagnostic builders
// ---------------------------------------------------------------------------

const buildUndeclaredDiagnostic = (
  trailId: string,
  composedId: string,
  filePath: string,
  line: number
): WardenDiagnostic => ({
  filePath,
  line,
  message: `Trail "${trailId}": ctx.compose('${composedId}') called but '${composedId}' is not declared in composes. Add it to the trail composes array: composes: ['${composedId}', ...].`,
  rule: 'composes-declarations',
  severity: 'error',
});

const buildUnusedDiagnostic = (
  trailId: string,
  composedId: string,
  filePath: string,
  line: number
): WardenDiagnostic => ({
  filePath,
  line,
  message: `Trail "${trailId}": '${composedId}' declared in composes but ctx.compose('${composedId}') never called`,
  rule: 'composes-declarations',
  severity: 'warn',
});

const buildUndeclaredNameDiagnostic = (
  trailId: string,
  name: string,
  filePath: string,
  line: number
): WardenDiagnostic => ({
  filePath,
  line,
  message: `Trail "${trailId}": ctx.compose(${name}, ...) called but ${name} is not declared in composes. Add it to the trail composes array: composes: [${name}, ...].`,
  rule: 'composes-declarations',
  severity: 'error',
});

const buildMissingComposesDiagnostic = (
  trailId: string,
  filePath: string,
  line: number
): WardenDiagnostic => ({
  filePath,
  line,
  message: `Trail "${trailId}": ctx.compose(...) called but the trail declares no composes. List every trail it can compose: composes: [...].`,
  rule: 'composes-declarations',
  severity: 'error',
});

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/** Emit error for each called ID not present in declared set. */
const reportUndeclared = (
  called: ReadonlySet<string>,
  declared: ReadonlySet<string>,
  ctx: {
    trailId: string;
    filePath: string;
    line: number;
  },
  diagnostics: WardenDiagnostic[]
): void => {
  for (const id of called) {
    if (!declared.has(id)) {
      diagnostics.push(
        buildUndeclaredDiagnostic(ctx.trailId, id, ctx.filePath, ctx.line)
      );
    }
  }
};

/** Emit warning for each declared ID not present in called set. */
const reportUnused = (
  declared: ReadonlySet<string>,
  called: ReadonlySet<string>,
  ctx: { trailId: string; filePath: string; line: number },
  diagnostics: WardenDiagnostic[]
): void => {
  for (const id of declared) {
    if (!called.has(id)) {
      diagnostics.push(
        buildUnusedDiagnostic(ctx.trailId, id, ctx.filePath, ctx.line)
      );
    }
  }
};

/**
 * Report `ctx.compose()` targets that are not string IDs and that the trail
 * does not declare. A trail that declares nothing cannot have declared them. A
 * trail that declares something else is reported only when Warden can read every
 * declaration and the target, so that an ID computed at runtime is not a guess.
 */
const reportUndeclaredTargets = (
  called: CalledComposes,
  declared: DeclaredComposes,
  resolveTrailId: TrailIdResolver,
  ctx: { trailId: string; filePath: string; line: number },
  diagnostics: WardenDiagnostic[]
): void => {
  const declaresNothing =
    declared.ids.size === 0 &&
    declared.trailObjectIds.size === 0 &&
    !declared.hasUnresolved;
  if (declaresNothing && called.hasDynamic) {
    diagnostics.push(
      buildMissingComposesDiagnostic(ctx.trailId, ctx.filePath, ctx.line)
    );
  }
  if (declared.hasUnresolved) {
    return;
  }
  for (const name of called.names) {
    const id = resolveTrailId(name);
    const isDeclared =
      declared.names.has(name) ||
      (id !== null &&
        (declared.ids.has(id) || declared.trailObjectIds.has(id)));
    if (!isDeclared && (declaresNothing || id !== null)) {
      diagnostics.push(
        buildUndeclaredNameDiagnostic(ctx.trailId, name, ctx.filePath, ctx.line)
      );
    }
  }
};

const checkTrailDefinition = (
  def: { id: string; config: AstNode; start: number },
  ast: AstNode,
  filePath: string,
  sourceCode: string,
  resolveTrailId: TrailIdResolver,
  diagnostics: WardenDiagnostic[]
): void => {
  const declared = extractDeclaredComposes(
    def.config,
    ast,
    sourceCode,
    resolveTrailId
  );
  const called = extractCalledComposes(def.config, ast, sourceCode);

  const line = offsetToLine(sourceCode, def.start);
  const ctx = { filePath, line, trailId: def.id };

  if (!declared.opaque) {
    reportUndeclared(
      called.ids,
      new Set([...declared.ids, ...declared.trailObjectIds]),
      ctx,
      diagnostics
    );
  }
  reportUndeclaredTargets(called, declared, resolveTrailId, ctx, diagnostics);

  // When all ctx.compose() calls are statically resolved, report unused
  // declarations. When some calls use trail object references (unresolved),
  // skip — a declared string like 'gist.show' might be the target of an
  // unresolved `ctx.compose(showGist)` call, producing false positives.
  const usesOnlyStringIds =
    !(called.hasDynamic || called.hasShadowed) && called.names.size === 0;
  if (usesOnlyStringIds && !hasUnseenImplementation(def.config, ast)) {
    const accountedFor = new Set([...called.ids, ...declared.sharedIds]);
    reportUnused(declared.ids, accountedFor, ctx, diagnostics);
  }
};

// ---------------------------------------------------------------------------
// Rule
// ---------------------------------------------------------------------------

/**
 * Validates that `ctx.compose()` calls align with declared `composes` arrays.
 */
export const composesDeclarations: WardenRule = {
  check(sourceCode: string, filePath: string): readonly WardenDiagnostic[] {
    if (isTestFile(filePath)) {
      return [];
    }

    const ast = parse(filePath, sourceCode);
    if (!ast) {
      return [];
    }

    const diagnostics: WardenDiagnostic[] = [];
    const resolveTrailId = createTrailIdResolver(ast, filePath);

    for (const def of findTrailDefinitions(ast)) {
      checkTrailDefinition(
        def,
        ast,
        filePath,
        sourceCode,
        resolveTrailId,
        diagnostics
      );
    }

    return diagnostics;
  },
  description:
    'Ensure ctx.compose() calls match the declared composes array in trail definitions.',
  name: 'composes-declarations',
  severity: 'error',
};
