import { Result, ValidationError } from '@ontrails/core';
import type { Layer } from '@ontrails/core';
import type {
  CreateServerOptions,
  McpGraphResourcesConfig,
  McpSurfaceTrailheadMap,
} from '@ontrails/mcp';
import { wayfinderEntityKindSchema } from '@ontrails/topography';

import { trailsOverlays } from './app.js';
import { asksForSourceOutline, wayfindTrail } from './trails/wayfind.js';

export const trailsMcpIncludedTrails = [
  'adapter.check',
  'add.deploy',
  'add.surface',
  'add.trail',
  'compile',
  'create',
  'create.adapter',
  'deploy.check',
  'deprecate',
  'dev.clean',
  'dev.reset',
  'dev.stats',
  'doctor',
  'draft.promote',
  'guide',
  'adjust.regrade',
  'apply.regrade',
  'audit.regrade',
  'check.regrade',
  'list.regrades',
  'plan.regrade',
  'preview.regrade',
  'release.check',
  'release.smoke',
  'revise',
  'run',
  'run.example',
  'run.examples',
  'survey',
  'survey.brief',
  'survey.diff',
  'survey.resource',
  'survey.signal',
  'survey.surfaces',
  'survey.trail',
  'topo',
  'topo.history',
  'topo.pin',
  'topo.unpin',
  'validate',
  'warden',
  'warden.guide',
  'wayfind.adapters',
  'wayfind.contract',
  'wayfind.diff',
  'wayfind.errors',
  'wayfind.examples',
  'wayfind.impact',
  'wayfind.navigate',
  'wayfind.nearby',
  'wayfind.overview',
  'wayfind.search',
  'wayfind.trails',
] as const;

export const trailsMcpTrailheads = {
  inspect: {
    description:
      'Inspect saved topo structure, resources, signals, surfaces, and diffs.',
    mcp: { loading: 'deferred' },
    trails: [
      'survey',
      'topo',
      'guide',
      'survey.brief',
      'survey.diff',
      'survey.resource',
      'survey.signal',
      'survey.surfaces',
      'survey.trail',
      'topo.history',
    ],
  },
} satisfies McpSurfaceTrailheadMap;

/**
 * Keep source outlines off the MCP server.
 *
 * `wayfind.navigate` reads saved graph facts and also outlines a named source
 * file. The outline reads the working tree, so it stays on the local CLI.
 */
export const graphFactsOnlyLayer: Layer = {
  description: 'Refuses source file outlines on wayfind.navigate',
  name: 'wayfind.graph-facts-only',
  wrap: (trail, implementation) =>
    trail.id === wayfindTrail.id
      ? (input, ctx) =>
          asksForSourceOutline(input)
            ? Result.err(
                new ValidationError(
                  'Source file outlines are not available over MCP. Run `trails wayfind file <file> --outline` on the machine that has the file.'
                )
              )
            : implementation(input, ctx)
      : implementation,
};

/**
 * Read graph resources through navigation, always from the saved lock.
 *
 * One URI then returns the same facts until the lock changes. A caller that
 * wants the running code asks the tool with `source: 'live'`.
 */
const savedGraphResources: McpGraphResourcesConfig = {
  input: (request) =>
    request.type === 'overview'
      ? { overview: true, source: 'locked' }
      : {
          include: request.include,
          kind: request.kind,
          source: 'locked',
          target: request.id,
          view: request.view,
        },
  kinds: wayfinderEntityKindSchema.options,
  trail: wayfindTrail.id,
};

export const trailsMcpSurfaceOptions = {
  description:
    'Trails framework operator surface. Use MCP resources for cold context, direct tools for high-signal work, and the inspect trailhead for saved topo reads.',
  include: trailsMcpIncludedTrails,
  layers: [graphFactsOnlyLayer],
  mcpResources: { graph: savedGraphResources, surfaceMap: true },
  name: 'trails',
  // The overlay authors the lockable `inspect` default; the call-site map
  // below is the runtime override-in-context with richer metadata
  // (description, deferred loading) over the same member selectors.
  overlays: trailsOverlays,
  trailheads: trailsMcpTrailheads,
} satisfies CreateServerOptions;
