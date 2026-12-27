/**
 * Coaches hosts to keep asserted permits out of files that mount a network
 * surface.
 *
 * A fixed permit, the development permit, and an enabling `assertedKinds`
 * policy belong to a host running in the user's own process (the CLI, or MCP
 * or RPC over stdio). A network surface refuses them when it is built, so wiring both
 * in one file is either a mistake or one edit away from one. The runtime
 * refusal is the guarantee; this rule reports the arrangement earlier.
 */
import {
  getNodeArgument,
  getNodeBodyStatements,
  getNodeCallee,
  getNodeComputed,
  getNodeExpression,
  getNodeImported,
  getNodeKey,
  getNodeLocal,
  getNodeObject,
  getNodeProperties,
  getNodeProperty,
  getNodeSource,
  getNodeSpecifiers,
  getNodeValue,
  getNodeValueNode,
  getStringValue,
  identifierName,
  isStringLiteral,
  offsetToLine,
  parse,
  walk,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

import { isTestFile } from './scan.js';
import type { WardenDiagnostic, WardenRule } from './types.js';

const RULE_NAME = 'asserted-permit-beside-network-surface';

/** Entry points that answer remote callers, by the module that exports them. */
const NETWORK_MOUNTS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['@ontrails/cloudflare', new Set(['createWorkersHandler'])],
  ['@ontrails/cloudflare/workers', new Set(['createWorkersHandler'])],
  ['@ontrails/hono', new Set(['createApp', 'surface'])],
  ['@ontrails/http', new Set(['createFetchHandler', 'createRouteHandler'])],
  ['@ontrails/http/bun', new Set(['createApp', 'surface'])],
  [
    '@ontrails/http/fetch',
    new Set(['createFetchHandler', 'createRouteHandler']),
  ],
  ['@ontrails/mcp/bun', new Set(['createApp', 'surface'])],
  ['@ontrails/mcp/fetch', new Set(['createFetchHandler'])],
  ['@ontrails/rpc/websocket', new Set(['createRpcWebSocketHost', 'surface'])],
]);

/** Reads a permit or the development permit from a stdio host's arguments. */
const LAUNCH_READERS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['@ontrails/mcp', new Set(['readMcpLaunchCredentials'])],
  ['@ontrails/permits', new Set(['readLaunchCredentials'])],
]);

const nameOf = (node: AstNode | undefined): string | null =>
  identifierName(node) ??
  (node !== undefined && isStringLiteral(node) ? getStringValue(node) : null);

interface ImportedCallables {
  readonly named: ReadonlySet<string>;
  /** Namespace local name to the exports that count. */
  readonly namespaces: ReadonlyMap<string, ReadonlySet<string>>;
}

const collectImportedCallables = (
  ast: AstNode,
  exportsBySource: ReadonlyMap<string, ReadonlySet<string>>
): ImportedCallables => {
  const named = new Set<string>();
  const namespaces = new Map<string, ReadonlySet<string>>();
  for (const statement of getNodeBodyStatements(ast)) {
    const wanted =
      statement.type === 'ImportDeclaration'
        ? exportsBySource.get(nameOf(getNodeSource(statement)) ?? '')
        : undefined;
    if (wanted === undefined) {
      continue;
    }
    for (const specifier of getNodeSpecifiers(statement)) {
      const local = identifierName(getNodeLocal(specifier));
      if (local === null) {
        continue;
      }
      if (specifier.type === 'ImportNamespaceSpecifier') {
        namespaces.set(local, wanted);
      } else if (wanted.has(nameOf(getNodeImported(specifier)) ?? '')) {
        named.add(local);
      }
    }
  }
  return { named, namespaces };
};

const isCallTo = (node: AstNode, callables: ImportedCallables): boolean => {
  const callee = getNodeCallee(node);
  const direct = identifierName(callee);
  if (direct !== null) {
    return callables.named.has(direct);
  }
  if (callee?.type !== 'MemberExpression' || getNodeComputed(callee)) {
    return false;
  }
  const namespace = identifierName(getNodeObject(callee)) ?? '';
  const member = identifierName(getNodeProperty(callee)) ?? '';
  return callables.namespaces.get(namespace)?.has(member) === true;
};

/** See through `value as T` and `value satisfies T`. */
const withoutTypeWrappers = (
  node: AstNode | undefined
): AstNode | undefined => {
  let current = node;
  while (
    current?.type === 'TSAsExpression' ||
    current?.type === 'TSSatisfiesExpression'
  ) {
    current = getNodeExpression(current) ?? getNodeArgument(current);
  }
  return current;
};

const objectEntries = (
  node: AstNode | undefined
): readonly (readonly [string, AstNode | undefined])[] =>
  getNodeProperties(withoutTypeWrappers(node)).flatMap((property) => {
    const key = nameOf(getNodeKey(property));
    return key === null ? [] : [[key, getNodeValueNode(property)] as const];
  });

const isLiteralFalse = (value: AstNode | undefined): boolean =>
  getNodeValue(withoutTypeWrappers(value)) === false;

/** A literal `allow: false` turns asserted kinds off, so it is always safe. */
const deniesAssertedKinds = (value: AstNode | undefined): boolean =>
  objectEntries(value).some(
    ([key, entry]) => key === 'allow' && isLiteralFalse(entry)
  );

/** `devPermit: false` supplies no credential, so only the key's value counts. */
const isAssertedCredential = ([key, value]: readonly [
  string,
  AstNode | undefined,
]): boolean =>
  key === 'permit' || (key === 'devPermit' && !isLiteralFalse(value));

const isAssertedOption = (property: AstNode): boolean => {
  const value = getNodeValueNode(property);
  switch (nameOf(getNodeKey(property))) {
    case 'assertedKinds': {
      return !deniesAssertedKinds(value);
    }
    case 'launchCredentials': {
      return objectEntries(value).some(isAssertedCredential);
    }
    default: {
      return false;
    }
  }
};

/**
 * The options an object literal sets. A destructuring pattern holds the same
 * property nodes but only reads them, so it never counts.
 */
const assertedOptionsIn = (node: AstNode): readonly AstNode[] =>
  node.type === 'ObjectExpression'
    ? getNodeProperties(node).filter(isAssertedOption)
    : [];

/**
 * Flags asserted-permit options in a file that also mounts a network surface.
 */
export const assertedPermitBesideNetworkSurface: WardenRule = {
  check(sourceCode: string, filePath: string): readonly WardenDiagnostic[] {
    if (isTestFile(filePath)) {
      return [];
    }
    const ast = parse(filePath, sourceCode);
    if (!ast) {
      return [];
    }

    const mounts = collectImportedCallables(ast, NETWORK_MOUNTS);
    const readers = collectImportedCallables(ast, LAUNCH_READERS);
    const asserted: AstNode[] = [];
    let mountsNetworkSurface = false;
    walk(ast, (node) => {
      mountsNetworkSurface ||= isCallTo(node, mounts);
      asserted.push(...assertedOptionsIn(node));
      if (isCallTo(node, readers)) {
        asserted.push(node);
      }
    });
    if (!mountsNetworkSurface) {
      return [];
    }

    return asserted.map((node) => ({
      filePath,
      line: offsetToLine(sourceCode, node.start),
      message:
        "This file sets up an asserted permit and also mounts a network surface. A fixed permit, the development permit and `assertedKinds` are only for a host in the user's own process (the CLI or MCP over stdio). Move that host to its own entry file, and give the network surface a `resolvePermit` verifier.",
      rule: RULE_NAME,
      severity: 'warn',
    }));
  },
  description:
    'Coach hosts to keep asserted permits out of files that mount a network surface.',
  name: RULE_NAME,
  severity: 'warn',
};
