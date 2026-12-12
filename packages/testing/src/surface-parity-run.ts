import { outputModePreset } from '@ontrails/cli';
import type { CliCommandSchemaEntry } from '@ontrails/cli';
import { isTrailAvailableForSurface } from '@ontrails/core';
import type { Topo, Trail, TrailContext, TrailExample } from '@ontrails/core';
import type { HttpMethod } from '@ontrails/http';
import { MCP_TOOL_TRAILHEAD_META_KEY, deriveToolName } from '@ontrails/mcp';

import {
  createMockResources,
  defaultCreatePermit,
  mergeResourceOverrides,
  mergeTestContext,
} from './context.js';
import { createCliHarness } from './harness-cli.js';
import { createHttpHarness } from './harness-http.js';
import { createMcpHarness } from './harness-mcp.js';
import type { McpHarnessTool } from './harness-mcp.js';
import { createRpcHarness } from './harness-rpc.js';
import type {
  NormalizedSurfaceParityResult,
  SurfaceParityComparison,
  SurfaceParityOptions,
  SurfaceParitySurface,
} from './surface-parity.js';
import {
  isObjectRecord,
  normalizeCliResult,
  normalizeHttpResult,
  normalizeMcpResult,
  normalizeMcpTrailheadResult,
  normalizeRpcResult,
} from './surface-parity-result.js';
import { assertAdvertisedInputAccepted } from './surface-parity-schema.js';

export type ParityTrail = Trail<unknown, unknown, unknown>;

export const coreSurfaceName = (
  surface: SurfaceParitySurface
): 'cli' | 'http' | 'jsonRpc' | 'mcp' =>
  surface === 'rpc' ? 'jsonRpc' : surface;

const DEFAULT_SURFACES = ['cli', 'mcp', 'http', 'rpc'] as const;

export const resolveSurfaces = (
  options: SurfaceParityOptions
): readonly SurfaceParitySurface[] => {
  const surfaces = [...new Set(options.surfaces ?? DEFAULT_SURFACES)];
  if (surfaces.length === 0) {
    throw new Error('Surface parity requires at least one configured surface');
  }
  return surfaces;
};

export const httpPathForTrail = (trailId: string, basePath = ''): string =>
  `${basePath.replace(/\/+$/u, '')}/${trailId.replaceAll('.', '/')}`;

const escapeWhitespaceForCliToken = (value: string): string =>
  value.replaceAll(/\s/gu, (char) => {
    let escaped = '';
    for (let index = 0; index < char.length; index += 1) {
      const codePoint = char.codePointAt(index);
      if (codePoint !== undefined) {
        escaped += `\\u${codePoint.toString(16).padStart(4, '0')}`;
      }
    }
    return escaped;
  });

const cliCommandForExample = (
  command: CliCommandSchemaEntry,
  example: TrailExample<unknown, unknown>
): string => {
  const path = command.commandPath.join(' ');
  const inputJson = escapeWhitespaceForCliToken(
    JSON.stringify(example.input ?? {})
  );
  const acceptsStructuredInput = command.flags.some(
    (flag) => flag.name === 'input-json'
  );
  if (inputJson !== '{}' && !acceptsStructuredInput) {
    throw new Error(
      `Surface parity: CLI command for "${command.trailId}" cannot dispatch the example's structured input`
    );
  }
  const inputArgs = inputJson === '{}' ? '' : ` --input-json ${inputJson}`;
  if (!command.flags.some((flag) => flag.name === 'output')) {
    throw new Error(
      `Surface parity: CLI command for "${command.trailId}" did not advertise JSON output selection`
    );
  }
  return `${path}${inputArgs} --output json`;
};

const applyAutoPermit = (
  ctx: TrailContext,
  trail: ParityTrail,
  options: SurfaceParityOptions
): TrailContext => {
  if (ctx.permit !== undefined) {
    return ctx;
  }
  const permit = (options.createPermit ?? defaultCreatePermit)(trail);
  return permit === undefined ? ctx : { ...ctx, permit };
};

const withoutPermit = (ctx: TrailContext): TrailContext => {
  const { permit: _permit, ...rest } = ctx;
  return rest;
};

export const createInvocationContext = async (
  app: Topo,
  trail: ParityTrail,
  options: SurfaceParityOptions,
  autoPermit = true
) => {
  const autoResources =
    options.createResources === undefined
      ? await createMockResources(app)
      : await options.createResources();
  const resources = mergeResourceOverrides(
    autoResources,
    options.ctx,
    options.resources
  );
  const baseContext = mergeTestContext(options.ctx);
  const ctx = autoPermit
    ? applyAutoPermit(baseContext, trail, options)
    : withoutPermit(baseContext);
  return { ctx, resources };
};

export const mergeSurfaceContext = (
  ctx: TrailContext,
  surfaceCtx: Partial<TrailContext> | undefined,
  preservePermit = true
): TrailContext => {
  const merged =
    surfaceCtx === undefined
      ? ctx
      : mergeTestContext({ ...ctx, ...surfaceCtx });
  return preservePermit ? merged : withoutPermit(merged);
};

const runCliExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions,
  autoPermit = true
): Promise<NormalizedSurfaceParityResult> => {
  const { ctx, resources } = await createInvocationContext(
    app,
    trail,
    options,
    autoPermit
  );
  const cliOptions = options.cli;
  const presets = cliOptions?.presets ?? [];
  const registered = new Set(presets.flat().map((flag) => flag.name));
  const harness = createCliHarness({
    graph: app,
    ...cliOptions,
    ctx: mergeSurfaceContext(ctx, cliOptions?.ctx, autoPermit),
    presets: [
      ...presets,
      outputModePreset().filter((flag) => !registered.has(flag.name)),
    ],
    resources,
  });
  const advertised = harness
    .discover()
    .commands.find((entry) => entry.trailId === trail.id);
  if (advertised === undefined) {
    throw new Error(`Surface parity: CLI did not advertise "${trail.id}"`);
  }
  assertAdvertisedInputAccepted(
    advertised.input,
    example.input ?? {},
    'cli',
    trail.id
  );
  return normalizeCliResult(
    await harness.run(cliCommandForExample(advertised, example))
  );
};

export const trailheadMemberIds = (
  tool: McpHarnessTool
): readonly string[] | undefined => {
  const trailhead = tool._meta?.[MCP_TOOL_TRAILHEAD_META_KEY];
  if (
    !isObjectRecord(trailhead) ||
    !Array.isArray(trailhead['memberTrailIds'])
  ) {
    return undefined;
  }
  return trailhead['memberTrailIds'].filter(
    (member): member is string => typeof member === 'string'
  );
};

export const advertisedMcpTool = (
  tools: readonly McpHarnessTool[],
  app: Topo,
  trail: ParityTrail
): McpHarnessTool | undefined => {
  const grouped = tools.find((tool) =>
    trailheadMemberIds(tool)?.includes(trail.id)
  );
  return (
    grouped ??
    tools.find((tool) => tool.name === deriveToolName(app.name, trail.id))
  );
};

const runMcpExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions,
  autoPermit = true
): Promise<NormalizedSurfaceParityResult> => {
  const { ctx, resources } = await createInvocationContext(
    app,
    trail,
    options,
    autoPermit
  );
  const mcpOptions = options.mcp;
  const denialExtra =
    autoPermit || mcpOptions?.extra === undefined
      ? mcpOptions?.extra
      : {
          ...mcpOptions.extra,
          authorization: undefined,
          permit: undefined,
        };
  const harness = createMcpHarness({
    graph: app,
    ...mcpOptions,
    createContext: async () =>
      mergeSurfaceContext(ctx, await mcpOptions?.createContext?.(), autoPermit),
    extra: denialExtra,
    resources,
  });
  try {
    const advertised = advertisedMcpTool(await harness.listTools(), app, trail);
    if (advertised === undefined) {
      throw new Error(`Surface parity: MCP did not advertise "${trail.id}"`);
    }
    const exampleInput = isObjectRecord(example.input) ? example.input : {};
    const request =
      trailheadMemberIds(advertised) === undefined
        ? exampleInput
        : { input: exampleInput, trail: trail.id };
    assertAdvertisedInputAccepted(
      advertised.inputSchema,
      request,
      'mcp',
      trail.id
    );
    const normalized = normalizeMcpResult(
      await harness.callTool(advertised.name, request)
    );
    return trailheadMemberIds(advertised) === undefined
      ? normalized
      : normalizeMcpTrailheadResult(normalized, trail.id);
  } finally {
    await harness.close();
  }
};

const httpRequestForExample = (
  route: {
    readonly inputSource: 'body' | 'query' | 'webhook';
    readonly method: HttpMethod;
    readonly path: string;
  },
  example: TrailExample<unknown, unknown>
) => {
  const input = isObjectRecord(example.input) ? example.input : {};
  return route.inputSource === 'query'
    ? { method: route.method, path: route.path, query: input }
    : { body: input, method: route.method, path: route.path };
};

const runHttpExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions,
  autoPermit = true
): Promise<NormalizedSurfaceParityResult> => {
  const { ctx, resources } = await createInvocationContext(
    app,
    trail,
    options,
    autoPermit
  );
  const httpOptions = options.http;
  const harness = createHttpHarness({
    graph: app,
    ...httpOptions,
    ctx: mergeSurfaceContext(ctx, httpOptions?.ctx, autoPermit),
    resources,
  });
  const advertised = harness
    .discover()
    .find((route) => route.trailId === trail.id);
  if (advertised === undefined) {
    throw new Error(`Surface parity: HTTP did not advertise "${trail.id}"`);
  }
  const inputSchema = advertised.inputSchema ?? {
    additionalProperties: false,
    properties: {},
    type: 'object',
  };
  assertAdvertisedInputAccepted(
    inputSchema,
    example.input ?? {},
    'http',
    trail.id
  );
  return normalizeHttpResult(
    await harness.request(httpRequestForExample(advertised, example))
  );
};

const runRpcExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions
): Promise<NormalizedSurfaceParityResult> => {
  const { ctx, resources } = await createInvocationContext(app, trail, options);
  const rpcOptions = options.rpc;
  const harness = createRpcHarness({
    graph: app,
    ...rpcOptions,
    ctx: mergeSurfaceContext(ctx, rpcOptions?.ctx),
    permit: rpcOptions?.permit ?? ctx.permit,
    resources,
  });
  const discovery = await harness.discover();
  const advertised = discovery.trails.find((entry) => entry.id === trail.id);
  if (advertised === undefined) {
    throw new Error(`Surface parity: RPC did not advertise "${trail.id}"`);
  }
  const input = isObjectRecord(example.input) ? example.input : {};
  assertAdvertisedInputAccepted(advertised.input, input, 'rpc', trail.id);
  return normalizeRpcResult(await harness.call(advertised.id, input));
};

export const runSurfaceParityExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions = {}
): Promise<SurfaceParityComparison> => {
  const surfaces = resolveSurfaces(options);
  const comparison: Partial<
    Record<SurfaceParitySurface, NormalizedSurfaceParityResult>
  > = {};
  for (const surface of surfaces) {
    if (!isTrailAvailableForSurface(trail, coreSurfaceName(surface))) {
      continue;
    }
    switch (surface) {
      case 'cli': {
        comparison.cli = await runCliExample(app, trail, example, options);
        break;
      }
      case 'http': {
        comparison.http = await runHttpExample(app, trail, example, options);
        break;
      }
      case 'mcp': {
        comparison.mcp = await runMcpExample(app, trail, example, options);
        break;
      }
      case 'rpc': {
        comparison.rpc = await runRpcExample(app, trail, example, options);
        break;
      }
      default: {
        break;
      }
    }
  }
  return comparison;
};

const assertPermissionResult = (
  surface: SurfaceParitySurface,
  trail: ParityTrail,
  result: NormalizedSurfaceParityResult
): void => {
  if (result.ok || result.error.category !== 'permission') {
    throw new Error(
      `Surface parity: ${surface} did not deny missing permit for "${trail.id}"`
    );
  }
};

/** Prove a protected trail rejects the authored example without a permit. */
export const assertSurfacePermitDenied = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions
): Promise<void> => {
  for (const surface of resolveSurfaces(options)) {
    if (!isTrailAvailableForSurface(trail, coreSurfaceName(surface))) {
      continue;
    }
    switch (surface) {
      case 'cli': {
        assertPermissionResult(
          surface,
          trail,
          await runCliExample(app, trail, example, options, false)
        );
        break;
      }
      case 'http': {
        assertPermissionResult(
          surface,
          trail,
          await runHttpExample(app, trail, example, options, false)
        );
        break;
      }
      case 'mcp': {
        assertPermissionResult(
          surface,
          trail,
          await runMcpExample(app, trail, example, options, false)
        );
        break;
      }
      case 'rpc': {
        const { ctx, resources } = await createInvocationContext(
          app,
          trail,
          options,
          false
        );
        const rpcOptions = options.rpc;
        const { permit: _permit, ...denialRpcOptions } = rpcOptions ?? {};
        const harness = createRpcHarness({
          graph: app,
          ...denialRpcOptions,
          ctx: mergeSurfaceContext(ctx, rpcOptions?.ctx, false),
          resources,
        });
        const discovery = await harness.discover();
        const advertised = discovery.trails.find(
          (entry) => entry.id === trail.id
        );
        if (advertised !== undefined) {
          const input = isObjectRecord(example.input) ? example.input : {};
          assertPermissionResult(
            surface,
            trail,
            normalizeRpcResult(await harness.call(advertised.id, input))
          );
        }
        break;
      }
      default: {
        break;
      }
    }
  }
};
