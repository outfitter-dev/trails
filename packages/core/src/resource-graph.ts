/**
 * Resource dependency graph resolution and cycle detection.
 *
 * Shared by runtime resource lifecycle (`createResources` / `drainResources`)
 * and static topo validation (`validateTopo`).
 */

import { ValidationError } from './errors.js';
import type { AnyResource } from './resource.js';
import { getResourceDependencies } from './resource.js';
import { Result } from './result.js';

export interface ResourceCycleIssue {
  readonly cycle: readonly string[];
  readonly resourceId: string;
}

const WHITE = 0;
const GRAY = 1;
const BLACK = 2;

/**
 * Expand declared resources and their transitive `resources` dependencies in
 * topological creation order (upstream dependencies before dependents).
 *
 * Rejects dependency cycles (including self-dependencies and ID-based cycles)
 * as well as distinct resource objects sharing the same ID within one graph.
 */
export const resolveResourceGraph = (
  roots: readonly AnyResource[]
): Result<readonly AnyResource[], ValidationError> => {
  const ordered: AnyResource[] = [];
  const state = new Map<string, number>();
  const byId = new Map<string, AnyResource>();
  const path: string[] = [];

  const visit = (node: AnyResource): Result<void, ValidationError> => {
    const existingState = state.get(node.id) ?? WHITE;
    if (existingState === GRAY) {
      const cycleStart = path.indexOf(node.id);
      const cycle = [...path.slice(Math.max(0, cycleStart)), node.id];
      return Result.err(
        new ValidationError(
          `Resource dependency cycle detected: ${cycle.join(' -> ')}`,
          {
            context: {
              cycle,
              resourceId: node.id,
              rule: 'resource-cycle',
            },
          }
        )
      );
    }

    const recorded = byId.get(node.id);
    if (recorded !== undefined && recorded !== node) {
      return Result.err(
        new ValidationError(
          `Duplicate resource ID "${node.id}" in resource dependency graph`,
          {
            context: {
              resourceId: node.id,
              rule: 'duplicate-resource-id',
            },
          }
        )
      );
    }

    if (existingState === BLACK) {
      return Result.ok();
    }

    byId.set(node.id, node);
    state.set(node.id, GRAY);
    path.push(node.id);

    for (const dependency of getResourceDependencies(node)) {
      const visited = visit(dependency);
      if (visited.isErr()) {
        return visited;
      }
    }

    path.pop();
    state.set(node.id, BLACK);
    ordered.push(node);
    return Result.ok();
  };

  for (const root of roots) {
    const visited = visit(root);
    if (visited.isErr()) {
      return visited;
    }
  }

  return Result.ok(ordered);
};

/** Detect cycles in a topo's declared resource dependency graph via DFS. */
export const detectResourceCycles = (
  resources: ReadonlyMap<string, AnyResource>
): readonly ResourceCycleIssue[] => {
  const issues: ResourceCycleIssue[] = [];
  const graph = new Map<string, readonly string[]>();

  for (const [id, definition] of resources) {
    const depIds = [
      ...new Set(getResourceDependencies(definition).map((dep) => dep.id)),
    ];
    if (depIds.length > 0) {
      graph.set(id, depIds);
    }
  }

  const color = new Map<string, number>();
  for (const id of graph.keys()) {
    color.set(id, WHITE);
  }

  const dfs = (node: string, path: readonly string[]): void => {
    color.set(node, GRAY);
    for (const next of graph.get(node) ?? []) {
      if (!graph.has(next)) {
        continue;
      }
      const nextColor = color.get(next) ?? WHITE;
      if (nextColor === GRAY) {
        const cycle = [...path.slice(path.indexOf(next)), next];
        issues.push({ cycle, resourceId: next });
      } else if (nextColor === WHITE) {
        dfs(next, [...path, next]);
      }
    }
    color.set(node, BLACK);
  };

  for (const id of graph.keys()) {
    if (color.get(id) === WHITE) {
      dfs(id, [id]);
    }
  }

  return issues;
};
