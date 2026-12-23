import {
  findConfigProperty,
  findTrailDefinitions,
  getNodeArguments,
  getNodeCallee,
  getPropertyName,
  getStringValue,
  identifierName,
  isMemberAccessNonComputed,
  isShadowed,
  isStringLiteral,
  offsetToLine,
} from '@ontrails/source';
import type { AstNode, TrailDefinition } from '@ontrails/source';

import { isTestFile } from './scan.js';
import { createTrailReach, locateInModule } from './source/reach.js';
import type {
  ReachLocation,
  ReachModule,
  ReachVisitor,
  TrailReach,
} from './source/reach.js';
import type {
  ProjectAwareWardenRule,
  ProjectContext,
  WardenDiagnostic,
} from './types.js';

const RULE_NAME = 'dry-run-direct-write';

const FS_SOURCES = new Set([
  'fs',
  'fs/promises',
  'node:fs',
  'node:fs/promises',
]);

/** Without the `Sync` suffix. */
const FS_WRITES = new Set([
  'appendFile',
  'chmod',
  'chown',
  'copyFile',
  'cp',
  'createWriteStream',
  'link',
  'mkdir',
  'mkdtemp',
  'rename',
  'rm',
  'rmdir',
  'symlink',
  'truncate',
  'unlink',
  'utimes',
  'writeFile',
]);

const PROCESS_SOURCES = new Set(['child_process', 'node:child_process']);

/** Without the `Sync` suffix. */
const PROCESS_STARTS = new Set(['exec', 'execFile', 'fork', 'spawn']);

const BUN_WRITES = new Set(['$', 'spawn', 'spawnSync', 'write']);

const BUN_FILE_WRITES = new Set(['delete', 'unlink', 'write', 'writer']);

const SAFE_FETCH_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

interface DirectWrite extends ReachLocation {
  readonly name: string;
}

const withoutSync = (name: string): string => name.replace(/Sync$/u, '');

/** Whether a name exported by a runtime module changes something when called. */
const isWriteExport = (source: string, name: string): boolean => {
  if (FS_SOURCES.has(source)) {
    return FS_WRITES.has(withoutSync(name));
  }
  if (PROCESS_SOURCES.has(source)) {
    return PROCESS_STARTS.has(withoutSync(name));
  }
  return source === 'bun' && BUN_WRITES.has(name);
};

const isModuleObject = (imported: string): boolean =>
  imported === '*' || imported === 'default' || imported === 'promises';

type Scopes = Parameters<ReachVisitor>[2];

/** The global of this name, not a binding the project declared over it. */
const isGlobal = (name: string, module: ReachModule, scopes: Scopes): boolean =>
  !module.imports.has(name) &&
  !module.declarations.has(name) &&
  !isShadowed(name, scopes);

/** `fs` in `fs.rmSync` and in `fs.promises.rm`. */
const receiverName = (member: AstNode): string | null => {
  const object = member['object'] as AstNode | undefined;
  if (
    object &&
    isMemberAccessNonComputed(object) &&
    getPropertyName(object['property']) === 'promises'
  ) {
    return identifierName(object['object'] as AstNode | undefined);
  }
  return identifierName(object);
};

/** `Bun.file(path).delete()` and its siblings. */
const isBunFileWrite = (member: AstNode, name: string): boolean => {
  const object = member['object'] as AstNode | undefined;
  const callee = object ? getNodeCallee(object) : undefined;
  return (
    BUN_FILE_WRITES.has(name) &&
    callee !== undefined &&
    isMemberAccessNonComputed(callee) &&
    identifierName(callee['object'] as AstNode | undefined) === 'Bun' &&
    getPropertyName(callee['property']) === 'file'
  );
};

const memberWrite = (
  node: AstNode,
  module: ReachModule,
  scopes: Scopes
): string | null => {
  const name = getPropertyName(node['property']);
  if (!name) {
    return null;
  }
  if (isBunFileWrite(node, name) && isGlobal('Bun', module, scopes)) {
    return `Bun.file().${name}`;
  }
  const receiver = receiverName(node);
  if (!receiver || isShadowed(receiver, scopes)) {
    return null;
  }
  if (receiver === 'Bun' && isGlobal('Bun', module, scopes)) {
    return BUN_WRITES.has(name) ? `Bun.${name}` : null;
  }
  const binding = module.imports.get(receiver);
  return binding &&
    isModuleObject(binding.imported) &&
    isWriteExport(binding.source, name)
    ? `${receiver}.${name}`
    : null;
};

const identifierWrite = (
  node: AstNode,
  module: ReachModule,
  scopes: Scopes
): string | null => {
  const name = identifierName(node);
  const binding = name ? module.imports.get(name) : undefined;
  return name &&
    binding &&
    !isShadowed(name, scopes) &&
    isWriteExport(binding.source, binding.imported)
    ? name
    : null;
};

/** A request with no options, or with a safe method, only reads. */
const isReadRequest = (options: AstNode | undefined): boolean => {
  if (!options) {
    return true;
  }
  if (options.type !== 'ObjectExpression') {
    return false;
  }
  const properties = options['properties'] as readonly AstNode[];
  const method = findConfigProperty(options, 'method')?.value as
    | AstNode
    | undefined;
  if (!method) {
    return properties.every((property) => property.type === 'Property');
  }
  return (
    isStringLiteral(method) &&
    SAFE_FETCH_METHODS.has((getStringValue(method) ?? '').toUpperCase())
  );
};

const fetchWrite = (
  node: AstNode,
  module: ReachModule,
  scopes: Scopes
): string | null => {
  const callee = getNodeCallee(node);
  if (!callee) {
    return null;
  }
  const isMember = isMemberAccessNonComputed(callee);
  const name = isMember
    ? getPropertyName(callee['property'])
    : identifierName(callee);
  const owner = isMember
    ? identifierName(callee['object'] as AstNode | undefined)
    : 'fetch';
  if (
    name !== 'fetch' ||
    (owner !== 'fetch' && owner !== 'globalThis') ||
    !isGlobal(owner, module, scopes)
  ) {
    return null;
  }
  return isReadRequest(getNodeArguments(node)[1]) ? null : 'fetch';
};

const findWrite = (
  node: AstNode,
  module: ReachModule,
  scopes: Scopes
): string | null => {
  if (node.type === 'CallExpression') {
    return fetchWrite(node, module, scopes);
  }
  return isMemberAccessNonComputed(node)
    ? memberWrite(node, module, scopes)
    : identifierWrite(node, module, scopes);
};

/** What a trail runs: its implementation, and the recovery in its detours. */
const runningNodes = (config: AstNode): readonly AstNode[] =>
  ['implementation', 'detours'].flatMap((name) => {
    const value = findConfigProperty(config, name)?.value as
      | AstNode
      | undefined;
    return value ? [value] : [];
  });

const collectDirectWrites = (
  config: AstNode,
  reach: TrailReach
): readonly DirectWrite[] => {
  const writes: DirectWrite[] = [];
  reach.walk(runningNodes(config), (node, module, scopes) => {
    const name = findWrite(node, module, scopes);
    if (name) {
      writes.push({ name, ...locateInModule(node, module) });
    }
  });
  return writes;
};

const describeWrite = (write: DirectWrite, filePath: string): string =>
  write.filePath === filePath
    ? `${write.name} on line ${write.line}`
    : `${write.name} at ${write.filePath}:${write.line}`;

const buildDiagnostic = (
  definition: TrailDefinition,
  writes: readonly [DirectWrite, ...DirectWrite[]],
  sourceCode: string,
  filePath: string
): WardenDiagnostic => {
  const [first, ...rest] = writes;
  const others = rest.length === 0 ? '' : ` and ${rest.length} more`;
  return {
    filePath,
    line:
      first.filePath === filePath
        ? first.line
        : offsetToLine(sourceCode, definition.start),
    message: `Trail "${definition.id}" gets dry run from its resources, but it also writes directly with ${describeWrite(first, filePath)}${others}. A dry run would still make that change. Move the write behind a resource with a dryRun, or set dryRun on the trail: true if it checks ctx.dryRun itself, false if it cannot dry run.`,
    rule: RULE_NAME,
    severity: 'error',
  };
};

const isNonEmpty = <T>(items: readonly T[]): items is readonly [T, ...T[]] =>
  items.length > 0;

/** A trail whose dry run comes from its resources makes no change around them. */
export const dryRunDirectWrite: ProjectAwareWardenRule = {
  check(): readonly WardenDiagnostic[] {
    // Whether support is derived depends on the resources in the topo.
    return [];
  },
  checkWithContext(
    sourceCode: string,
    filePath: string,
    context: ProjectContext
  ): readonly WardenDiagnostic[] {
    const support = context.dryRunSupportByTrailId;
    if (!support || isTestFile(filePath)) {
      return [];
    }
    const reach = createTrailReach(
      filePath,
      sourceCode,
      context.importResolutionsByFile
    );
    if (!reach) {
      return [];
    }
    return findTrailDefinitions(reach.root.ast).flatMap((definition) => {
      if (
        definition.kind !== 'trail' ||
        support.get(definition.id)?.source !== 'derived'
      ) {
        return [];
      }
      const writes = collectDirectWrites(definition.config, reach);
      return isNonEmpty(writes)
        ? [buildDiagnostic(definition, writes, sourceCode, filePath)]
        : [];
    });
  },
  description:
    'Disallow direct filesystem, subprocess, and network writes in trails whose dry-run support is derived from their resources.',
  name: RULE_NAME,
  severity: 'error',
};
