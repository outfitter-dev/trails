import {
  findConfigProperty,
  findTrailDefinitions,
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

/** Find where a function reads `dryRun` from its context parameter. */
const findContextRead = (
  body: AstNode,
  param: AstNode
): AstNode | undefined => {
  if (isDryRunPattern(param)) {
    return param;
  }
  const name = identifierName(param);
  if (!name) {
    return undefined;
  }
  let found: AstNode | undefined;
  walkWithScopes(
    body,
    (node, scopes) => {
      if (found) {
        return;
      }
      const isRead = isMemberAccessNonComputed(node)
        ? getPropertyName(node['property']) === 'dryRun'
        : node.type === 'VariableDeclarator' &&
          isDryRunPattern(node['id'] as AstNode | undefined);
      const receiver = identifierName(
        (node['object'] ?? node['init']) as AstNode | undefined
      );
      if (isRead && receiver === name && !isShadowed(name, scopes)) {
        found = node;
      }
    },
    { initialScopes: [new Set([name])] }
  );
  return found;
};

const findDryRunRead = (
  config: AstNode,
  reach: TrailReach
): ReachLocation | undefined => {
  const implementation = findConfigProperty(config, 'implementation')?.value as
    | AstNode
    | undefined;
  if (!implementation) {
    return undefined;
  }

  const readIn = (
    fn: AstNode,
    module: ReachModule,
    param: AstNode | undefined
  ): ReachLocation | undefined => {
    const body = fn['body'] as AstNode | undefined;
    const read = body && param ? findContextRead(body, param) : undefined;
    return read ? locateInModule(read, module) : undefined;
  };

  const entry = reach.resolve(implementation);
  let found = readIn(entry.node, entry.module, paramsOf(entry.node)[1]);
  reach.walk([implementation], (node, module) => {
    // Past the implementation, only an annotation says which argument is the context.
    found ??= readIn(node, module, paramsOf(node).find(isTrailContextParam));
  });
  return found;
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
    const supportByTrailId = context.dryRunSupportByTrailId;
    if (!supportByTrailId || isTestFile(filePath)) {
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
      const support = supportByTrailId.get(definition.id);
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
