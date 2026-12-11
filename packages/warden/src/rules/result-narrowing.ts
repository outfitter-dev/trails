/**
 * Bounded, AST-backed flow-sensitive narrowing for mixed `Result | Raw` unions.
 *
 * Shared by `implementation-returns-result` and `no-redundant-result-error-wrap`
 * so narrowed `Result` branches are recognized consistently without eroding
 * false-positive protection on unnarrowed unions or non-Result carriers.
 */
import {
  collectPatternBindingNames,
  collectScopeFrameBindings,
  getNodeAlternate,
  getNodeArgument,
  getNodeArguments,
  getNodeBodyNode,
  getNodeBodyStatements,
  getNodeCallee,
  getNodeCases,
  getNodeComputed,
  getNodeConsequent,
  getNodeDeclaration,
  getNodeDeclarations,
  getNodeDiscriminant,
  getNodeElements,
  getNodeExported,
  getNodeExportKind,
  getNodeExpression,
  getNodeId,
  getNodeImported,
  getNodeInit,
  getNodeKey,
  getNodeKind,
  getNodeLeft,
  getNodeLocal,
  getNodeName,
  getNodeObject,
  getNodeOperator,
  getNodeParam,
  getNodeProperties,
  getNodeProperty,
  getNodeRight,
  getNodeSource,
  getNodeSpecifiers,
  getNodeTest,
  getNodeValue,
  getNodeValueNode,
  identifierName,
  isAstNode,
  isFunctionLike,
  isMemberAccessNonComputed,
  walk,
  walkWithScopes,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';
import {
  collectModuleDeclarations,
  loadParsedModuleAst,
  resolveRelativeImportPath,
} from './result-provenance-imports.js';
import { collectResultTypeInfo } from './result-type-barrels.js';
import type { ResultTypeInfo } from './result-type-barrels.js';
import {
  collectMixedResultVariableAnnotations,
  createMixedResultReturnTypeChecker,
  createResultTypePredicateChecker,
} from './result-variable-annotations.js';
import type {
  MixedResultReturnInfo,
  MixedResultReturnTypeChecker,
  NonResultBranchKind,
  ResultTypePredicateChecker,
} from './result-variable-annotations.js';

type ScopeFrame = ReadonlySet<string>;

const ALL_NON_RESULT_KINDS: readonly NonResultBranchKind[] = [
  'bigint',
  'boolean',
  'function',
  'null',
  'number',
  'other',
  'string',
  'symbol',
  'undefined',
];

const TYPEOF_NON_OBJECT_KINDS: readonly NonResultBranchKind[] = [
  'bigint',
  'boolean',
  'function',
  'number',
  'string',
  'symbol',
  'undefined',
];

const TYPEOF_TO_KIND: Readonly<Record<string, NonResultBranchKind>> = {
  bigint: 'bigint',
  boolean: 'boolean',
  function: 'function',
  number: 'number',
  string: 'string',
  symbol: 'symbol',
  undefined: 'undefined',
};

interface NarrowingEffect {
  /** Non-Result branch kinds proven absent for a variable name. */
  readonly eliminated: Map<string, Set<NonResultBranchKind>>;
  /** Variables proven directly to be `Result` via a `v is Result<...>` predicate. */
  readonly provenResult: Set<string>;
}

interface BranchEffects {
  readonly falsy: NarrowingEffect;
  readonly truthy: NarrowingEffect;
}

const emptyEffect = (): NarrowingEffect => ({
  eliminated: new Map(),
  provenResult: new Set(),
});

const emptyBranchEffects = (): BranchEffects => ({
  falsy: emptyEffect(),
  truthy: emptyEffect(),
});

const addEliminated = (
  effect: NarrowingEffect,
  name: string,
  kinds: readonly NonResultBranchKind[]
): void => {
  const existing =
    effect.eliminated.get(name) ?? new Set<NonResultBranchKind>();
  for (const kind of kinds) {
    existing.add(kind);
  }
  effect.eliminated.set(name, existing);
};

const mergeEffects = (
  a: NarrowingEffect,
  b: NarrowingEffect
): NarrowingEffect => {
  const merged = emptyEffect();
  for (const source of [a, b]) {
    for (const [name, kinds] of source.eliminated) {
      addEliminated(merged, name, [...kinds]);
    }
    for (const name of source.provenResult) {
      merged.provenResult.add(name);
    }
  }
  return merged;
};

const unwrapParens = (node: AstNode | undefined): AstNode | undefined => {
  let current = node;
  while (current?.type === 'ParenthesizedExpression') {
    current = getNodeExpression(current);
  }
  return current;
};

const isNullLiteral = (node: AstNode | undefined): boolean =>
  node?.type === 'Literal' && getNodeValue(node) === null;

const isUndefinedIdentifier = (
  node: AstNode | undefined,
  scopes: readonly ScopeFrame[]
): boolean =>
  identifierName(node) === 'undefined' &&
  !scopes.some((frame) => frame.has('undefined'));

const typeofTargetName = (node: AstNode | undefined): string | null => {
  const unwrapped = unwrapParens(node);
  if (
    unwrapped?.type !== 'UnaryExpression' ||
    getNodeOperator(unwrapped) !== 'typeof'
  ) {
    return null;
  }
  return identifierName(unwrapParens(getNodeArgument(unwrapped)));
};

const stringLiteralValue = (node: AstNode | undefined): string | null => {
  const unwrapped = unwrapParens(node);
  if (unwrapped?.type !== 'Literal') {
    return null;
  }
  const value = getNodeValue(unwrapped);
  return typeof value === 'string' ? value : null;
};

interface PredicateLookup {
  readonly modulePredicates: ReadonlySet<string>;
  readonly namespacePredicates: ReadonlyMap<string, ReadonlySet<string>>;
  readonly scopedPredicates: ReadonlyMap<ScopeFrame, ReadonlySet<string>>;
}

const isKnownResultPredicateCall = (
  node: AstNode,
  scopes: readonly ScopeFrame[],
  predicates: PredicateLookup
): string | null => {
  if (node.type !== 'CallExpression') {
    return null;
  }
  const args = getNodeArguments(node);
  if (args.length !== 1) {
    return null;
  }
  const targetName = identifierName(unwrapParens(args[0]));
  if (!targetName) {
    return null;
  }
  const callee = unwrapParens(getNodeCallee(node));
  if (!callee) {
    return null;
  }
  const directName = identifierName(callee);
  if (directName) {
    const binding = scopes.find((frame) => frame.has(directName));
    if (binding) {
      return predicates.scopedPredicates.get(binding)?.has(directName)
        ? targetName
        : null;
    }
    return predicates.modulePredicates.has(directName) ? targetName : null;
  }
  if (isMemberAccessNonComputed(callee)) {
    const ns = identifierName(getNodeObject(callee));
    const prop = identifierName(getNodeProperty(callee));
    if (
      ns &&
      prop &&
      !scopes.some((frame) => frame.has(ns)) &&
      predicates.namespacePredicates.get(ns)?.has(prop)
    ) {
      return targetName;
    }
  }
  return null;
};

const nullishEqualityKinds = (
  other: AstNode | undefined,
  isLoose: boolean,
  scopes: readonly ScopeFrame[]
): readonly NonResultBranchKind[] | null => {
  const isNull = isNullLiteral(other);
  const isUndef = isUndefinedIdentifier(other, scopes);
  if (!(isNull || isUndef)) {
    return null;
  }
  if (isLoose) {
    return ['null', 'undefined'];
  }
  return isNull ? ['null'] : ['undefined'];
};

const applyTypeofEqualityNarrowing = (
  left: AstNode | undefined,
  right: AstNode | undefined,
  positiveEq: boolean,
  effects: BranchEffects,
  targetEffect: NarrowingEffect
): boolean => {
  const typeofLeft = typeofTargetName(left);
  const typeofRight = typeofTargetName(right);
  const typeofName = typeofLeft ?? typeofRight;
  const typeofLiteral = stringLiteralValue(typeofLeft ? right : left);
  if (!(typeofName && typeofLiteral)) {
    return false;
  }
  if (typeofLiteral === 'object') {
    const objectEffect = positiveEq ? effects.truthy : effects.falsy;
    addEliminated(objectEffect, typeofName, TYPEOF_NON_OBJECT_KINDS);
    return true;
  }
  const primitiveKind = TYPEOF_TO_KIND[typeofLiteral];
  if (primitiveKind) {
    addEliminated(targetEffect, typeofName, [primitiveKind]);
  }
  return true;
};

const extractEqualityNarrowing = (
  leftRaw: AstNode | undefined,
  rightRaw: AstNode | undefined,
  operator: string,
  scopes: readonly ScopeFrame[]
): BranchEffects => {
  const effects = emptyBranchEffects();
  const isStrict = operator === '===' || operator === '!==';
  const isLoose = operator === '==' || operator === '!=';
  if (!(isStrict || isLoose)) {
    return effects;
  }
  const left = unwrapParens(leftRaw);
  const right = unwrapParens(rightRaw);
  const positiveEq = operator === '===' || operator === '==';
  const targetEffect = positiveEq ? effects.falsy : effects.truthy;

  if (
    applyTypeofEqualityNarrowing(left, right, positiveEq, effects, targetEffect)
  ) {
    return effects;
  }

  const leftId = identifierName(left);
  const rightKinds = leftId
    ? nullishEqualityKinds(right, isLoose, scopes)
    : null;
  if (leftId && rightKinds) {
    addEliminated(targetEffect, leftId, rightKinds);
    return effects;
  }
  const rightId = identifierName(right);
  const leftKinds = rightId
    ? nullishEqualityKinds(left, isLoose, scopes)
    : null;
  if (rightId && leftKinds) {
    addEliminated(targetEffect, rightId, leftKinds);
  }
  return effects;
};

const extractNarrowingFromTest = (
  testRaw: AstNode | undefined,
  scopes: readonly ScopeFrame[],
  predicates: PredicateLookup
): BranchEffects => {
  const test = unwrapParens(testRaw);
  if (!test) {
    return emptyBranchEffects();
  }
  if (test.type === 'UnaryExpression' && getNodeOperator(test) === '!') {
    const inner = extractNarrowingFromTest(
      getNodeArgument(test),
      scopes,
      predicates
    );
    return { falsy: inner.truthy, truthy: inner.falsy };
  }
  if (test.type === 'LogicalExpression') {
    const op = getNodeOperator(test);
    const left = extractNarrowingFromTest(
      getNodeLeft(test),
      scopes,
      predicates
    );
    const right = extractNarrowingFromTest(
      getNodeRight(test),
      scopes,
      predicates
    );
    if (op === '&&') {
      return {
        falsy: emptyEffect(),
        truthy: mergeEffects(left.truthy, right.truthy),
      };
    }
    if (op === '||') {
      return {
        falsy: mergeEffects(left.falsy, right.falsy),
        truthy: emptyEffect(),
      };
    }
    return emptyBranchEffects();
  }
  if (test.type === 'BinaryExpression') {
    const operator = getNodeOperator(test);
    return operator
      ? extractEqualityNarrowing(
          getNodeLeft(test),
          getNodeRight(test),
          operator,
          scopes
        )
      : emptyBranchEffects();
  }
  if (test.type === 'Identifier') {
    const name = getNodeName(test);
    const effects = emptyBranchEffects();
    if (name) {
      // Truthy eliminates null and undefined; Result objects are always truthy.
      addEliminated(effects.truthy, name, ['null', 'undefined']);
    }
    return effects;
  }
  const predicateTarget = isKnownResultPredicateCall(test, scopes, predicates);
  if (predicateTarget) {
    const effects = emptyBranchEffects();
    effects.truthy.provenResult.add(predicateTarget);
    addEliminated(effects.truthy, predicateTarget, ALL_NON_RESULT_KINDS);
    return effects;
  }
  return emptyBranchEffects();
};

const containsBreakStatement = (node: AstNode): boolean => {
  let found = false;
  walk(node, (child) => {
    if (child.type === 'BreakStatement') {
      found = true;
    }
  });
  return found;
};

const statementAlwaysExits = (node: AstNode | undefined): boolean => {
  if (!node) {
    return false;
  }
  if (node.type === 'ReturnStatement' || node.type === 'ThrowStatement') {
    return true;
  }
  // Bail conservatively if a break could escape an enclosing labeled block/if.
  if (containsBreakStatement(node)) {
    return false;
  }
  if (node.type === 'BlockStatement' || node.type === 'FunctionBody') {
    return getNodeBodyStatements(node).some(statementAlwaysExits);
  }
  if (node.type === 'IfStatement') {
    return (
      statementAlwaysExits(getNodeConsequent(node)) &&
      statementAlwaysExits(getNodeAlternate(node))
    );
  }
  return false;
};

const dropEffectNames = (
  effect: NarrowingEffect,
  names: ReadonlySet<string>
): NarrowingEffect => {
  if (names.size === 0) {
    return effect;
  }
  const eliminated = new Map<string, Set<NonResultBranchKind>>();
  for (const [name, kinds] of effect.eliminated) {
    if (!names.has(name)) {
      eliminated.set(name, new Set(kinds));
    }
  }
  const provenResult = new Set<string>();
  for (const name of effect.provenResult) {
    if (!names.has(name)) {
      provenResult.add(name);
    }
  }
  return { eliminated, provenResult };
};

const dropBranchEffectNames = (
  effects: BranchEffects,
  names: ReadonlySet<string>
): BranchEffects =>
  names.size === 0
    ? effects
    : {
        falsy: dropEffectNames(effects.falsy, names),
        truthy: dropEffectNames(effects.truthy, names),
      };

const getSwitchCaseConsequents = (switchCase: AstNode): readonly AstNode[] => {
  const { consequent } = switchCase;
  if (!Array.isArray(consequent)) {
    return [];
  }
  return consequent.filter(isAstNode);
};

type MixedVarState = Map<
  ScopeFrame,
  Map<string, ReadonlySet<NonResultBranchKind>>
>;

const cloneMixedVarState = (state: MixedVarState): MixedVarState => {
  const copy: MixedVarState = new Map();
  for (const [scope, entries] of state) {
    const inner = new Map<string, ReadonlySet<NonResultBranchKind>>();
    for (const [name, kinds] of entries) {
      inner.set(name, new Set(kinds));
    }
    copy.set(scope, inner);
  }
  return copy;
};

const findScope = (
  name: string,
  scopes: readonly ScopeFrame[]
): ScopeFrame | undefined => scopes.find((frame) => frame.has(name));

const setMixedVar = (
  state: MixedVarState,
  scope: ScopeFrame,
  name: string,
  kinds: ReadonlySet<NonResultBranchKind>
): void => {
  const existing = state.get(scope) ?? new Map();
  existing.set(name, new Set(kinds));
  state.set(scope, existing);
};

const clearMixedVar = (
  state: MixedVarState,
  scope: ScopeFrame,
  name: string
): void => {
  state.get(scope)?.delete(name);
};

const applyNarrowingEffect = (
  state: MixedVarState,
  effect: NarrowingEffect,
  scopes: readonly ScopeFrame[]
): MixedVarState => {
  if (effect.eliminated.size === 0 && effect.provenResult.size === 0) {
    return cloneMixedVarState(state);
  }
  const next = cloneMixedVarState(state);
  for (const name of effect.provenResult) {
    const scope = findScope(name, scopes);
    if (scope) {
      setMixedVar(next, scope, name, new Set());
    }
  }
  for (const [name, eliminated] of effect.eliminated) {
    const scope = findScope(name, scopes);
    if (!scope) {
      continue;
    }
    const current = next.get(scope)?.get(name);
    if (!current || current.size === 0) {
      continue;
    }
    const remaining = new Set<NonResultBranchKind>();
    for (const kind of current) {
      if (!eliminated.has(kind)) {
        remaining.add(kind);
      }
    }
    setMixedVar(next, scope, name, remaining);
  }
  return next;
};

const collectVarNamesInStatementList = (
  statements: readonly AstNode[]
): ReadonlySet<string> => {
  const vars = new Set<string>();
  for (const statement of statements) {
    if (
      statement.type === 'VariableDeclaration' &&
      getNodeKind(statement) === 'var'
    ) {
      for (const declarator of getNodeDeclarations(statement)) {
        const id = getNodeId(declarator);
        if (id) {
          for (const name of collectPatternBindingNames(id)) {
            vars.add(name);
          }
        }
      }
    }
  }
  return vars;
};

const collectScopeStatements = (node: AstNode): readonly AstNode[] => {
  if (node.type === 'BlockStatement' || node.type === 'FunctionBody') {
    return getNodeBodyStatements(node);
  }
  if (node.type === 'SwitchStatement') {
    return getNodeCases(node).flatMap(getSwitchCaseConsequents);
  }
  if (node.type === 'ForStatement') {
    const init = getNodeInit(node);
    return init?.type === 'VariableDeclaration' ? [init] : [];
  }
  if (node.type === 'ForInStatement' || node.type === 'ForOfStatement') {
    const left = getNodeLeft(node);
    return left?.type === 'VariableDeclaration' ? [left] : [];
  }
  return [];
};

const collectLexicalScopeFrame = (node: AstNode): ScopeFrame => {
  const frame = collectScopeFrameBindings(node);
  if (frame.size === 0) {
    return frame;
  }
  const varNames = collectVarNamesInStatementList(collectScopeStatements(node));
  if (varNames.size === 0) {
    return frame;
  }
  const lexical = new Set<string>();
  for (const name of frame) {
    if (!varNames.has(name)) {
      lexical.add(name);
    }
  }
  return lexical;
};

const addPatternOrVarDeclNames = (
  target: AstNode,
  written: Set<string>,
  requireInitForVar: boolean
): void => {
  if (target.type === 'VariableDeclaration') {
    if (getNodeKind(target) !== 'var') {
      return;
    }
    for (const declarator of getNodeDeclarations(target)) {
      const id = getNodeId(declarator);
      if (id && (!requireInitForVar || getNodeInit(declarator))) {
        for (const name of collectPatternBindingNames(id)) {
          written.add(name);
        }
      }
    }
    return;
  }
  for (const name of collectPatternBindingNames(target)) {
    written.add(name);
  }
};

const collectWrittenNames = (
  node: AstNode | undefined
): ReadonlySet<string> => {
  const written = new Set<string>();
  if (!node) {
    return written;
  }
  // Conservatively descend through nested closures so outer-variable writes invalidate.
  walk(node, (child) => {
    if (
      child.type === 'AssignmentExpression' ||
      child.type === 'ForInStatement' ||
      child.type === 'ForOfStatement'
    ) {
      const left = unwrapParens(getNodeLeft(child));
      if (left) {
        addPatternOrVarDeclNames(left, written, false);
      }
      return;
    }
    if (child.type === 'UpdateExpression') {
      const name = identifierName(unwrapParens(getNodeArgument(child)));
      if (name) {
        written.add(name);
      }
      return;
    }
    if (child.type === 'VariableDeclaration') {
      addPatternOrVarDeclNames(child, written, true);
    }
  });
  return written;
};

const collectClosureWrittenNames = (body: AstNode): ReadonlySet<string> => {
  const written = new Set<string>();
  walk(body, (node) => {
    if (node !== body && isFunctionLike(node)) {
      for (const name of collectWrittenNames(node)) {
        written.add(name);
      }
    }
  });
  return written;
};

interface ModuleNarrowingExports {
  readonly mixedHelpers: ReadonlyMap<string, MixedResultReturnInfo>;
  readonly predicates: ReadonlySet<string>;
}

const MAX_IMPORT_HOP_DEPTH = 1;
const targetMixedExportCache = new Map<string, ModuleNarrowingExports>();

/** Clear cached cross-file mixed-Result and predicate export maps. */
export const clearResultNarrowingCache = (): void => {
  targetMixedExportCache.clear();
};

const collectLocalMixedAndPredicateHelpers = (
  ast: AstNode,
  hasMixedReturn: MixedResultReturnTypeChecker,
  isResultPredicate: ResultTypePredicateChecker,
  moduleWritten: ReadonlySet<string>
): ModuleNarrowingExports => {
  const mixedHelpers = new Map<string, MixedResultReturnInfo>();
  const predicates = new Set<string>();
  const declarations = collectModuleDeclarations(ast, 'const-only', (decl) =>
    isFunctionLike(decl)
  );
  for (const [name, decl] of declarations) {
    if (moduleWritten.has(name)) {
      continue;
    }
    if (isResultPredicate(decl)) {
      predicates.add(name);
      continue;
    }
    const mixed = hasMixedReturn(decl);
    if (mixed) {
      mixedHelpers.set(name, mixed);
    }
  }
  return { mixedHelpers, predicates };
};

const registerNarrowingDeclaration = (
  decl: AstNode,
  hasMixedReturn: MixedResultReturnTypeChecker,
  isResultPredicate: ResultTypePredicateChecker,
  moduleWritten: ReadonlySet<string>,
  mixedHelpers: Map<string, MixedResultReturnInfo>,
  predicates: Set<string>
): void => {
  if (decl.type === 'FunctionDeclaration') {
    const name = identifierName(getNodeId(decl));
    if (!name || moduleWritten.has(name)) {
      return;
    }
    if (isResultPredicate(decl)) {
      predicates.add(name);
      return;
    }
    const mixed = hasMixedReturn(decl);
    if (mixed) {
      mixedHelpers.set(name, mixed);
    }
    return;
  }
  if (decl.type !== 'VariableDeclaration' || getNodeKind(decl) !== 'const') {
    return;
  }
  for (const declarator of getNodeDeclarations(decl)) {
    const name = identifierName(getNodeId(declarator));
    const init = getNodeInit(declarator);
    if (!(name && init && isFunctionLike(init)) || moduleWritten.has(name)) {
      continue;
    }
    if (isResultPredicate(init)) {
      predicates.add(name);
      continue;
    }
    const mixed = hasMixedReturn(init);
    if (mixed) {
      mixedHelpers.set(name, mixed);
    }
  }
};

const applyNarrowingExportSpecifiers = (
  specifiers: readonly AstNode[],
  sourceExports: ModuleNarrowingExports,
  mixedHelpers: Map<string, MixedResultReturnInfo>,
  predicates: Set<string>
): void => {
  for (const spec of specifiers) {
    const localName = identifierName(getNodeLocal(spec));
    const exportedName = identifierName(getNodeExported(spec)) ?? localName;
    if (!(localName && exportedName)) {
      continue;
    }
    if (sourceExports.predicates.has(localName)) {
      predicates.add(exportedName);
    }
    const mixed = sourceExports.mixedHelpers.get(localName);
    if (mixed) {
      mixedHelpers.set(exportedName, mixed);
    }
  }
};

const recordExplicitNarrowingExportNames = (
  statement: AstNode,
  explicitlyExported: Set<string>
): void => {
  const decl = getNodeDeclaration(statement);
  if (decl) {
    if (decl.type === 'VariableDeclaration') {
      for (const declarator of getNodeDeclarations(decl)) {
        const id = getNodeId(declarator);
        if (id) {
          for (const name of collectPatternBindingNames(id)) {
            explicitlyExported.add(name);
          }
        }
      }
      return;
    }
    const name = identifierName(getNodeId(decl));
    if (name) {
      explicitlyExported.add(name);
    }
    return;
  }
  for (const spec of getNodeSpecifiers(statement)) {
    if (getNodeExportKind(spec) === 'type') {
      continue;
    }
    const localName = identifierName(getNodeLocal(spec));
    const exportedName = identifierName(getNodeExported(spec)) ?? localName;
    if (exportedName) {
      explicitlyExported.add(exportedName);
    }
  }
};

const applyExportNamedNarrowingStatement = (
  statement: AstNode,
  targetPath: string,
  visited: ReadonlySet<string>,
  depth: number,
  locals: ModuleNarrowingExports,
  hasMixedReturn: MixedResultReturnTypeChecker,
  isResultPredicate: ResultTypePredicateChecker,
  moduleWritten: ReadonlySet<string>,
  mixedHelpers: Map<string, MixedResultReturnInfo>,
  predicates: Set<string>,
  resolveDownstream: (
    nextPath: string,
    nextVisited: ReadonlySet<string>,
    nextDepth: number
  ) => ModuleNarrowingExports
): void => {
  if (getNodeExportKind(statement) === 'type') {
    return;
  }
  const decl = getNodeDeclaration(statement);
  if (decl) {
    registerNarrowingDeclaration(
      decl,
      hasMixedReturn,
      isResultPredicate,
      moduleWritten,
      mixedHelpers,
      predicates
    );
    return;
  }
  const specifiers = getNodeSpecifiers(statement);
  const source = getNodeValue(getNodeSource(statement));
  if (typeof source !== 'string') {
    applyNarrowingExportSpecifiers(
      specifiers,
      locals,
      mixedHelpers,
      predicates
    );
    return;
  }
  if (depth >= MAX_IMPORT_HOP_DEPTH) {
    return;
  }
  const reTarget = resolveRelativeImportPath(source, targetPath);
  if (!reTarget || visited.has(reTarget)) {
    return;
  }
  const downstream = resolveDownstream(reTarget, visited, depth + 1);
  applyNarrowingExportSpecifiers(
    specifiers,
    downstream,
    mixedHelpers,
    predicates
  );
};

const applyExportAllNarrowingStatement = (
  statement: AstNode,
  targetPath: string,
  visited: ReadonlySet<string>,
  depth: number,
  mixedHelpers: Map<string, MixedResultReturnInfo>,
  predicates: Set<string>,
  resolveDownstream: (
    nextPath: string,
    nextVisited: ReadonlySet<string>,
    nextDepth: number
  ) => ModuleNarrowingExports
): void => {
  if (
    getNodeExportKind(statement) === 'type' ||
    getNodeExported(statement) ||
    depth >= MAX_IMPORT_HOP_DEPTH
  ) {
    return;
  }
  const source = getNodeValue(getNodeSource(statement));
  if (typeof source !== 'string') {
    return;
  }
  const reTarget = resolveRelativeImportPath(source, targetPath);
  if (!reTarget || visited.has(reTarget)) {
    return;
  }
  const downstream = resolveDownstream(reTarget, visited, depth + 1);
  for (const name of downstream.predicates) {
    predicates.add(name);
  }
  for (const [name, info] of downstream.mixedHelpers) {
    mixedHelpers.set(name, info);
  }
};

const collectTargetNarrowingExports = (
  targetPath: string,
  includeDefault: boolean,
  parentVisited: ReadonlySet<string> = new Set(),
  depth = 0
): ModuleNarrowingExports => {
  if (parentVisited.has(targetPath)) {
    return { mixedHelpers: new Map(), predicates: new Set() };
  }
  const cacheKey = `${includeDefault ? 'lenient' : 'strict'}:${targetPath}`;
  if (parentVisited.size === 0) {
    const cached = targetMixedExportCache.get(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const ast = loadParsedModuleAst(targetPath);
  if (!ast) {
    return { mixedHelpers: new Map(), predicates: new Set() };
  }

  const visited = new Set([...parentVisited, targetPath]);
  const typeInfo = collectResultTypeInfo(ast, targetPath, includeDefault);
  const hasMixedReturn = createMixedResultReturnTypeChecker(ast, typeInfo);
  const isResultPredicate = createResultTypePredicateChecker(ast, typeInfo);
  const moduleWritten = collectWrittenNames(ast);
  const locals = collectLocalMixedAndPredicateHelpers(
    ast,
    hasMixedReturn,
    isResultPredicate,
    moduleWritten
  );
  const namedMixedHelpers = new Map<string, MixedResultReturnInfo>();
  const namedPredicates = new Set<string>();
  const starMixedHelpers = new Map<string, MixedResultReturnInfo>();
  const starPredicates = new Set<string>();
  const explicitlyExported = new Set<string>();
  const resolveDownstream = (
    nextPath: string,
    nextVisited: ReadonlySet<string>,
    nextDepth: number
  ): ModuleNarrowingExports =>
    collectTargetNarrowingExports(
      nextPath,
      includeDefault,
      nextVisited,
      nextDepth
    );

  for (const statement of getNodeBodyStatements(ast)) {
    if (statement.type === 'ExportNamedDeclaration') {
      if (getNodeExportKind(statement) !== 'type') {
        recordExplicitNarrowingExportNames(statement, explicitlyExported);
      }
      applyExportNamedNarrowingStatement(
        statement,
        targetPath,
        visited,
        depth,
        locals,
        hasMixedReturn,
        isResultPredicate,
        moduleWritten,
        namedMixedHelpers,
        namedPredicates,
        resolveDownstream
      );
      continue;
    }
    if (statement.type === 'ExportAllDeclaration') {
      applyExportAllNarrowingStatement(
        statement,
        targetPath,
        visited,
        depth,
        starMixedHelpers,
        starPredicates,
        resolveDownstream
      );
    }
  }

  const mixedHelpers = new Map(namedMixedHelpers);
  const predicates = new Set(namedPredicates);
  for (const [name, info] of starMixedHelpers) {
    if (!explicitlyExported.has(name)) {
      mixedHelpers.set(name, info);
    }
  }
  for (const name of starPredicates) {
    if (!explicitlyExported.has(name)) {
      predicates.add(name);
    }
  }

  const result = { mixedHelpers, predicates };
  if (parentVisited.size === 0) {
    targetMixedExportCache.set(cacheKey, result);
  }
  return result;
};

export interface MixedResultNarrowingContext {
  /** Return exact `Identifier` nodes inside `owner` proven narrowed to a `Result`. */
  readonly collectNarrowedIdentifiers: (owner: AstNode) => ReadonlySet<AstNode>;
}

/**
 * Build a per-file flow-sensitive narrowing analyzer for mixed `Result | Raw`
 * unions and `v is Result<...>` predicates.
 */
export const createMixedResultNarrowingContext = (
  ast: AstNode,
  filePath: string,
  resultTypes: ResultTypeInfo,
  includeDefault = true
): MixedResultNarrowingContext => {
  const hasMixedReturn = createMixedResultReturnTypeChecker(ast, resultTypes);
  const isResultPredicate = createResultTypePredicateChecker(ast, resultTypes);
  const mixedAnnotations = collectMixedResultVariableAnnotations(
    ast,
    resultTypes
  );
  const moduleWritten = collectWrittenNames(ast);
  const localExports = collectLocalMixedAndPredicateHelpers(
    ast,
    hasMixedReturn,
    isResultPredicate,
    moduleWritten
  );
  const moduleMixedHelpers = new Map(localExports.mixedHelpers);
  const modulePredicates = new Set(localExports.predicates);
  const namespaceMixedHelpers = new Map<
    string,
    ReadonlyMap<string, MixedResultReturnInfo>
  >();
  const namespacePredicates = new Map<string, ReadonlySet<string>>();

  for (const statement of getNodeBodyStatements(ast)) {
    if (statement.type !== 'ImportDeclaration') {
      continue;
    }
    const source = getNodeValue(getNodeSource(statement));
    if (typeof source !== 'string') {
      continue;
    }
    const targetPath = resolveRelativeImportPath(source, filePath);
    if (!targetPath) {
      continue;
    }
    const exported = collectTargetNarrowingExports(targetPath, includeDefault);
    for (const spec of getNodeSpecifiers(statement)) {
      if (spec.type === 'ImportNamespaceSpecifier') {
        const ns = identifierName(getNodeLocal(spec));
        if (ns) {
          namespaceMixedHelpers.set(ns, exported.mixedHelpers);
          namespacePredicates.set(ns, exported.predicates);
        }
        continue;
      }
      if (spec.type !== 'ImportSpecifier') {
        continue;
      }
      const imported = identifierName(getNodeImported(spec));
      const local = identifierName(getNodeLocal(spec));
      if (!(imported && local)) {
        continue;
      }
      if (exported.predicates.has(imported)) {
        modulePredicates.add(local);
      }
      const mixed = exported.mixedHelpers.get(imported);
      if (mixed) {
        moduleMixedHelpers.set(local, mixed);
      }
    }
  }

  const enclosingBindingsByOwner = new Map<AstNode, ScopeFrame>();
  walkWithScopes(ast, (node, scopes) => {
    // `scopes[0]` is `node`'s own frame and `scopes[scopes.length - 1]` is module `Program`.
    if (!isFunctionLike(node) || scopes.length <= 2) {
      return;
    }
    const merged = new Set<string>();
    for (const frame of scopes.slice(1, -1)) {
      for (const name of frame) {
        merged.add(name);
      }
    }
    if (merged.size > 0) {
      enclosingBindingsByOwner.set(node, merged);
    }
  });

  const collectNarrowedIdentifiers = (owner: AstNode): ReadonlySet<AstNode> => {
    const narrowed = new Set<AstNode>();
    const body = getNodeBodyNode(owner);
    if (!body) {
      return narrowed;
    }

    const ownerFrame = collectScopeFrameBindings(owner);
    const enclosingFrame = enclosingBindingsByOwner.get(owner);
    const initialScopes: ScopeFrame[] = [];
    if (ownerFrame.size > 0) {
      initialScopes.push(ownerFrame);
    }
    if (enclosingFrame && enclosingFrame.size > 0) {
      initialScopes.push(enclosingFrame);
    }
    const bodyWrittenNames = collectWrittenNames(owner);
    const closureWrittenNames = collectClosureWrittenNames(owner);
    const constBindings = new Map<ScopeFrame, Set<string>>();
    const isCapturedMutableBinding = (
      scope: ScopeFrame,
      name: string
    ): boolean =>
      scope === enclosingFrame ||
      (closureWrittenNames.has(name) && !constBindings.get(scope)?.has(name));
    const scopedMixedHelpers = new Map<
      ScopeFrame,
      Map<string, MixedResultReturnInfo>
    >();
    const scopedPredicates = new Map<ScopeFrame, Set<string>>();
    const predicateLookup: PredicateLookup = {
      modulePredicates,
      namespacePredicates,
      scopedPredicates,
    };

    const lookupCalleeMixedInfo = (
      callee: AstNode,
      scopes: readonly ScopeFrame[]
    ): MixedResultReturnInfo | undefined => {
      const directName = identifierName(callee);
      if (directName) {
        const scope = findScope(directName, scopes);
        return scope
          ? scopedMixedHelpers.get(scope)?.get(directName)
          : moduleMixedHelpers.get(directName);
      }
      if (!isMemberAccessNonComputed(callee)) {
        return undefined;
      }
      const ns = identifierName(getNodeObject(callee));
      const prop = identifierName(getNodeProperty(callee));
      if (ns && prop && !scopes.some((frame) => frame.has(ns))) {
        return namespaceMixedHelpers.get(ns)?.get(prop);
      }
      return undefined;
    };

    const readTrackedMixedIdentifier = (
      node: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[]
    ): ReadonlySet<NonResultBranchKind> | null => {
      const name = getNodeName(node);
      const scope = name ? findScope(name, scopes) : undefined;
      if (!(name && scope) || isCapturedMutableBinding(scope, name)) {
        return null;
      }
      return state.get(scope)?.get(name) ?? null;
    };

    const markConstBinding = (
      scope: ScopeFrame | undefined,
      name: string | null,
      isConst: boolean
    ): void => {
      if (!(isConst && name && scope)) {
        return;
      }
      const names = constBindings.get(scope) ?? new Set<string>();
      names.add(name);
      constBindings.set(scope, names);
    };

    const resolveMixedExpression = (
      rawExpr: AstNode | undefined,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      inheritedAwait = false
    ): ReadonlySet<NonResultBranchKind> | null => {
      let current = rawExpr;
      let awaited = inheritedAwait;
      while (
        current?.type === 'AwaitExpression' ||
        current?.type === 'ParenthesizedExpression'
      ) {
        awaited ||= current.type === 'AwaitExpression';
        current =
          current.type === 'AwaitExpression'
            ? getNodeArgument(current)
            : getNodeExpression(current);
      }
      if (!current) {
        return null;
      }
      if (current.type === 'Identifier') {
        return readTrackedMixedIdentifier(current, state, scopes);
      }
      if (current.type !== 'CallExpression') {
        return null;
      }
      const callee = unwrapParens(getNodeCallee(current));
      const info = callee ? lookupCalleeMixedInfo(callee, scopes) : undefined;
      if (!info || (info.async && !awaited)) {
        return null;
      }
      return info.nonResultKinds;
    };

    const invalidateNames = (
      state: MixedVarState,
      names: ReadonlySet<string>,
      scopes: readonly ScopeFrame[]
    ): void => {
      for (const name of names) {
        const scope = findScope(name, scopes);
        if (scope) {
          clearMixedVar(state, scope, name);
        }
      }
    };

    const computeLogicalRightState = (
      op: string | undefined,
      state: MixedVarState,
      effects: BranchEffects,
      scopes: readonly ScopeFrame[]
    ): MixedVarState => {
      if (op === '&&') {
        return applyNarrowingEffect(state, effects.truthy, scopes);
      }
      if (op === '||') {
        return applyNarrowingEffect(state, effects.falsy, scopes);
      }
      return state;
    };

    const registerScopedHelperOrPredicate = (
      scope: ScopeFrame,
      name: string,
      fnNode: AstNode
    ): void => {
      if (isResultPredicate(fnNode)) {
        const preds = scopedPredicates.get(scope) ?? new Set<string>();
        preds.add(name);
        scopedPredicates.set(scope, preds);
        return;
      }
      const mixed = hasMixedReturn(fnNode);
      if (mixed) {
        const helpers = scopedMixedHelpers.get(scope) ?? new Map();
        helpers.set(name, mixed);
        scopedMixedHelpers.set(scope, helpers);
      }
    };

    const walkObjectExpr = (
      node: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      recurse: (
        child: AstNode | undefined,
        childState: MixedVarState,
        childScopes: readonly ScopeFrame[]
      ) => void
    ): void => {
      for (const prop of getNodeProperties(node)) {
        if (prop.type === 'SpreadElement') {
          recurse(getNodeArgument(prop), state, scopes);
          continue;
        }
        if (getNodeComputed(prop)) {
          recurse(getNodeKey(prop), state, scopes);
        }
        recurse(getNodeValueNode(prop), state, scopes);
      }
    };

    const walkCompositeExpr = (
      node: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      recurse: (
        child: AstNode | undefined,
        childState: MixedVarState,
        childScopes: readonly ScopeFrame[]
      ) => void
    ): void => {
      if (node.type === 'CallExpression' || node.type === 'NewExpression') {
        recurse(getNodeCallee(node), state, scopes);
        for (const arg of getNodeArguments(node)) {
          recurse(arg, state, scopes);
        }
        return;
      }
      if (node.type === 'MemberExpression') {
        recurse(getNodeObject(node), state, scopes);
        if (getNodeComputed(node)) {
          recurse(getNodeProperty(node), state, scopes);
        }
        return;
      }
      if (node.type === 'BinaryExpression') {
        recurse(getNodeLeft(node), state, scopes);
        recurse(getNodeRight(node), state, scopes);
        return;
      }
      if (node.type === 'ArrayExpression') {
        for (const element of getNodeElements(node)) {
          if (element) {
            recurse(element, state, scopes);
          }
        }
        return;
      }
      if (node.type === 'ObjectExpression') {
        walkObjectExpr(node, state, scopes, recurse);
        return;
      }
      if (node.type === 'TaggedTemplateExpression') {
        const tag = isAstNode(node['tag']) ? node['tag'] : undefined;
        const quasi = isAstNode(node['quasi']) ? node['quasi'] : undefined;
        recurse(tag, state, scopes);
        recurse(quasi, state, scopes);
        return;
      }
      if (
        (node.type === 'TemplateLiteral' ||
          node.type === 'SequenceExpression') &&
        Array.isArray(node['expressions'])
      ) {
        for (const expr of node['expressions']) {
          if (isAstNode(expr)) {
            recurse(expr, state, scopes);
          }
        }
        return;
      }
      invalidateNames(state, collectWrittenNames(node), scopes);
    };

    const SINGLE_ARG_EXPR_TYPES = new Set([
      'AwaitExpression',
      'SpreadElement',
      'UnaryExpression',
      'YieldExpression',
    ]);
    const WRAPPER_EXPR_TYPES = new Set([
      'ParenthesizedExpression',
      'TSAsExpression',
      'TSNonNullExpression',
      'TSSatisfiesExpression',
      'TSTypeAssertion',
    ]);
    const LOGICAL_ASSIGN_OPS = new Set(['&&=', '??=', '||=']);

    const walkAssignmentExpr = (
      node: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      recurse: (
        child: AstNode | undefined,
        childState: MixedVarState,
        childScopes: readonly ScopeFrame[]
      ) => void
    ): void => {
      const right = getNodeRight(node);
      const operator = getNodeOperator(node);
      if (operator && LOGICAL_ASSIGN_OPS.has(operator)) {
        // Short-circuiting assignment RHS may not run; never promote narrowing into outer state.
        recurse(right, cloneMixedVarState(state), scopes);
        invalidateNames(state, collectWrittenNames(right), scopes);
      } else {
        recurse(right, state, scopes);
      }
      const left = unwrapParens(getNodeLeft(node));
      if (!left) {
        return;
      }
      const directName = identifierName(left);
      if (directName) {
        const scope = findScope(directName, scopes);
        if (!scope) {
          return;
        }
        scopedPredicates.get(scope)?.delete(directName);
        scopedMixedHelpers.get(scope)?.delete(directName);
        const mixed =
          operator === '='
            ? resolveMixedExpression(right, state, scopes)
            : null;
        if (mixed) {
          setMixedVar(state, scope, directName, mixed);
        } else {
          clearMixedVar(state, scope, directName);
        }
        return;
      }
      if (left.type === 'MemberExpression') {
        recurse(left, state, scopes);
      }
      invalidateNames(state, collectPatternBindingNames(left), scopes);
      invalidateNames(state, collectWrittenNames(left), scopes);
    };

    const walkExpr = (
      node: AstNode | undefined,
      state: MixedVarState,
      scopes: readonly ScopeFrame[]
    ): void => {
      if (!node || isFunctionLike(node)) {
        return;
      }
      if (node.type === 'Identifier') {
        const name = getNodeName(node);
        const scope = name ? findScope(name, scopes) : undefined;
        const remaining =
          name && scope && !isCapturedMutableBinding(scope, name)
            ? state.get(scope)?.get(name)
            : undefined;
        if (remaining && remaining.size === 0) {
          narrowed.add(node);
        }
        return;
      }
      if (node.type === 'ConditionalExpression') {
        const test = getNodeTest(node);
        walkExpr(test, state, scopes);
        const testWritten = collectWrittenNames(test);
        invalidateNames(state, testWritten, scopes);
        const effects = dropBranchEffectNames(
          extractNarrowingFromTest(test, scopes, predicateLookup),
          testWritten
        );
        const consequent = getNodeConsequent(node);
        const alternate = getNodeAlternate(node);
        walkExpr(
          consequent,
          applyNarrowingEffect(state, effects.truthy, scopes),
          scopes
        );
        walkExpr(
          alternate,
          applyNarrowingEffect(state, effects.falsy, scopes),
          scopes
        );
        invalidateNames(state, collectWrittenNames(consequent), scopes);
        invalidateNames(state, collectWrittenNames(alternate), scopes);
        return;
      }
      if (node.type === 'LogicalExpression') {
        const left = getNodeLeft(node);
        const right = getNodeRight(node);
        walkExpr(left, state, scopes);
        const leftWritten = collectWrittenNames(left);
        invalidateNames(state, leftWritten, scopes);
        const effects = dropBranchEffectNames(
          extractNarrowingFromTest(left, scopes, predicateLookup),
          leftWritten
        );
        const rightState = computeLogicalRightState(
          getNodeOperator(node),
          state,
          effects,
          scopes
        );
        walkExpr(right, rightState, scopes);
        invalidateNames(state, collectWrittenNames(right), scopes);
        return;
      }
      if (node.type === 'ChainExpression') {
        walkExpr(getNodeExpression(node), cloneMixedVarState(state), scopes);
        invalidateNames(state, collectWrittenNames(node), scopes);
        return;
      }
      if (node.type === 'AssignmentExpression') {
        walkAssignmentExpr(node, state, scopes, walkExpr);
        return;
      }
      if (node.type === 'UpdateExpression') {
        const arg = unwrapParens(getNodeArgument(node));
        walkExpr(arg, state, scopes);
        const name = identifierName(arg);
        if (name) {
          invalidateNames(state, new Set([name]), scopes);
        }
        return;
      }
      if (SINGLE_ARG_EXPR_TYPES.has(node.type)) {
        walkExpr(getNodeArgument(node), state, scopes);
        return;
      }
      if (WRAPPER_EXPR_TYPES.has(node.type)) {
        walkExpr(getNodeExpression(node), state, scopes);
        return;
      }
      walkCompositeExpr(node, state, scopes, walkExpr);
    };

    const walkVariableDeclarationStmt = (
      stmt: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[]
    ): MixedVarState => {
      const kind = getNodeKind(stmt);
      const isVar = kind === 'var';
      const isConst = kind === 'const';
      for (const declarator of getNodeDeclarations(stmt)) {
        const id = getNodeId(declarator);
        const init = getNodeInit(declarator);
        const name = identifierName(id);
        const scope = name ? findScope(name, scopes) : undefined;
        markConstBinding(scope, name, isConst);
        if (name && scope && init && isFunctionLike(init)) {
          clearMixedVar(state, scope, name);
          if (isConst) {
            registerScopedHelperOrPredicate(scope, name, init);
          }
          continue;
        }
        walkExpr(init, state, scopes);
        if (id) {
          invalidateNames(state, collectWrittenNames(id), scopes);
        }
        if (name && id && scope) {
          const annotated = mixedAnnotations.get(id);
          const inferred =
            annotated ?? resolveMixedExpression(init, state, scopes);
          if (inferred) {
            setMixedVar(state, scope, name, inferred);
          } else {
            clearMixedVar(state, scope, name);
          }
        } else if (id && isVar && init) {
          invalidateNames(state, collectPatternBindingNames(id), scopes);
        }
      }
      return state;
    };

    const walkIfStmt = (
      stmt: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      recurseStmt: (
        child: AstNode | undefined,
        childState: MixedVarState,
        childScopes: readonly ScopeFrame[]
      ) => MixedVarState
    ): MixedVarState => {
      const test = getNodeTest(stmt);
      walkExpr(test, state, scopes);
      const testWritten = collectWrittenNames(test);
      invalidateNames(state, testWritten, scopes);
      const effects = dropBranchEffectNames(
        extractNarrowingFromTest(test, scopes, predicateLookup),
        testWritten
      );
      const consequent = getNodeConsequent(stmt);
      const alternate = getNodeAlternate(stmt);
      recurseStmt(
        consequent,
        applyNarrowingEffect(state, effects.truthy, scopes),
        scopes
      );
      if (alternate) {
        recurseStmt(
          alternate,
          applyNarrowingEffect(state, effects.falsy, scopes),
          scopes
        );
      }
      const consequentExits = statementAlwaysExits(consequent);
      const alternateExits = statementAlwaysExits(alternate);
      if (consequentExits && !alternateExits) {
        const next = applyNarrowingEffect(state, effects.falsy, scopes);
        if (alternate) {
          invalidateNames(next, collectWrittenNames(alternate), scopes);
        }
        return next;
      }
      if (alternate && alternateExits && !consequentExits) {
        const next = applyNarrowingEffect(state, effects.truthy, scopes);
        invalidateNames(next, collectWrittenNames(consequent), scopes);
        return next;
      }
      const next = cloneMixedVarState(state);
      if (!consequentExits) {
        invalidateNames(next, collectWrittenNames(consequent), scopes);
      }
      if (alternate && !alternateExits) {
        invalidateNames(next, collectWrittenNames(alternate), scopes);
      }
      return next;
    };

    const walkTryStmt = (
      stmt: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      recurseStmt: (
        child: AstNode | undefined,
        childState: MixedVarState,
        childScopes: readonly ScopeFrame[]
      ) => MixedVarState
    ): MixedVarState => {
      const tryBlock = isAstNode(stmt['block']) ? stmt['block'] : undefined;
      const handler = isAstNode(stmt['handler']) ? stmt['handler'] : undefined;
      const finalizer = isAstNode(stmt['finalizer'])
        ? stmt['finalizer']
        : undefined;
      const tryState = recurseStmt(tryBlock, cloneMixedVarState(state), scopes);
      const tryWritten = collectWrittenNames(tryBlock);
      const handlerWritten = collectWrittenNames(handler);
      if (handler) {
        const catchFrame = collectScopeFrameBindings(handler);
        const catchScopes =
          catchFrame.size > 0 ? [catchFrame, ...scopes] : scopes;
        const catchState = cloneMixedVarState(state);
        invalidateNames(catchState, tryWritten, scopes);
        invalidateNames(
          catchState,
          collectWrittenNames(getNodeParam(handler)),
          catchScopes
        );
        recurseStmt(getNodeBodyNode(handler), catchState, catchScopes);
      }
      if (finalizer) {
        // `finally` can run even if `try` threw before any narrowing guard.
        const finallyState = cloneMixedVarState(state);
        invalidateNames(finallyState, tryWritten, scopes);
        invalidateNames(finallyState, handlerWritten, scopes);
        recurseStmt(finalizer, finallyState, scopes);
      }
      const handlerBody = handler ? getNodeBodyNode(handler) : undefined;
      const handlerAlwaysExits = !handler || statementAlwaysExits(handlerBody);
      const hasBreakEscape =
        (tryBlock !== undefined && containsBreakStatement(tryBlock)) ||
        (finalizer !== undefined && containsBreakStatement(finalizer));
      const canInheritTryState = handlerAlwaysExits && !hasBreakEscape;
      const after = canInheritTryState
        ? cloneMixedVarState(tryState)
        : cloneMixedVarState(state);
      if (!canInheritTryState) {
        invalidateNames(after, tryWritten, scopes);
        invalidateNames(after, handlerWritten, scopes);
      }
      if (finalizer) {
        invalidateNames(after, collectWrittenNames(finalizer), scopes);
      }
      return after;
    };

    const walkSwitchStmt = (
      stmt: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      recurseStmt: (
        child: AstNode | undefined,
        childState: MixedVarState,
        childScopes: readonly ScopeFrame[]
      ) => MixedVarState
    ): MixedVarState => {
      const discriminant = getNodeDiscriminant(stmt);
      walkExpr(discriminant, state, scopes);
      invalidateNames(state, collectWrittenNames(discriminant), scopes);
      const switchFrame = collectLexicalScopeFrame(stmt);
      const switchScopes =
        switchFrame.size > 0 ? [switchFrame, ...scopes] : scopes;
      const fallthroughWrites = new Set<string>();
      for (const switchCase of getNodeCases(stmt)) {
        const caseTest = getNodeTest(switchCase);
        walkExpr(caseTest, state, switchScopes);
        invalidateNames(state, collectWrittenNames(caseTest), switchScopes);
        let caseState = cloneMixedVarState(state);
        invalidateNames(caseState, fallthroughWrites, switchScopes);
        const consequents = getSwitchCaseConsequents(switchCase);
        for (const consequent of consequents) {
          caseState = recurseStmt(consequent, caseState, switchScopes);
        }
        const caseTerminates = consequents.some(
          (child) =>
            child.type === 'BreakStatement' || statementAlwaysExits(child)
        );
        if (caseTerminates) {
          fallthroughWrites.clear();
        } else {
          for (const written of collectWrittenNames(switchCase)) {
            fallthroughWrites.add(written);
          }
        }
      }
      const after = cloneMixedVarState(state);
      invalidateNames(after, collectWrittenNames(stmt), scopes);
      return after;
    };

    const walkLoopStmt = (
      stmt: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      recurseStmt: (
        child: AstNode | undefined,
        childState: MixedVarState,
        childScopes: readonly ScopeFrame[]
      ) => MixedVarState
    ): MixedVarState => {
      const loopFrame = collectLexicalScopeFrame(stmt);
      const loopScopes = loopFrame.size > 0 ? [loopFrame, ...scopes] : scopes;
      const loopState = cloneMixedVarState(state);
      invalidateNames(loopState, collectWrittenNames(stmt), loopScopes);
      const init = getNodeInit(stmt);
      if (init?.type === 'VariableDeclaration') {
        recurseStmt(init, loopState, loopScopes);
      } else if (init) {
        walkExpr(init, loopState, loopScopes);
      }
      const loopTest = getNodeTest(stmt);
      const loopUpdate = isAstNode(stmt['update']) ? stmt['update'] : undefined;
      const loopBody = getNodeBodyNode(stmt);
      // Re-invalidate anything written by subsequent iterations after `init`.
      invalidateNames(loopState, collectWrittenNames(loopTest), loopScopes);
      invalidateNames(loopState, collectWrittenNames(loopUpdate), loopScopes);
      invalidateNames(loopState, collectWrittenNames(loopBody), loopScopes);
      walkExpr(loopTest, cloneMixedVarState(loopState), loopScopes);
      recurseStmt(loopBody, cloneMixedVarState(loopState), loopScopes);
      walkExpr(loopUpdate, cloneMixedVarState(loopState), loopScopes);
      const after = cloneMixedVarState(state);
      invalidateNames(after, collectWrittenNames(stmt), scopes);
      return after;
    };

    const LOOP_STMT_TYPES = new Set([
      'DoWhileStatement',
      'ForInStatement',
      'ForOfStatement',
      'ForStatement',
      'WhileStatement',
    ]);

    const walkLabeledStmt = (
      stmt: AstNode,
      state: MixedVarState,
      scopes: readonly ScopeFrame[],
      recurseStmt: (
        child: AstNode | undefined,
        childState: MixedVarState,
        childScopes: readonly ScopeFrame[]
      ) => MixedVarState
    ): MixedVarState => {
      const labeledBody = getNodeBodyNode(stmt);
      const bodyState = recurseStmt(
        labeledBody,
        cloneMixedVarState(state),
        scopes
      );
      if (!labeledBody || containsBreakStatement(labeledBody)) {
        const after = cloneMixedVarState(state);
        invalidateNames(after, collectWrittenNames(labeledBody), scopes);
        return after;
      }
      return bodyState;
    };

    const registerHoistedFunctionDecl = (
      decl: AstNode,
      scopes: readonly ScopeFrame[]
    ): void => {
      const name = identifierName(getNodeId(decl));
      const scope = name ? findScope(name, scopes) : undefined;
      if (name && scope && !bodyWrittenNames.has(name)) {
        registerScopedHelperOrPredicate(scope, name, decl);
      }
    };

    const seedHoistedFunctions = (
      statements: readonly AstNode[],
      scopes: readonly ScopeFrame[]
    ): void => {
      for (const child of statements) {
        if (child.type === 'FunctionDeclaration') {
          registerHoistedFunctionDecl(child, scopes);
        }
      }
    };

    const walkStmt = (
      stmt: AstNode | undefined,
      state: MixedVarState,
      scopes: readonly ScopeFrame[]
    ): MixedVarState => {
      if (!stmt) {
        return state;
      }
      if (stmt.type === 'BlockStatement' || stmt.type === 'FunctionBody') {
        const blockFrame = collectLexicalScopeFrame(stmt);
        const nextScopes =
          blockFrame.size > 0 ? [blockFrame, ...scopes] : scopes;
        const statements = getNodeBodyStatements(stmt);
        seedHoistedFunctions(statements, nextScopes);
        let current = state;
        for (const child of statements) {
          current = walkStmt(child, current, nextScopes);
        }
        return current;
      }
      if (stmt.type === 'VariableDeclaration') {
        return walkVariableDeclarationStmt(stmt, state, scopes);
      }
      if (stmt.type === 'FunctionDeclaration') {
        registerHoistedFunctionDecl(stmt, scopes);
        return state;
      }
      if (stmt.type === 'ExpressionStatement') {
        walkExpr(getNodeExpression(stmt), state, scopes);
        return state;
      }
      if (stmt.type === 'ReturnStatement' || stmt.type === 'ThrowStatement') {
        walkExpr(getNodeArgument(stmt), state, scopes);
        return state;
      }
      if (stmt.type === 'IfStatement') {
        return walkIfStmt(stmt, state, scopes, walkStmt);
      }
      if (stmt.type === 'TryStatement') {
        return walkTryStmt(stmt, state, scopes, walkStmt);
      }
      if (stmt.type === 'SwitchStatement') {
        return walkSwitchStmt(stmt, state, scopes, walkStmt);
      }
      if (LOOP_STMT_TYPES.has(stmt.type)) {
        return walkLoopStmt(stmt, state, scopes, walkStmt);
      }
      if (stmt.type === 'LabeledStatement') {
        return walkLabeledStmt(stmt, state, scopes, walkStmt);
      }
      const param = getNodeParam(stmt);
      if (param) {
        walkExpr(param, state, scopes);
      }
      invalidateNames(state, collectWrittenNames(stmt), scopes);
      return state;
    };

    if (body.type === 'BlockStatement' || body.type === 'FunctionBody') {
      walkStmt(body, new Map(), initialScopes);
    } else {
      walkExpr(body, new Map(), initialScopes);
    }
    return narrowed;
  };

  return { collectNarrowedIdentifiers };
};
