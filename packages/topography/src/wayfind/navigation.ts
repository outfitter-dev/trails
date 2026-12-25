import { Result } from '@ontrails/core';
import type { AmbiguousError } from '@ontrails/core';
import { z } from 'zod';

import type { TopoGraph } from '../types.js';
import {
  filterWayfinderEntityRefs,
  wayfinderEntityFilterSchema,
} from './filters.js';
import type {
  WayfinderEntityFilterInput,
  WayfinderEntityKind,
  WayfinderEntityRef,
} from './filters.js';
import {
  edgeTouches,
  groupNearbyEdges,
  impactFor,
  refSummary,
  relationEdges,
  resolveEntityRef,
} from './relations.js';
import type {
  ImpactDirection,
  ImpactOptions,
  RelationEdge,
  RelationRef,
} from './relations.js';

/**
 * Zod schema for whether Wayfinder reads saved lock files or the app's current
 * source.
 */
export const wayfinderSourceModeSchema = z.enum(['locked', 'live']);

/**
 * Whether Wayfinder reads saved lock files (`locked`) or the app's current
 * source (`live`).
 */
export type WayfinderSourceMode = z.output<typeof wayfinderSourceModeSchema>;

/** Zod schema for how a Wayfinder target is looked up. */
export const wayfinderResolverSchema = z.enum([
  'id',
  'pattern',
  'query',
  'file',
]);

/**
 * How a Wayfinder target is looked up: by ID, pattern, search query, or source
 * file.
 */
export type WayfinderResolver = z.output<typeof wayfinderResolverSchema>;

/** Zod schema for the forms in which Wayfinder can return a result. */
export const wayfinderViewSchema = z.enum([
  'overview',
  'list',
  'summary',
  'describe',
  'contract',
  'outline',
  'map',
]);

/**
 * Form in which Wayfinder returns a result, such as a list, a contract, or a
 * map.
 */
export type WayfinderView = z.output<typeof wayfinderViewSchema>;

/** Zod schema for the extra kinds of fact a Wayfinder result can include. */
export const wayfinderIncludeSchema = z.enum([
  'adapters',
  'errors',
  'examples',
  'surfaces',
  'versions',
]);

/** Extra kind of fact to attach to a Wayfinder result. */
export type WayfinderInclude = z.output<typeof wayfinderIncludeSchema>;

/**
 * Zod schema for whether saved artifacts are missing, consistent, or out of
 * date.
 */
export const wayfinderDriftStatusSchema = z.enum([
  'absent',
  'aligned',
  'drifted',
]);

/** Whether saved artifacts are missing, consistent, or out of date. */
export type WayfinderDriftStatus = z.output<typeof wayfinderDriftStatusSchema>;

/**
 * Zod schema for a Wayfinder request. Defaults to a list view of locked data.
 */
export const wayfinderNavigationPlanSchema = z.object({
  filters: wayfinderEntityFilterSchema.optional(),
  include: z.array(wayfinderIncludeSchema).readonly().default([]),
  limit: z.number().int().positive().max(500).default(100),
  resolver: wayfinderResolverSchema,
  source: wayfinderSourceModeSchema.default('locked'),
  view: wayfinderViewSchema.default('list'),
});

/**
 * A Wayfinder request with defaults applied: what to read, how to find it, and
 * how to show it.
 */
export type WayfinderNavigationPlan = z.output<
  typeof wayfinderNavigationPlanSchema
>;

/**
 * Filters and limit for `resolveWayfinderPopulation`. `kind` overrides any kind
 * set in `filters`.
 */
export interface WayfinderPopulationInput {
  readonly filters?: WayfinderEntityFilterInput | undefined;
  readonly kind?: WayfinderEntityKind | undefined;
  readonly limit: number;
}

/** List the items in a topo graph that match the filters, up to the limit. */
export const resolveWayfinderPopulation = (
  graph: TopoGraph,
  input: WayfinderPopulationInput
): readonly WayfinderEntityRef[] =>
  filterWayfinderEntityRefs(graph, {
    ...input.filters,
    ...(input.kind === undefined ? {} : { kind: input.kind }),
  }).slice(0, input.limit);

/**
 * Zod schema for which relations to follow from an item: `related`, `deps`, or
 * `impact`.
 */
export const wayfinderRelationModeSchema = z.enum([
  'related',
  'deps',
  'impact',
]);

/**
 * Which relations to follow from an item: upstream (`deps`), downstream
 * (`impact`), or both (`related`).
 */
export type WayfinderRelationMode = z.output<
  typeof wayfinderRelationModeSchema
>;

/** @deprecated Use WayfinderRelationMode. */
export type WayfinderRelationResolver = WayfinderRelationMode;

/**
 * The item to start from and how far to follow its relations, for
 * `resolveWayfinderRelations`.
 */
export interface WayfinderResolvedRelationInput {
  readonly id: string;
  readonly filters?: WayfinderEntityFilterInput | undefined;
  readonly kind?: WayfinderEntityKind | undefined;
  readonly limit: number;
  readonly maxDepth: number;
  readonly mode: WayfinderRelationMode;
  readonly view?: 'groups' | 'impact' | undefined;
}

/**
 * The items and relations found around one item in a topo graph. `groups` is
 * filled only for the `groups` view in `related` mode.
 */
export interface WayfinderResolvedRelations {
  readonly direction: ImpactDirection;
  readonly edges: readonly RelationEdge[];
  readonly groups: ReturnType<typeof groupNearbyEdges>;
  readonly nodes:
    | ReturnType<typeof impactFor>['nodes']
    | readonly RelationRef[];
  readonly target: RelationRef;
}

const relationDirection = (mode: WayfinderRelationMode): ImpactDirection => {
  switch (mode) {
    case 'related': {
      return 'both';
    }
    case 'deps': {
      return 'upstream';
    }
    case 'impact': {
      return 'downstream';
    }
    default: {
      mode satisfies never;
      return 'both';
    }
  }
};

const relationOptions = (
  input: WayfinderResolvedRelationInput
): ImpactOptions => ({
  direction: relationDirection(input.mode),
  limit: input.limit,
  maxDepth: input.maxDepth,
});

const refKey = (ref: RelationRef): string => `${ref.kind}:${ref.id}`;

const filterRelationRefs = (
  graph: TopoGraph,
  refs: readonly RelationRef[],
  filters: WayfinderEntityFilterInput | undefined
): readonly RelationRef[] => {
  if (filters === undefined || Object.keys(filters).length === 0) {
    return refs;
  }
  const allowed = new Set(
    filterWayfinderEntityRefs(graph, filters).map(refKey)
  );
  return refs.filter((ref) => allowed.has(refKey(ref)));
};

const edgeOtherRef = (
  edge: RelationEdge,
  target: RelationRef
): RelationRef | undefined => {
  if (edge.from.id === target.id && edge.from.kind === target.kind) {
    return edge.to;
  }
  if (edge.to.id === target.id && edge.to.kind === target.kind) {
    return edge.from;
  }
  return undefined;
};

const filterRelationEdges = (
  graph: TopoGraph,
  edges: readonly RelationEdge[],
  target: RelationRef,
  filters: WayfinderEntityFilterInput | undefined
): readonly RelationEdge[] => {
  if (filters === undefined || Object.keys(filters).length === 0) {
    return edges;
  }
  const allowed = new Set(
    filterWayfinderEntityRefs(graph, filters).map(refKey)
  );
  return edges.filter((edge) => {
    const other = edgeOtherRef(edge, target);
    return other !== undefined && allowed.has(refKey(other));
  });
};

const filterImpactEdges = (
  edges: readonly RelationEdge[],
  target: RelationRef,
  nodes: readonly RelationRef[],
  filters: WayfinderEntityFilterInput | undefined
): readonly RelationEdge[] => {
  if (filters === undefined || Object.keys(filters).length === 0) {
    return edges;
  }
  const allowed = new Set([refKey(target), ...nodes.map(refKey)]);
  return edges.filter(
    (edge) => allowed.has(refKey(edge.from)) && allowed.has(refKey(edge.to))
  );
};

/**
 * Find what an item in a topo graph depends on, what it affects, or both. The
 * value is undefined when the item does not exist, and the error is
 * `AmbiguousError` when an ID matches several kinds.
 */
export const resolveWayfinderRelations = (
  graph: TopoGraph,
  input: WayfinderResolvedRelationInput
): Result<WayfinderResolvedRelations | undefined, AmbiguousError> => {
  const target = resolveEntityRef(graph, input);
  if (target.isErr()) {
    return target;
  }
  if (target.value === undefined) {
    return Result.ok();
  }
  const summary = refSummary(target.value);
  if (input.mode === 'related' && input.view === 'groups') {
    const edges = filterRelationEdges(
      graph,
      relationEdges(graph).filter((edge) => edgeTouches(edge, summary)),
      summary,
      input.filters
    );
    const groups = groupNearbyEdges(edges, summary);
    return Result.ok({
      direction: 'both',
      edges,
      groups,
      nodes: groups.flatMap((group) => group.refs),
      target: summary,
    });
  }
  const resolved = impactFor(graph, relationOptions(input), summary);
  const nodes = filterRelationRefs(graph, resolved.nodes, input.filters);
  const edges = filterImpactEdges(
    resolved.edges,
    summary,
    nodes,
    input.filters
  );
  return Result.ok({
    direction: relationDirection(input.mode),
    edges,
    groups: [],
    nodes,
    target: summary,
  });
};
