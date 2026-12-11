import {
  deriveTrailCliFlags,
  findCliInheritedFlagConflicts,
} from '@ontrails/cli';
import type {
  CliCommandRouteFlagsInput,
  CliInheritedFlagConflict,
} from '@ontrails/cli';
import {
  deriveTrailCliCommandRendering,
  isTrailAvailableForSurface,
} from '@ontrails/core';
import type { CliCommandRoute, Topo } from '@ontrails/core';
import type { TopoGraph } from '@ontrails/topography';

import type { TopoAwareWardenRule, WardenDiagnostic } from './types.js';

const RULE_NAME = 'cli-command-route-coherence';
const TOPO_FILE = '<topo>';

interface RouteClaim {
  readonly kind: CliCommandRoute['kind'];
  readonly path: readonly string[];
  readonly source: CliCommandRoute['source'];
  readonly trailId: string;
}

const routeKey = (path: readonly string[]): string => path.join('\0');

const renderPath = (path: readonly string[]): string => path.join(' ');

const claimLabel = (claim: RouteClaim): string =>
  `${claim.kind} route for trail "${claim.trailId}" (${claim.source})`;

const buildDerivationDiagnostic = (
  trailId: string,
  error: unknown
): WardenDiagnostic => ({
  filePath: TOPO_FILE,
  line: 1,
  message: `CLI command route rendering for trail "${trailId}" is invalid: ${
    error instanceof Error ? error.message : String(error)
  }`,
  rule: RULE_NAME,
  severity: 'error',
});

const buildCollisionDiagnostic = (
  path: readonly string[],
  claims: readonly RouteClaim[]
): WardenDiagnostic => {
  const orderedClaims = claims
    .toSorted(
      (a, b) =>
        a.trailId.localeCompare(b.trailId) ||
        a.source.localeCompare(b.source) ||
        a.kind.localeCompare(b.kind)
    )
    .map(claimLabel)
    .join(', ');
  const hasDerivedShortcut = claims.some(
    (claim) => claim.kind === 'alias' && claim.source === 'derived'
  );
  return {
    filePath: TOPO_FILE,
    line: 1,
    message: hasDerivedShortcut
      ? `CLI command route collision on "${renderPath(path)}": ${orderedClaims}. Rename or remove the colliding CLI command or alias, or opt out of default auth CLI shortcuts via surfaceOverlay({ cliShortcuts: false }), so every accepted command path normalizes into exactly one trail contract.`
      : `CLI command route collision on "${renderPath(path)}": ${orderedClaims}. Rename or remove one CLI alias so every accepted command path normalizes into exactly one trail contract.`,
    rule: RULE_NAME,
    severity: 'error',
  };
};

const buildGraphTargetDiagnostic = (
  entryId: string,
  route: CliCommandRoute,
  knownTrailIds: ReadonlySet<string>
): WardenDiagnostic => ({
  filePath: TOPO_FILE,
  line: 1,
  message: knownTrailIds.has(route.target)
    ? `Serialized CLI command route "${renderPath(route.path)}" is stored under trail "${entryId}" but targets "${route.target}". Route facts must stay attached to their owning trail.`
    : `Serialized CLI command route "${renderPath(route.path)}" targets unknown trail "${route.target}". Surface-owned aliases must target existing trail IDs.`,
  rule: RULE_NAME,
  severity: 'error',
});

const collectTopoClaims = (
  topo: Topo
): {
  readonly claims: readonly RouteClaim[];
  readonly diagnostics: readonly WardenDiagnostic[];
} => {
  const claims: RouteClaim[] = [];
  const diagnostics: WardenDiagnostic[] = [];

  for (const trail of topo.list()) {
    if (!isTrailAvailableForSurface(trail, 'cli')) {
      continue;
    }
    try {
      const rendering = deriveTrailCliCommandRendering(trail);
      for (const route of rendering.routes) {
        claims.push({
          kind: route.kind,
          path: route.path,
          source: route.source,
          trailId: trail.id,
        });
      }
    } catch (error: unknown) {
      diagnostics.push(buildDerivationDiagnostic(trail.id, error));
    }
  }

  return { claims, diagnostics };
};

const collectGraphClaims = (
  graph: TopoGraph | undefined
): readonly RouteClaim[] => {
  if (graph === undefined) {
    return [];
  }

  const claims: RouteClaim[] = [];
  for (const entry of graph.entries) {
    if (entry.kind !== 'trail' || !isTrailAvailableForSurface(entry, 'cli')) {
      continue;
    }
    for (const route of entry.cli?.routes ?? []) {
      claims.push({
        kind: route.kind,
        path: route.path,
        source: route.source,
        trailId: entry.id,
      });
    }
  }
  return claims;
};

const collectCollisionDiagnostics = (
  claims: readonly RouteClaim[]
): readonly WardenDiagnostic[] => {
  const claimsByRoute = new Map<string, RouteClaim[]>();
  for (const claim of claims) {
    const key = routeKey(claim.path);
    const current = claimsByRoute.get(key) ?? [];
    current.push(claim);
    claimsByRoute.set(key, current);
  }

  return [...claimsByRoute.values()]
    .filter((grouped) => grouped.length > 1)
    .map((grouped) =>
      buildCollisionDiagnostic(grouped[0]?.path ?? [], grouped)
    );
};

const collectGraphTargetDiagnostics = (
  graph: TopoGraph | undefined,
  knownTrailIds: ReadonlySet<string>
): readonly WardenDiagnostic[] => {
  if (graph === undefined) {
    return [];
  }

  const diagnostics: WardenDiagnostic[] = [];
  for (const entry of graph.entries) {
    if (entry.kind !== 'trail' || !isTrailAvailableForSurface(entry, 'cli')) {
      continue;
    }
    for (const route of entry.cli?.routes ?? []) {
      if (route.target !== entry.id || !knownTrailIds.has(route.target)) {
        diagnostics.push(
          buildGraphTargetDiagnostic(entry.id, route, knownTrailIds)
        );
      }
    }
  }
  return diagnostics;
};

const buildInheritedFlagConflictDiagnostic = (
  conflict: CliInheritedFlagConflict
): WardenDiagnostic => {
  const isDerivedShortcut =
    conflict.ancestorRoute.kind === 'alias' &&
    conflict.ancestorRoute.source === 'derived';
  const ancestorPath = renderPath(conflict.ancestorRoute.path);
  const descendantPath = renderPath(conflict.descendantRoute.path);
  const remediation = isDerivedShortcut
    ? 'Rename the conflicting command or flag, or opt out of default auth CLI shortcuts via surfaceOverlay({ cliShortcuts: false }), so CLI startup flag inheritance remains coherent.'
    : 'Rename the conflicting command, alias, or flag so inherited CLI parsing semantics stay coherent.';
  return {
    filePath: TOPO_FILE,
    line: 1,
    message: `CLI flag --${conflict.descendantFlag.name} on command "${descendantPath}" (trail "${conflict.descendantRoute.target}") conflicts with inherited parsing semantics from "${ancestorPath}" (${conflict.ancestorRoute.kind} route for trail "${conflict.ancestorRoute.target}", ${conflict.ancestorRoute.source}). ${remediation}`,
    rule: RULE_NAME,
    severity: 'error',
  };
};

const collectInheritedFlagDiagnostics = (
  topo: Topo,
  routeClaims: readonly RouteClaim[]
): readonly WardenDiagnostic[] => {
  const routesByTrail = new Map<string, CliCommandRoute[]>();
  for (const claim of routeClaims) {
    const routes = routesByTrail.get(claim.trailId) ?? [];
    routes.push({
      kind: claim.kind,
      path: claim.path,
      source: claim.source,
      target: claim.trailId,
    });
    routesByTrail.set(claim.trailId, routes);
  }

  const entries: CliCommandRouteFlagsInput[] = [];
  const diagnostics: WardenDiagnostic[] = [];
  const sortedTrails = [...topo.list()].toSorted((a, b) =>
    a.id.localeCompare(b.id)
  );
  for (const trail of sortedTrails) {
    if (!isTrailAvailableForSurface(trail, 'cli')) {
      continue;
    }
    const routes = routesByTrail.get(trail.id);
    if (routes === undefined || routes.length === 0) {
      continue;
    }
    const canonicalRoute =
      routes.find((route) => route.kind === 'canonical') ?? routes[0];
    if (canonicalRoute === undefined) {
      continue;
    }
    try {
      entries.push({
        flags: deriveTrailCliFlags(trail, { graph: topo }),
        path: canonicalRoute.path,
        routes,
        trailId: trail.id,
      });
    } catch (error: unknown) {
      diagnostics.push(buildDerivationDiagnostic(trail.id, error));
    }
  }

  const conflicts = findCliInheritedFlagConflicts(entries).toSorted(
    (a, b) =>
      renderPath(a.descendantRoute.path).localeCompare(
        renderPath(b.descendantRoute.path)
      ) ||
      renderPath(a.ancestorRoute.path).localeCompare(
        renderPath(b.ancestorRoute.path)
      ) ||
      a.descendantFlag.name.localeCompare(b.descendantFlag.name)
  );
  return [
    ...diagnostics,
    ...conflicts.map(buildInheritedFlagConflictDiagnostic),
  ];
};

export const cliCommandRouteCoherence: TopoAwareWardenRule = {
  checkTopo(topo, context) {
    const { claims, diagnostics } = collectTopoClaims(topo);
    const knownTrailIds = new Set(topo.trails.keys());
    const routeClaims =
      context?.graph === undefined ? claims : collectGraphClaims(context.graph);
    return [
      ...diagnostics,
      ...collectCollisionDiagnostics(routeClaims),
      ...collectInheritedFlagDiagnostics(topo, routeClaims),
      ...collectGraphTargetDiagnostics(context?.graph, knownTrailIds),
    ];
  },
  description:
    'Ensure CLI command routes and aliases resolve to one coherent trail contract.',
  name: RULE_NAME,
  severity: 'error',
};
