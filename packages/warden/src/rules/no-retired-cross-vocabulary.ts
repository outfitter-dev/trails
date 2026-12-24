/**
 * Flags retired `cross` composition vocabulary after the beta.19 compose cutover.
 *
 * Exact authored terms are classified by where they sit in the syntax tree. A
 * trail config key, a `ctx.cross()` call, or a file-local `crossInput` carries
 * a safe `term-rewrite` edit. The ordinary word `crosses` outside a trail
 * config is left alone, and strings are never read for exact terms. Larger
 * identifiers and type prefixes remain review-required because the rule cannot
 * prove the intended symbol boundary.
 */
import { resolve, sep } from 'node:path';

import {
  getNodeCallee,
  getNodeKey,
  getNodeObject,
  getNodeProperties,
  getNodeProperty,
  getNodeValueNode,
  identifierName,
  isMemberAccessNonComputed,
  parseWithDiagnostics,
  propertyKeyName,
  walkWithParents,
} from '@ontrails/source';
import type { AstNode, SourceComment } from '@ontrails/source';

import {
  collectRenameConstraints,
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

const configArgumentsOfTrailCall = (node: AstNode): readonly AstNode[] => {
  if (node.type !== 'CallExpression') {
    return [];
  }
  const callee = getNodeCallee(node);
  const name =
    callee && isMemberAccessNonComputed(callee)
      ? identifierName(getNodeProperty(callee))
      : identifierName(callee);
  const args = (node['arguments'] as readonly AstNode[] | undefined) ?? [];
  return name === 'trail'
    ? args.filter((arg) => arg.type === 'ObjectExpression')
    : [];
};

const versionEntryObjects = (config: AstNode): readonly AstNode[] => {
  const versions = getNodeProperties(config)?.find(
    (property) => propertyKeyName(property) === 'versions'
  );
  const entries = versions ? getNodeValueNode(versions) : undefined;
  return entries?.type === 'ObjectExpression'
    ? (getNodeProperties(entries) ?? []).flatMap((property) => {
        const value = getNodeValueNode(property);
        return value?.type === 'ObjectExpression' ? [value] : [];
      })
    : [];
};

/** Collect trail config objects and their version entries. */
const collectTrailConfigs = (ast: AstNode): ReadonlySet<AstNode> => {
  const configs = new Set<AstNode>();
  walkWithParents(ast, (node) => {
    for (const config of configArgumentsOfTrailCall(node)) {
      configs.add(config);
      for (const entry of versionEntryObjects(config)) {
        configs.add(entry);
      }
    }
  });
  return configs;
};

const isShorthandProperty = (node: AstNode): boolean =>
  node.type === 'Property' && node.start === getNodeValueNode(node)?.start;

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

/** Whether an identifier names a member of some value rather than a binding. */
const isMemberName = (parent: AstNode | null, key: unknown): boolean =>
  parent !== null &&
  ((key === 'key' && MEMBER_KEY_PARENT_TYPES.has(parent.type)) ||
    (key === 'property' && isMemberAccessNonComputed(parent)));

interface ExactVerdictEntry {
  readonly start: number;
  readonly verdict: ExactVerdict;
}

const configKeyVerdict = (
  node: AstNode,
  parent: AstNode | null,
  configs: ReadonlySet<AstNode>
): ExactVerdictEntry | null => {
  if (node.type !== 'Property' || parent === null || !configs.has(parent)) {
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
    verdict: classifyConfigKey(node, parent, to),
  };
};

const contextMemberVerdict = (
  node: AstNode,
  parent: AstNode | null,
  key: unknown,
  sourceCode: string
): ExactVerdictEntry | null => {
  if (
    !isMemberAccessNonComputed(node) ||
    identifierName(getNodeObject(node)) !== 'ctx' ||
    sourceCode.slice(node.start, node.end) !== 'ctx.cross'
  ) {
    return null;
  }
  const isCalled = parent?.type === 'CallExpression' && key === 'callee';
  return { start: node.start, verdict: isCalled ? 'safe' : 'review' };
};

/**
 * Decide once per file whether `crossInput` can be renamed, so a declaration
 * and all of its uses share one verdict.
 */
const canRenameCrossInput = (ast: AstNode): boolean => {
  let isShorthand = false;
  walkWithParents(ast, (node) => {
    isShorthand ||=
      isShorthandProperty(node) && propertyKeyName(node) === 'crossInput';
  });
  const target = SAFE_REWRITES.find(({ from }) => from === 'crossInput')?.to;
  return (
    !isShorthand &&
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
  const renameCrossInput = canRenameCrossInput(ast);
  const verdicts = new Map<number, ExactVerdict>();

  walkWithParents(ast, (node, { key, parent }) => {
    const entry =
      configKeyVerdict(node, parent, configs) ??
      contextMemberVerdict(node, parent, key, sourceCode);
    if (entry) {
      verdicts.set(entry.start, entry.verdict);
      return;
    }
    if (identifierName(node) === 'crossInput' && !verdicts.has(node.start)) {
      const isLocalRename = renameCrossInput && !isMemberName(parent, key);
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
      ...findReviewMatches(sourceCode),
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
