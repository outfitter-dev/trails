/**
 * MCP resource rendering for cold Trails context.
 */

import {
  MCP_TOOL_DEFERRED_META_KEY,
  MCP_TOOL_TRAILHEAD_META_KEY,
} from './build.js';
import type { McpToolDefinition } from './build.js';
import {
  graphOverviewResource,
  graphResourceTemplates,
} from './graph-resources.js';
import type {
  McpGraphResourcesConfig,
  McpResourceTemplateDefinition,
} from './graph-resources.js';

// Resource rendering consumes contract facts, never the invocation callback.
type McpResourceTool = Omit<McpToolDefinition, 'handler'>;

/**
 * Resource URI used for the resolved MCP surface map.
 *
 * @example
 * ```ts
 * import { MCP_SURFACE_MAP_RESOURCE_URI } from '@ontrails/mcp';
 *
 * const surfaceMap = resources.read(MCP_SURFACE_MAP_RESOURCE_URI);
 * ```
 */
export const MCP_SURFACE_MAP_RESOURCE_URI = 'trails://surface-map';

/** An MCP resource derived from a topo. */
export interface McpResourceDefinition {
  readonly uri: string;
  readonly mimeType: string;
  readonly name: string;
  readonly description?: string | undefined;
  /** Authored trail identity for trail-specific resources; absent for aggregates. */
  readonly trailId?: string | undefined;
}

/** The text of one MCP resource, with its URI and MIME type. */
export interface McpResourceContent {
  readonly uri: string;
  readonly mimeType: string;
  readonly text: string;
}

/**
 * Which Trails context resources an MCP server publishes.
 *
 * `surfaceMap` defaults to on. `graph` is off until you name the trail that
 * reads it.
 */
export interface McpResourcesConfig {
  readonly surfaceMap?: boolean | undefined;
  readonly graph?: McpGraphResourcesConfig | undefined;
}

/**
 * MCP resources built from a tool set, with a lookup by URI.
 *
 * `read` returns `undefined` for a URI whose text is not fixed at build time:
 * graph resources run a trail, so the server reads those.
 */
export interface BuiltMcpResources {
  readonly list: readonly McpResourceDefinition[];
  readonly templates: readonly McpResourceTemplateDefinition[];
  readonly read: (uri: string) => McpResourceContent | undefined;
}

interface McpSurfaceMapTool {
  readonly annotations: McpToolDefinition['annotations'];
  readonly description: string | undefined;
  readonly trailheadId?: string | undefined;
  readonly inputSchema: Record<string, unknown>;
  readonly memberTrailIds?: readonly string[] | undefined;
  readonly name: string;
  readonly outputSchema?: Record<string, unknown> | undefined;
  readonly trailId?: string | undefined;
  readonly versions?: McpToolDefinition['versions'];
  readonly deferred?: true | undefined;
}

interface McpSurfaceMap {
  readonly surface: 'mcp';
  readonly tools: readonly McpSurfaceMapTool[];
}

/** Render a value as the text of a JSON resource. */
export const asJson = (value: unknown): string =>
  `${JSON.stringify(value ?? null, null, 2)}\n`;

const renderSurfaceMapTool = (tool: McpResourceTool): McpSurfaceMapTool => ({
  annotations: tool.annotations,
  description: tool.description,
  inputSchema: tool.inputSchema,
  name: tool.name,
  ...(tool.trailheadId === undefined ? {} : { trailheadId: tool.trailheadId }),
  ...(tool.memberTrailIds === undefined
    ? {}
    : { memberTrailIds: tool.memberTrailIds }),
  ...(tool.outputSchema === undefined
    ? {}
    : { outputSchema: tool.outputSchema }),
  ...(tool.trailId === undefined ? {} : { trailId: tool.trailId }),
  ...(tool.versions === undefined ? {} : { versions: tool.versions }),
  ...(tool._meta?.[MCP_TOOL_DEFERRED_META_KEY] === true
    ? { deferred: true }
    : {}),
});

const buildSurfaceMap = (tools: readonly McpResourceTool[]): McpSurfaceMap => ({
  surface: 'mcp',
  tools: tools.map(renderSurfaceMapTool),
});

/**
 * Build the cold-context MCP resources for a tool set.
 *
 * @example
 * ```ts
 * import { buildMcpResources, deriveMcpTools } from '@ontrails/mcp';
 *
 * const tools = deriveMcpTools(app).value;
 * const resources = buildMcpResources(tools);
 * ```
 */
export const buildMcpResources = (
  tools: readonly McpResourceTool[],
  config: McpResourcesConfig = {}
): BuiltMcpResources => {
  const listings: McpResourceDefinition[] = [];
  const contents = new Map<string, McpResourceContent>();

  if (config.surfaceMap !== false) {
    const surfaceMapListing = {
      description: 'Resolved MCP surface rendering for this Trails app.',
      mimeType: 'application/json',
      name: 'Trails MCP surface map',
      uri: MCP_SURFACE_MAP_RESOURCE_URI,
    };
    listings.push(surfaceMapListing);
    contents.set(MCP_SURFACE_MAP_RESOURCE_URI, {
      mimeType: 'application/json',
      text: asJson(buildSurfaceMap(tools)),
      uri: MCP_SURFACE_MAP_RESOURCE_URI,
    });
  }

  const overview =
    config.graph === undefined
      ? undefined
      : graphOverviewResource(config.graph);
  if (overview !== undefined) {
    listings.push(overview);
  }

  return {
    list: listings,
    read: (uri) => contents.get(uri),
    templates:
      config.graph === undefined ? [] : graphResourceTemplates(config.graph),
  };
};

/**
 * Return whether an MCP tool was rendered from a surface trailhead.
 *
 * @example
 * ```ts
 * import { isMcpTrailheadTool } from '@ontrails/mcp';
 *
 * const trailheadTools = tools.filter(isMcpTrailheadTool);
 * ```
 */
export const isMcpTrailheadTool = (tool: McpToolDefinition): boolean =>
  tool._meta?.[MCP_TOOL_TRAILHEAD_META_KEY] !== undefined;
