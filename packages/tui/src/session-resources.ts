import { isLiveTrailVersionEntry } from '@ontrails/core';
import type {
  AnyResource,
  AnyTrail,
  Topo,
  TrailVersionForkEntry,
} from '@ontrails/core';

import type { TuiSurface } from './types.js';

/** Include private composition targets and signal consumers in the same resource scope as the actions. */
export const collectSurfaceResources = (
  graph: Topo,
  actions: TuiSurface['actions']
): Pick<AnyTrail, 'resources'> => {
  const consumers = new Map<string, AnyTrail[]>();
  for (const trail of graph.list()) {
    for (const id of trail.on) {
      const list = consumers.get(id) ?? [];
      list.push(trail);
      consumers.set(id, list);
    }
  }

  const resources = new Set<AnyResource>();
  // Set iteration visits each newly reached implementation once, including cycles.
  const reachable = new Set<AnyTrail | TrailVersionForkEntry>(
    actions.map(({ trail }) => trail)
  );
  for (const node of reachable) {
    for (const resource of node.resources ?? []) {
      resources.add(resource);
    }
    if ('fires' in node) {
      for (const id of node.fires) {
        for (const consumer of consumers.get(id) ?? []) {
          reachable.add(consumer);
        }
      }
    }
    for (const ref of node.composes ?? []) {
      const target = typeof ref === 'string' ? graph.get(ref) : ref;
      if (target === undefined) {
        continue;
      }
      reachable.add(target);
      // Only a compose call can select a historical implementation in this surface.
      for (const entry of Object.values(target.versions ?? {})) {
        if (
          entry.implementation !== undefined &&
          isLiveTrailVersionEntry(entry)
        ) {
          reachable.add(entry);
        }
      }
    }
  }
  return { resources: [...resources] };
};
