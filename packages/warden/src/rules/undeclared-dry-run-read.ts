import {
  findConfigProperty,
  findTrailDefinitions,
  getNodeArguments,
  getNodeCallee,
  getPropertyName,
  identifierName,
  isMemberAccessNonComputed,
  isShadowed,
  offsetToLine,
  propertyKeyName,
  walkWithScopes,
} from '@ontrails/source';
import type { AstNode, TrailDefinition } from '@ontrails/source';

import { isTestFile } from './scan.js';
import {
  findDryRunSupport,
  knowsDryRunSupport,
} from './source/dry-run-support.js';
import { createTrailReach, locateInModule } from './source/reach.js';
import type { ReachLocation, ReachModule, TrailReach } from './source/reach.js';
import type {
  ProjectAwareWardenRule,
  ProjectContext,
  WardenDiagnostic,
} from './types.js';

const RULE_NAME = 'undeclared-dry-run-read';

const paramsOf = (node: AstNode): readonly AstNode[] =>
  (node['params'] as readonly AstNode[] | undefined) ?? [];

const isDryRunPattern = (pattern: AstNode | undefined): boolean =>
  pattern?.type === 'ObjectPattern' &&
  ((pattern['properties'] as readonly AstNode[] | undefined) ?? []).some(
    (property) => propertyKeyName(property) === 'dryRun'
  );

/** Whether a parameter is annotated `TrailContext`. */
const isTrailContextParam = (param: AstNode): boolean => {
  const annotation = param['typeAnnotation'] as AstNode | undefined;
  const type = annotation?.['typeAnnotation'] as AstNode | undefined;
  return (
    type?.type === 'TSTypeReference' &&
    identifierName(type['typeName'] as AstNode | undefined) === 'TrailContext'
  );
};

/** A function, and which of its parameters is the trail context. */
interface ContextFunction {
  readonly index: number;
  readonly module: ReachModule;
  readonly node: AstNode;
}

const isReadOf = (node: AstNode, name: string): boolean => {
  const isRead = isMemberAccessNonComputed(node)
    ? getPropertyName(node['property']) === 'dryRun'
    : node.type === 'VariableDeclarator' &&
      isDryRunPattern(node['id'] as AstNode | undefined);
  return (
    isRead &&
    identifierName((node['object'] ?? node['init']) as AstNode | undefined) ===
      name
  );
};

interface ContextUse {
  /** Helpers this function hands its context to. */
  readonly passedTo: readonly ContextFunction[];
  readonly read: AstNode | undefined;
}

/** Find where a function reads `dryRun`, and where it passes its context. */
const inspectContextUse = (
  { index, module, node: fn }: ContextFunction,
  reach: TrailReach
): ContextUse => {
  const body = fn['body'] as AstNode | undefined;
  const param = paramsOf(fn)[index];
  if (!body || !param || isDryRunPattern(param)) {
    return { passedTo: [], read: body && param };
  }
  const name = identifierName(param);
  if (!name) {
    return { passedTo: [], read: undefined };
  }
  const passedTo: ContextFunction[] = [];
  let read: AstNode | undefined;
  walkWithScopes(
    body,
    (node, scopes) => {
      if (isShadowed(name, scopes)) {
        return;
      }
      if (isReadOf(node, name)) {
        read ??= node;
      }
      const callee = getNodeCallee(node);
      const root = identifierName(
        callee && isMemberAccessNonComputed(callee)
          ? (callee['object'] as AstNode | undefined)
          : callee
      );
      const position = getNodeArguments(node).findIndex(
        (argument) => identifierName(argument) === name
      );
      if (callee && root && position !== -1 && !isShadowed(root, scopes)) {
        passedTo.push({ ...reach.resolve(callee, module), index: position });
      }
    },
    { initialScopes: [new Set([name])] }
  );
  return { passedTo, read };
};

/** The functions Trails calls with a context: the implementation and recoveries. */
const collectEntries = (
  config: AstNode,
  reach: TrailReach
): readonly ContextFunction[] => {
  const valueOf = (node: AstNode, name: string): AstNode | undefined =>
    findConfigProperty(node, name)?.value as AstNode | undefined;
  const entries: ContextFunction[] = [];
  const implementation = valueOf(config, 'implementation');
  if (implementation) {
    entries.push({ ...reach.resolve(implementation), index: 1 });
  }
  const detours = valueOf(config, 'detours');
  const list = detours && reach.resolve(detours);
  const elements =
    (list?.node['elements'] as readonly (AstNode | null)[] | undefined) ?? [];
  for (const element of elements) {
    const detour = element && list && reach.resolve(element, list.module);
    const recover = detour && valueOf(detour.node, 'recover');
    if (detour && recover) {
      entries.push({ ...reach.resolve(recover, detour.module), index: 1 });
    }
  }
  return entries;
};

const findDryRunRead = (
  config: AstNode,
  reach: TrailReach
): ReachLocation | undefined => {
  const queue = [...collectEntries(config, reach)];
  // A helper that gets the context some other way still counts if it says so.
  reach.walk(
    ['implementation', 'detours'].flatMap((name) => {
      const value = findConfigProperty(config, name)?.value;
      return value ? [value as AstNode] : [];
    }),
    (node, module) => {
      const index = paramsOf(node).findIndex(isTrailContextParam);
      if (index !== -1) {
        queue.push({ index, module, node });
      }
    }
  );
  const seen = new Map<AstNode, Set<number>>();
  for (let next = queue.shift(); next; next = queue.shift()) {
    const inspected = seen.get(next.node) ?? new Set<number>();
    if (inspected.has(next.index)) {
      continue;
    }
    seen.set(next.node, inspected.add(next.index));
    const { passedTo, read } = inspectContextUse(next, reach);
    if (read) {
      return locateInModule(read, next.module);
    }
    queue.push(...passedTo);
  }
  return undefined;
};

const buildDiagnostic = (
  definition: TrailDefinition,
  read: ReachLocation,
  reason: string | undefined,
  sourceCode: string,
  filePath: string
): WardenDiagnostic => {
  const isHere = read.filePath === filePath;
  const where = isHere ? '' : ` at ${read.filePath}:${read.line}`;
  const because = reason ? ` because ${reason}` : '';
  return {
    filePath,
    line: isHere ? read.line : offsetToLine(sourceCode, definition.start),
    message: `Trail "${definition.id}" reads ctx.dryRun${where}, but it does not support dry run${because}. Trails refuses a dry run before the implementation starts, so this read never sees one. Set dryRun: true on the trail if it handles dry run itself, or move its writes behind resources that have a dryRun.`,
    rule: RULE_NAME,
    severity: 'error',
  };
};

/** Only a trail that supports dry run reads `ctx.dryRun`. */
export const undeclaredDryRunRead: ProjectAwareWardenRule = {
  check(): readonly WardenDiagnostic[] {
    // Whether support is derived depends on the resources in the topo.
    return [];
  },
  checkWithContext(
    sourceCode: string,
    filePath: string,
    context: ProjectContext
  ): readonly WardenDiagnostic[] {
    if (!knowsDryRunSupport(context) || isTestFile(filePath)) {
      return [];
    }
    const reach = createTrailReach(
      filePath,
      sourceCode,
      context.importResolutionsByFile,
      context.scannedSource
    );
    if (!reach) {
      return [];
    }
    return findTrailDefinitions(reach.root.ast).flatMap((definition) => {
      const support = findDryRunSupport(context, filePath, definition.id);
      if (definition.kind !== 'trail' || support?.source !== 'unsupported') {
        return [];
      }
      const read = findDryRunRead(definition.config, reach);
      return read
        ? [
            buildDiagnostic(
              definition,
              read,
              support.reason,
              sourceCode,
              filePath
            ),
          ]
        : [];
    });
  },
  description:
    'Disallow reading ctx.dryRun in trails that neither declare nor derive dry-run support.',
  name: RULE_NAME,
  severity: 'error',
};
