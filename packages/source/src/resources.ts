/** Shared Trails resource-definition recognition and dependency extraction helpers. */

import {
  extractBindingName,
  extractStringLiteral,
  findConfigProperty,
  identifierName,
} from './literals.js';
import type { AstNode } from './nodes.js';
import { isAstNode, isProperty } from './nodes.js';
import type { FrameworkNamespaceContext } from './trails.js';
import {
  asNamespaceContext,
  buildFrameworkNamespaceContext,
  isNamespacedCallAllowed,
  resolveNamespacedMemberNames,
} from './trails.js';
import { walk } from './walk.js';

export interface ResourceDependencyReference {
  /** Local identifier binding referenced by this dependency, when statically known. */
  readonly bindingName?: string;
  /** Resolved upstream resource ID when known from an inline call or same-file binding. */
  readonly id?: string;
  /** Property key on `spec.resources`. */
  readonly key: string;
  /** Raw AST value expression in `spec.resources`. */
  readonly value: AstNode;
}

export interface ResourceDefinition {
  /** Local variable binding name when bound via `const x = resource(...)`. */
  readonly bindingName?: string;
  /** The `CallExpression` node. */
  readonly call: AstNode;
  /** Resource ID string (first argument). */
  readonly id: string;
  /** Declared upstream resource dependencies from `spec.resources`. */
  readonly resources: readonly ResourceDependencyReference[];
  /** Resource spec `ObjectExpression` (second argument). */
  readonly spec: AstNode;
  /** Start offset of the call expression. */
  readonly start: number;
}

const isResourceCallee = (
  node: AstNode,
  context?: ReadonlySet<string> | FrameworkNamespaceContext
): boolean => {
  if (node.type !== 'CallExpression') {
    return false;
  }
  const callee = node['callee'] as AstNode | undefined;
  if (!callee) {
    return false;
  }
  if (callee.type === 'Identifier') {
    return (callee as unknown as { name?: string }).name === 'resource';
  }
  const names = resolveNamespacedMemberNames(callee);
  if (!names || names.property !== 'resource') {
    return false;
  }
  const ctx = asNamespaceContext(context);
  return (
    ctx !== undefined &&
    isNamespacedCallAllowed(node.start, names.receiver, ctx)
  );
};

const extractPropertyKeyName = (key: AstNode | undefined): string | null =>
  identifierName(key) ?? extractStringLiteral(key);

const extractResourceCallHeader = (
  node: AstNode,
  context?: ReadonlySet<string> | FrameworkNamespaceContext
): { readonly id: string; readonly spec: AstNode } | null => {
  if (!isResourceCallee(node, context)) {
    return null;
  }

  const args = node['arguments'] as readonly AstNode[] | undefined;
  const [idArg, specArg] = args ?? [];
  const id = extractStringLiteral(idArg);
  if (!id || specArg?.type !== 'ObjectExpression') {
    return null;
  }

  return { id, spec: specArg };
};

const extractSpecDependencies = (
  spec: AstNode,
  context?: ReadonlySet<string> | FrameworkNamespaceContext
): readonly ResourceDependencyReference[] => {
  const resourcesProp = findConfigProperty(spec, 'resources');
  if (
    !resourcesProp ||
    !isProperty(resourcesProp) ||
    !isAstNode(resourcesProp.value) ||
    resourcesProp.value.type !== 'ObjectExpression'
  ) {
    return [];
  }

  const properties =
    (resourcesProp.value['properties'] as readonly AstNode[] | undefined) ?? [];
  const dependencies: ResourceDependencyReference[] = [];

  for (const prop of properties) {
    if (!isProperty(prop) || !isAstNode(prop.value)) {
      continue;
    }
    const key = extractPropertyKeyName(prop.key);
    if (!key) {
      continue;
    }

    const bindingName = identifierName(prop.value);
    if (bindingName) {
      dependencies.push({ bindingName, key, value: prop.value });
      continue;
    }

    const inline = extractResourceCallHeader(prop.value, context);
    dependencies.push(
      inline
        ? { id: inline.id, key, value: prop.value }
        : { key, value: prop.value }
    );
  }

  return dependencies;
};

/**
 * Extract a single `resource('id', { ... })` or namespaced `core.resource(...)`
 * definition from a `CallExpression` node.
 */
export const extractResourceDefinition = (
  node: AstNode,
  context?: ReadonlySet<string> | FrameworkNamespaceContext
): Omit<ResourceDefinition, 'bindingName'> | null => {
  const header = extractResourceCallHeader(node, context);
  if (!header) {
    return null;
  }

  return {
    call: node,
    id: header.id,
    resources: extractSpecDependencies(header.spec, context),
    spec: header.spec,
    start: node.start,
  };
};

/**
 * Find every `resource('id', { ... })` definition in an AST in source order,
 * resolving same-file dependency binding references to their declared IDs.
 */
export const findResourceDefinitions = (
  ast: AstNode,
  context?: ReadonlySet<string> | FrameworkNamespaceContext
): readonly ResourceDefinition[] => {
  const resolvedContext = context ?? buildFrameworkNamespaceContext(ast);
  const byStart = new Map<number, ResourceDefinition>();

  const record = (definition: ResourceDefinition): void => {
    const existing = byStart.get(definition.start);
    if (!existing || (!existing.bindingName && definition.bindingName)) {
      byStart.set(definition.start, definition);
    }
  };

  walk(ast, (node) => {
    if (node.type === 'VariableDeclarator') {
      const { id, init } = node as unknown as {
        readonly id?: AstNode;
        readonly init?: AstNode;
      };
      if (!init) {
        return;
      }
      const extracted = extractResourceDefinition(init, resolvedContext);
      if (!extracted) {
        return;
      }
      const bindingName = extractBindingName(id);
      record(bindingName ? { ...extracted, bindingName } : extracted);
      return;
    }

    const extracted = extractResourceDefinition(node, resolvedContext);
    if (extracted) {
      record(extracted);
    }
  });

  const definitions = [...byStart.values()].toSorted(
    (left, right) => left.start - right.start
  );
  const bindingIds = new Map<string, string>();
  for (const definition of definitions) {
    if (definition.bindingName) {
      bindingIds.set(definition.bindingName, definition.id);
    }
  }

  return definitions.map((definition) => ({
    ...definition,
    resources: definition.resources.map((dependency) => {
      if (dependency.id !== undefined || dependency.bindingName === undefined) {
        return dependency;
      }
      const resolvedId = bindingIds.get(dependency.bindingName);
      return resolvedId === undefined
        ? dependency
        : { ...dependency, id: resolvedId };
    }),
  }));
};
