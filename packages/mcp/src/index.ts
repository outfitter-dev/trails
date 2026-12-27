// Build
export {
  MCP_TOOL_ERROR_META_KEY,
  MCP_TOOL_EXAMPLES_META_KEY,
  MCP_TOOL_DEFERRED_META_KEY,
  MCP_TOOL_DEPRECATION_META_KEY,
  MCP_TOOL_DRY_RUN_META_KEY,
  MCP_TOOL_TRAILHEAD_META_KEY,
  deriveMcpTools,
  type DeriveMcpToolsOptions,
  type McpCredentialPosture,
  type McpSurfaceTrailheadDefinition,
  type McpSurfaceTrailheadMap,
  type McpSurfaceTrailheadTrailSelector,
  type McpToolDefinition,
  type McpToolResult,
  type McpToolErrorMeta,
  type McpContent,
  type McpExtra,
  type ResolveMcpPermit,
  type ResolveMcpPermitInput,
} from './build.js';

export { resolveMcpPermit } from './permit-resolution.js';
export {
  readMcpLaunchCredentials,
  type McpLaunchCredentials,
  type ReadMcpLaunchCredentialsOptions,
} from './launch-credentials.js';

// MCP resources
export {
  MCP_SURFACE_MAP_RESOURCE_URI,
  buildMcpResources,
  isMcpTrailheadTool,
  type BuiltMcpResources,
  type McpResourceContent,
  type McpResourceDefinition,
  type McpResourcesConfig,
} from './resources.js';
export {
  MCP_GRAPH_OVERVIEW_RESOURCE_URI,
  type McpGraphResourceRequest,
  type McpGraphResourcesConfig,
  type McpGraphResourceView,
  type McpResourceTemplateDefinition,
} from './graph-resources.js';

/**
 * Policy over verified callers and canonical MCP resource descriptors.
 *
 * @example
 * ```ts
 * const options: CreateServerOptions = {
 *   authorizeResourceRead: ({ permit }) => permit
 *     ? Result.ok()
 *     : Result.err(new PermissionError('Sign in to read resources')),
 * };
 * ```
 */
export type {
  AuthorizeMcpResourceRead,
  AuthorizeMcpResourceReadInput,
} from './resource-access.js';

// Tool naming
export { deriveToolName } from './tool-name.js';

// Annotations
export { deriveAnnotations, type McpAnnotations } from './annotations.js';

// Progress
export { createMcpProgressCallback } from './progress.js';

// Server
export {
  createMcpServer,
  createServer,
  type CreateServerOptions,
  type McpLifecyclePhase,
  type McpNotificationHandle,
  type McpNotificationMap,
  type McpServerHandle,
} from './server.js';

// Surface
export { surface, type SurfaceMcpResult } from './surface.js';

// Transport
export { connectStdio, type ConnectStdioOptions } from './stdio.js';
