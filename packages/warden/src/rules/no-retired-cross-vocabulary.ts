/**
 * Flags retired `cross` composition vocabulary after the beta.19 compose cutover.
 *
 * Exact authored terms are classified by where they sit in the syntax tree. A
 * trail config key, a `ctx.cross()` call on a Trails context, or a `crossInput`
 * declared in the file carries a safe `term-rewrite` edit. The ordinary word `crosses` outside a trail
 * config is left alone, and strings are never read for exact terms. Larger
 * identifiers and type prefixes remain review-required because the rule cannot
 * prove the intended symbol boundary.
 */
import { resolve, sep } from 'node:path';

import {
  collectPatternBindingNames,
  extractStringOrTemplateLiteral,
  getImportSourceValue,
  findImplementationBodies,
  getNodeCallee,
  getNodeId,
  getNodeInit,
  getNodeKey,
  getNodeObject,
  getNodeParams,
  getNodeProperties,
  getNodeProperty,
  getNodeTypeAnnotation,
  getNodeValueNode,
  identifierName,
  isFunctionLike,
  isImportDeclaration,
  isMemberAccessNonComputed,
  parseWithDiagnostics,
  propertyKeyName,
  walk,
  walkWithParents,
  walkWithScopes,
} from '@ontrails/source';
import type {
  AstNode,
  AstParentContext,
  SourceComment,
} from '@ontrails/source';

import {
  findModuleConst,
  refersToModuleBinding,
  unwrapTypeOnly,
} from './source/declared-lists.js';
import {
  collectRenameConstraints,
  isMemberKey,
  isMemberReference,
  renameReviewReason,
} from './source/rename-constraints.js';
import { requireGovernedVocabularyTransition } from './retired-vocabulary.js';
import type { WardenDiagnostic, WardenFix, WardenRule } from './types.js';

const RULE_NAME = 'no-retired-cross-vocabulary';

const CROSS_COMPOSE_TRANSITION =
  requireGovernedVocabularyTransition('cross-compose');

if (CROSS_COMPOSE_TRANSITION.target.kind !== 'single') {
  throw new Error('cross-compose transition must have a single target.');
}

const COMPOSE_TARGET = CROSS_COMPOSE_TRANSITION.target.to;

const SAFE_REWRITES = Object.entries(
  CROSS_COMPOSE_TRANSITION.safeRewriteForms
).map(([from, to]) => ({ from, to }));

const REVIEW_TERMS = CROSS_COMPOSE_TRANSITION.reviewForms;

const IDENTIFIER_CHAR = /[$0-9A-Z_a-z]/u;

const ALLOWED_PATH_SUFFIXES: readonly string[] = [
  '/docs/migration/cross-to-compose.md',
  '/docs/releases/beta15-to-beta19.md',
  '/docs/adr/0049-composition-is-compose-not-cross.md',
  '/packages/warden/src/rules/no-retired-cross-vocabulary.ts',
  '/packages/warden/src/rules/metadata.ts',
  '/packages/warden/src/rules/retired-vocabulary.ts',
  '/packages/warden/src/trails/governed-symbol-residue.trail.ts',
  '/packages/warden/src/trails/no-retired-cross-vocabulary.trail.ts',
];

interface SafeRewriteMatch {
  readonly from: string;
  readonly index: number;
  readonly to: string;
}

interface ReviewMatch {
  readonly index: number;
  readonly term: string;
}

const normalizePath = (filePath: string): string =>
  resolve(filePath).split(sep).join('/');

const isAllowedFile = (filePath: string): boolean => {
  const normalized = normalizePath(filePath);
  return ALLOWED_PATH_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
};

const isIdentifierChar = (value: string): boolean =>
  value !== '' && IDENTIFIER_CHAR.test(value);

const isReviewPrefix = (
  sourceCode: string,
  index: number,
  term: string
): boolean => !(term === 'cross' && sourceCode.startsWith('crosses', index));

const isStandaloneSpan = (
  sourceCode: string,
  start: number,
  end: number
): boolean => {
  const before = start === 0 ? '' : (sourceCode[start - 1] ?? '');
  const after = sourceCode[end] ?? '';
  return !(isIdentifierChar(before) || isIdentifierChar(after));
};

/** Find exact retired terms by spelling alone, wherever they appear. */
const findExactTerms = (sourceCode: string): readonly SafeRewriteMatch[] => {
  const matches: SafeRewriteMatch[] = [];
  for (const rewrite of SAFE_REWRITES) {
    let fromIndex = 0;
    while (fromIndex < sourceCode.length) {
      const index = sourceCode.indexOf(rewrite.from, fromIndex);
      if (index === -1) {
        break;
      }
      const end = index + rewrite.from.length;
      if (isStandaloneSpan(sourceCode, index, end)) {
        matches.push({ ...rewrite, index });
      }
      fromIndex = end;
    }
  }
  return matches.toSorted((a, b) => a.index - b.index);
};

/** Map each imported name to whether it comes from a Trails package. */
const collectImports = (ast: AstNode): ReadonlyMap<string, boolean> => {
  const imports = new Map<string, boolean>();
  walk(ast, (node) => {
    if (!isImportDeclaration(node)) {
      return;
    }
    const source = getImportSourceValue(node);
    const isTrails =
      typeof source === 'string' && source.startsWith('@ontrails/');
    for (const specifier of node.specifiers ?? []) {
      const name = identifierName(specifier['local'] as AstNode | undefined);
      if (name !== null) {
        imports.set(name, isTrails);
      }
    }
  });
  return imports;
};

/** Local names of `trail` imports, such as `defineTrail` in an aliased import. */
const collectTrailAliases = (ast: AstNode): ReadonlySet<string> => {
  const aliases = new Set<string>();
  walk(ast, (node) => {
    if (!isImportDeclaration(node)) {
      return;
    }
    const source = getImportSourceValue(node);
    if (!(typeof source === 'string' && source.startsWith('@ontrails/'))) {
      return;
    }
    for (const specifier of node.specifiers ?? []) {
      const imported = specifier['imported'] as AstNode | undefined;
      const local = identifierName(specifier['local'] as AstNode | undefined);
      if (identifierName(imported) === 'trail' && local !== null) {
        aliases.add(local);
      }
    }
  });
  return aliases;
};

/** The leftmost name of a `trail`, aliased `trail`, or `core.trail` callee. */
const trailCalleeRoot = (
  node: AstNode,
  aliases: ReadonlySet<string>
): string | null => {
  const callee = node.type === 'CallExpression' ? getNodeCallee(node) : null;
  if (!callee) {
    return null;
  }
  if (isMemberAccessNonComputed(callee)) {
    return identifierName(getNodeProperty(callee)) === 'trail'
      ? identifierName(getNodeObject(callee))
      : null;
  }
  const name = identifierName(callee);
  return name !== null && (name === 'trail' || aliases.has(name)) ? name : null;
};

/**
 * How sure the rule is that an object is a trail config. Only a literal passed
 * straight to a Trails `trail()` call is `certain`: a wrapped or named config
 * can be typed or read elsewhere under the retired key.
 */
type ConfigCertainty = 'certain' | 'likely';

interface ConfigObject {
  readonly certainty: ConfigCertainty;
  readonly node: AstNode;
}

const readConfigObject = (
  value: AstNode | undefined,
  ast: AstNode
): ConfigObject | null => {
  if (value?.type === 'ObjectExpression') {
    return { certainty: 'certain', node: value };
  }
  const target = unwrapTypeOnly(value);
  const name = identifierName(target);
  const resolved =
    target && name !== null && refersToModuleBinding(target, ast)
      ? unwrapTypeOnly(findModuleConst(name, ast))
      : target;
  return resolved?.type === 'ObjectExpression'
    ? { certainty: 'likely', node: resolved }
    : null;
};

const versionEntryObjects = (
  config: AstNode,
  ast: AstNode
): readonly ConfigObject[] => {
  const versions = getNodeProperties(config)?.find(
    (property) => propertyKeyName(property) === 'versions'
  );
  const entries = readConfigObject(
    versions ? getNodeValueNode(versions) : undefined,
    ast
  );
  return (entries ? (getNodeProperties(entries.node) ?? []) : []).flatMap(
    (property) => {
      const entry = readConfigObject(getNodeValueNode(property), ast);
      return entry && entries
        ? [
            entries.certainty === 'certain'
              ? entry
              : { certainty: entries.certainty, node: entry.node },
          ]
        : [];
    }
  );
};

/** The expressions a spread can take its value from, one per branch. */
const spreadBranches = (value: AstNode | undefined): readonly AstNode[] => {
  const branches: AstNode[] = [];
  const pending = [value];
  while (pending.length > 0) {
    const current = unwrapTypeOnly(pending.pop());
    if (current?.type === 'ConditionalExpression') {
      pending.push(
        current['consequent'] as AstNode | undefined,
        current['alternate'] as AstNode | undefined
      );
    } else if (current?.type === 'LogicalExpression') {
      pending.push(
        current['left'] as AstNode | undefined,
        current['right'] as AstNode | undefined
      );
    } else if (current) {
      branches.push(current);
    }
  }
  return branches;
};

/**
 * Collect the object literals in this file that a config spreads, directly, by
 * name, or behind a condition. A spread object can be used elsewhere too, so
 * its keys are never `certain`. An imported name is not looked up here.
 */
const spreadConfigObjects = (
  config: AstNode,
  ast: AstNode,
  imports: ReadonlyMap<string, boolean>
): readonly AstNode[] => {
  const found = new Set<AstNode>();
  const pending = [config];
  const addObject = (value: AstNode): void => {
    if (value.type === 'ObjectExpression' && !found.has(value)) {
      found.add(value);
      pending.push(value);
    }
  };
  while (pending.length > 0) {
    const current = pending.pop();
    const names = new Set<string>();
    for (const property of (current && getNodeProperties(current)) ?? []) {
      const branches =
        property.type === 'SpreadElement'
          ? spreadBranches(property['argument'] as AstNode | undefined)
          : [];
      for (const branch of branches) {
        addObject(branch);
        const name = identifierName(branch);
        if (name !== null && !imports.has(name)) {
          names.add(name);
        }
      }
    }
    if (names.size === 0) {
      continue;
    }
    walk(ast, (node) => {
      const name =
        node.type === 'VariableDeclarator'
          ? identifierName(getNodeId(node))
          : null;
      if (name !== null && names.has(name)) {
        for (const branch of spreadBranches(getNodeInit(node))) {
          addObject(branch);
        }
      }
    });
  }
  return [...found];
};

/** Collect trail config objects, their version entries, and spread objects. */
const collectTrailConfigs = (
  ast: AstNode
): ReadonlyMap<AstNode, ConfigCertainty> => {
  const imports = collectImports(ast);
  const aliases = collectTrailAliases(ast);
  const configs = new Map<AstNode, ConfigCertainty>();
  const addConfig = (
    { certainty, node }: ConfigObject,
    isTrailsCall: boolean
  ): void => {
    configs.set(
      node,
      isTrailsCall && configs.get(node) !== 'likely' ? certainty : 'likely'
    );
    for (const spread of spreadConfigObjects(node, ast, imports)) {
      configs.set(spread, 'likely');
    }
  };

  walkWithScopes(ast, (node, scopes) => {
    const root = trailCalleeRoot(node, aliases);
    if (root === null) {
      return;
    }
    const isDeclaredHere = scopes.some((scope) => scope.has(root));
    const isTrailsCall = !isDeclaredHere && imports.get(root) !== false;
    const args = (node['arguments'] as readonly AstNode[] | undefined) ?? [];
    for (const argument of args) {
      const config = readConfigObject(argument, ast);
      if (config) {
        addConfig(config, isTrailsCall);
        for (const entry of versionEntryObjects(config.node, ast)) {
          addConfig(entry, isTrailsCall && config.certainty === 'certain');
        }
      }
    }
  });
  return configs;
};

const isShorthandProperty = (node: AstNode): boolean =>
  node.type === 'Property' && node['shorthand'] === true;

type ExactVerdict = 'review' | 'safe' | 'unrelated';

/** Classify a retired key authored directly in a trail config object. */
const classifyConfigKey = (
  property: AstNode,
  config: AstNode,
  to: string
): ExactVerdict => {
  const key = getNodeKey(property);
  const hasSuccessor = getNodeProperties(config)?.some(
    (sibling) => propertyKeyName(sibling) === to
  );
  return key?.type !== 'Identifier' ||
    isShorthandProperty(property) ||
    hasSuccessor
    ? 'review'
    : 'safe';
};

interface ExactVerdictEntry {
  readonly start: number;
  readonly verdict: ExactVerdict;
}

const configKeyVerdict = (
  node: AstNode,
  parent: AstNode | null,
  configs: ReadonlyMap<AstNode, ConfigCertainty>,
  isKeyRead: boolean
): ExactVerdictEntry | null => {
  const certainty = parent === null ? undefined : configs.get(parent);
  if (
    node.type !== 'Property' ||
    parent === null ||
    certainty === undefined ||
    node['computed'] === true
  ) {
    return null;
  }
  const name = propertyKeyName(node);
  const to = SAFE_REWRITES.find((rewrite) => rewrite.from === name)?.to;
  const key = getNodeKey(node);
  if (to === undefined || !key) {
    return null;
  }
  return {
    // A quoted key starts at its quote; the term starts one later.
    start: key.type === 'Identifier' ? key.start : key.start + 1,
    verdict:
      certainty === 'certain' && !isKeyRead
        ? classifyConfigKey(node, parent, to)
        : 'review',
  };
};

/**
 * Whether the file could read a `crosses` member: `play.crosses`, a
 * destructured key, or the exact string `crosses` in any quotes, which can be a
 * computed key such as `play['crosses']`, a type such as `Config['crosses']`,
 * or a constant used as a key. Which value it reads is not tracked, so any of
 * these keeps a config key from being renamed without it. The read itself is
 * not reported, because the word is ordinary.
 */
const readsCrossesMember = (ast: AstNode): boolean => {
  let isRead = false;
  walk(ast, (node) => {
    if (isMemberAccessNonComputed(node)) {
      isRead ||= identifierName(getNodeProperty(node)) === 'crosses';
    } else if (node.type === 'ObjectPattern') {
      isRead ||= (getNodeProperties(node) ?? []).some(
        (property) => propertyKeyName(property) === 'crosses'
      );
    } else {
      isRead ||= extractStringOrTemplateLiteral(node) === 'crosses';
    }
  });
  return isRead;
};

const contextMemberVerdict = (
  node: AstNode,
  { key, parent }: AstParentContext,
  sourceCode: string,
  isTrailsContext: (node: AstNode) => boolean
): ExactVerdictEntry | null => {
  if (
    !isMemberAccessNonComputed(node) ||
    identifierName(getNodeObject(node)) !== 'ctx' ||
    sourceCode.slice(node.start, node.end) !== 'ctx.cross'
  ) {
    return null;
  }
  const isCalled = parent?.type === 'CallExpression' && key === 'callee';
  return {
    start: node.start,
    verdict: isCalled && isTrailsContext(node) ? 'safe' : 'review',
  };
};

/** Whether the file declares a `cross` member of its own on some value or type. */
const declaresCrossMember = (ast: AstNode): boolean => {
  let isDeclared = false;
  walkWithParents(ast, (node, context) => {
    isDeclared ||= identifierName(node) === 'cross' && isMemberKey(context);
  });
  return isDeclared;
};

const contains = (outer: AstNode, inner: AstNode): boolean =>
  inner.start >= outer.start && inner.end <= outer.end;

/** Whether a declared name, parameter, or destructuring pattern binds `ctx`. */
const bindsContext = (pattern: AstNode | undefined): boolean =>
  collectPatternBindingNames(pattern).has('ctx');

/** Read a function's `ctx` parameter, with or without a default value. */
const contextParameter = (node: AstNode): AstNode | undefined =>
  getNodeParams(node)
    .map((param) =>
      param.type === 'AssignmentPattern'
        ? (param['left'] as AstNode | undefined)
        : param
    )
    .find((param) => identifierName(param) === 'ctx');

/** Whether a parameter is annotated with the `TrailContext` Trails exports. */
const isTrailContextParameter = (
  param: AstNode,
  imports: ReadonlyMap<string, boolean>
): boolean => {
  const type = getNodeTypeAnnotation(getNodeTypeAnnotation(param));
  const typeName =
    type?.type === 'TSTypeReference'
      ? (type['typeName'] as AstNode | undefined)
      : undefined;
  if (typeName?.type === 'TSQualifiedName') {
    const namespace = identifierName(typeName['left'] as AstNode | undefined);
    return (
      identifierName(typeName['right'] as AstNode | undefined) ===
        'TrailContext' &&
      namespace !== null &&
      imports.get(namespace) === true
    );
  }
  return (
    identifierName(typeName) === 'TrailContext' &&
    imports.get('TrailContext') === true
  );
};

/**
 * Collect the functions whose `ctx` parameter is a Trails context: the ones a
 * trail config holds or names as its implementation, and the ones that annotate
 * `ctx` as `TrailContext`.
 */
const collectContextFunctions = (
  ast: AstNode,
  configs: ReadonlyMap<AstNode, ConfigCertainty>
): ReadonlySet<AstNode> => {
  const functions = new Set<AstNode>();
  for (const [config, certainty] of configs) {
    if (certainty !== 'certain') {
      continue;
    }
    for (const property of getNodeProperties(config) ?? []) {
      const value = unwrapTypeOnly(getNodeValueNode(property));
      if (value && isFunctionLike(value)) {
        functions.add(value);
      }
    }
    for (const body of findImplementationBodies(config, ast)) {
      functions.add(body);
    }
  }
  const imports = collectImports(ast);
  walk(ast, (node) => {
    const param = contextParameter(node);
    if (param && isTrailContextParameter(param, imports)) {
      functions.add(node);
    }
  });
  return functions;
};

/**
 * Build the test for whether `ctx` at a node is a Trails context: the nearest
 * function that takes `ctx` receives it from Trails, nothing inside redeclares
 * it, and the file declares no `cross` member that the call could mean instead.
 */
const trailsContextTest = (
  ast: AstNode,
  configs: ReadonlyMap<AstNode, ConfigCertainty>
): ((node: AstNode) => boolean) => {
  if (declaresCrossMember(ast)) {
    return () => false;
  }
  const trailsFunctions = collectContextFunctions(ast, configs);
  const bindings: AstNode[] = [];
  const redeclared: AstNode[] = [];
  walk(ast, (node) => {
    if (getNodeParams(node).some(bindsContext)) {
      bindings.push(node);
    }
    if (
      node.type === 'VariableDeclarator' &&
      bindsContext(getNodeId(node) ?? undefined)
    ) {
      redeclared.push(node);
    }
  });
  return (node) => {
    const nearest = bindings
      .filter((binding) => contains(binding, node))
      .toSorted((a, b) => b.start - a.start)
      .at(0);
    return (
      nearest !== undefined &&
      contextParameter(nearest) !== undefined &&
      trailsFunctions.has(nearest) &&
      !redeclared.some((declaration) => contains(nearest, declaration))
    );
  };
};

/**
 * Decide once per file whether `crossInput` can be renamed, so a declaration
 * and all of its uses share one verdict.
 */
const canRenameCrossInput = (ast: AstNode): boolean => {
  const target = SAFE_REWRITES.find(({ from }) => from === 'crossInput')?.to;
  return (
    target !== undefined &&
    renameReviewReason(collectRenameConstraints(ast), 'crossInput', target) ===
      null
  );
};

/** Classify exact retired terms by the syntax that surrounds them. */
const classifyExactTerms = (
  ast: AstNode,
  sourceCode: string
): ReadonlyMap<number, ExactVerdict> => {
  const configs = collectTrailConfigs(ast);
  const isTrailsContext = trailsContextTest(ast, configs);
  const renameCrossInput = canRenameCrossInput(ast);
  const isKeyRead = readsCrossesMember(ast);
  const verdicts = new Map<number, ExactVerdict>();

  walkWithParents(ast, (node, context) => {
    const entry =
      configKeyVerdict(node, context.parent, configs, isKeyRead) ??
      contextMemberVerdict(node, context, sourceCode, isTrailsContext);
    if (entry) {
      verdicts.set(entry.start, entry.verdict);
      return;
    }
    if (identifierName(node) === 'crossInput' && !verdicts.has(node.start)) {
      const isLocalRename =
        renameCrossInput &&
        !isMemberKey(context) &&
        !isMemberReference(context);
      verdicts.set(node.start, isLocalRename ? 'safe' : 'review');
    }
  });
  return verdicts;
};

/** Whether the whitespace-delimited word around an offset is part of a URL. */
const isInsideUrl = (sourceCode: string, index: number): boolean => {
  const before = sourceCode.slice(0, index).split(/\s/u).at(-1) ?? '';
  return before.includes('://');
};

/** Code terms quoted in a comment are safe; the English word is not code. */
const classifyCommentTerm = (
  match: SafeRewriteMatch,
  comments: readonly SourceComment[],
  sourceCode: string
): ExactVerdict =>
  match.from !== 'crosses' &&
  comments.some(
    (comment) => match.index >= comment.start && match.index < comment.end
  ) &&
  !isInsideUrl(sourceCode, match.index)
    ? 'safe'
    : 'unrelated';

interface ClassifiedMatches {
  readonly review: readonly ReviewMatch[];
  readonly safe: readonly SafeRewriteMatch[];
}

const classifyMatches = (
  sourceCode: string,
  filePath: string
): ClassifiedMatches => {
  const exact = findExactTerms(sourceCode);
  if (exact.length === 0) {
    return { review: [], safe: [] };
  }
  const parsed = parseWithDiagnostics(filePath, sourceCode);
  if (!parsed.ast || parsed.diagnostics.length > 0) {
    return { review: [], safe: [] };
  }

  const verdicts = classifyExactTerms(parsed.ast, sourceCode);
  const verdictFor = (match: SafeRewriteMatch): ExactVerdict =>
    verdicts.get(match.index) ??
    classifyCommentTerm(match, parsed.comments, sourceCode);
  return {
    review: exact
      .filter((match) => verdictFor(match) === 'review')
      .map((match) => ({ index: match.index, term: match.from })),
    safe: exact.filter((match) => verdictFor(match) === 'safe'),
  };
};

const findReviewMatches = (sourceCode: string): readonly ReviewMatch[] => {
  const exactSpans = findExactTerms(sourceCode).map((match) => ({
    end: match.index + match.from.length,
    start: match.index,
  }));
  const isInsideExactSpan = (index: number): boolean =>
    exactSpans.some((span) => index >= span.start && index < span.end);

  const matches: ReviewMatch[] = [];
  for (const term of REVIEW_TERMS) {
    let fromIndex = 0;
    while (fromIndex < sourceCode.length) {
      const index = sourceCode.indexOf(term, fromIndex);
      if (index === -1) {
        break;
      }
      const end = index + term.length;
      if (!isInsideExactSpan(index)) {
        const before = index === 0 ? '' : (sourceCode[index - 1] ?? '');
        const after = sourceCode[end] ?? '';
        if (
          !isIdentifierChar(before) &&
          isIdentifierChar(after) &&
          isReviewPrefix(sourceCode, index, term)
        ) {
          matches.push({ index, term });
        }
      }
      fromIndex = end;
    }
  }
  return matches;
};

const JSX_FILE = /\.[jt]sx$/u;

/**
 * Drop prefix matches that are ordinary UI vocabulary. `crossOrigin` and
 * `<CrossIcon />` are common in JSX files, so there a match counts only when the
 * file uses Trails and the name is an identifier that no JSX uses and that is
 * not a member of another value, such as `image.crossOrigin`.
 */
const withoutJsxVocabulary = (
  matches: readonly ReviewMatch[],
  sourceCode: string,
  filePath: string
): readonly ReviewMatch[] => {
  if (matches.length === 0 || !JSX_FILE.test(filePath)) {
    return matches;
  }
  const { ast } = parseWithDiagnostics(filePath, sourceCode);
  if (!ast || !sourceCode.includes('@ontrails/')) {
    return [];
  }
  const { jsxNames } = collectRenameConstraints(ast);
  const identifierStarts = new Set<number>();
  walkWithParents(ast, (node, context) => {
    const name = identifierName(node);
    if (
      name !== null &&
      !jsxNames.has(name) &&
      !isMemberKey(context) &&
      !isMemberReference(context)
    ) {
      identifierStarts.add(node.start);
    }
  });
  return matches.filter((match) => identifierStarts.has(match.index));
};

const lineForOffset = (sourceCode: string, offset: number): number => {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (sourceCode.codePointAt(i) === 10) {
      line += 1;
    }
  }
  return line;
};

const safeFix = (match: SafeRewriteMatch): WardenFix => ({
  class: 'term-rewrite',
  edits: [
    {
      end: match.index + match.from.length,
      replacement: match.to,
      start: match.index,
    },
  ],
  reason: `Retired composition vocabulary '${match.from}' has a mechanical beta.19 replacement '${match.to}'.`,
  safety: 'safe',
});

const reviewFix = (term: string): WardenFix => ({
  class: 'term-rewrite',
  reason: `Retired composition vocabulary '${term}' appears in a larger or ambiguous form. Review before migrating to ${COMPOSE_TARGET} vocabulary.`,
  safety: 'review',
});

const safeMessage = (match: SafeRewriteMatch): string =>
  `Retired composition vocabulary '${match.from}' should be '${match.to}' after the beta.19 compose cutover.`;

const reviewMessage = (term: string): string =>
  `Retired composition vocabulary '${term}' needs review before migrating to ${COMPOSE_TARGET} vocabulary.`;

export const noRetiredCrossVocabulary: WardenRule = {
  check(sourceCode: string, filePath: string): readonly WardenDiagnostic[] {
    if (isAllowedFile(filePath)) {
      return [];
    }

    const classified = classifyMatches(sourceCode, filePath);
    const reviewMatches = [
      ...withoutJsxVocabulary(
        findReviewMatches(sourceCode),
        sourceCode,
        filePath
      ),
      ...classified.review,
    ].toSorted((a, b) => a.index - b.index);
    if (reviewMatches.length > 0) {
      return reviewMatches.map((match) => ({
        filePath,
        fix: reviewFix(match.term),
        line: lineForOffset(sourceCode, match.index),
        message: reviewMessage(match.term),
        rule: RULE_NAME,
        severity: 'error',
      }));
    }

    return classified.safe.map((match) => ({
      filePath,
      fix: safeFix(match),
      line: lineForOffset(sourceCode, match.index),
      message: safeMessage(match),
      rule: RULE_NAME,
      severity: 'error',
    }));
  },
  description:
    'Disallow retired cross composition vocabulary after the beta.19 compose cutover.',
  name: RULE_NAME,
  severity: 'error',
};
