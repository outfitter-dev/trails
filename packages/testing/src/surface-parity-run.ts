import { outputModePreset } from '@ontrails/cli';
import type { CliCommandSchemaEntry, CliFlag } from '@ontrails/cli';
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
import { createAdvertisedSchemaProbe } from './surface-parity-probe.js';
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

const cliInputKey = (name: string): string =>
  name.replaceAll(/-([a-zA-Z0-9])/g, (_, char: string) => char.toUpperCase());

const flagAcceptsValue = (flag: CliFlag, value: unknown): boolean => {
  if (flag.type === 'boolean') {
    return typeof value === 'boolean';
  }
  if (flag.type === 'number') {
    return typeof value === 'number';
  }
  if (flag.type === 'string') {
    return typeof value === 'string';
  }
  if (!Array.isArray(value)) {
    return false;
  }
  if (value.length === 0) {
    return false;
  }
  return flag.type === 'number[]'
    ? value.every((item) => typeof item === 'number')
    : value.every((item) => typeof item === 'string');
};

const appendCliFlag = (argv: string[], flag: CliFlag, value: unknown): void => {
  if (flag.type === 'boolean') {
    argv.push(value === true ? `--${flag.name}` : `--no-${flag.name}`);
    return;
  }
  for (const item of Array.isArray(value) ? value : [value]) {
    argv.push(`--${flag.name}`, String(item));
  }
};

const cliArgvForInput = (
  command: CliCommandSchemaEntry,
  rawInput: unknown
): readonly string[] => {
  const input = isObjectRecord(rawInput) ? rawInput : {};
  const argv = [...command.commandPath];
  const remaining = new Map(Object.entries(input));
  for (const arg of command.args) {
    if (arg.name === 'inline-json') {
      continue;
    }
    const value = remaining.get(arg.name);
    if (typeof value !== 'string') {
      break;
    }
    argv.push(value);
    remaining.delete(arg.name);
  }
  const structured: Record<string, unknown> = {};
  for (const [key, value] of remaining) {
    const flag = command.flags.find(
      (candidate) =>
        candidate.role !== 'structured-input' &&
        cliInputKey(candidate.name) === key &&
        flagAcceptsValue(candidate, value)
    );
    if (flag === undefined) {
      structured[key] = value;
      continue;
    }
    appendCliFlag(argv, flag, value);
  }
  if (Object.keys(structured).length > 0) {
    const inputJson = command.flags.find(
      (flag) => flag.name === 'input-json' && flag.role === 'structured-input'
    );
    if (inputJson === undefined) {
      throw new Error(
        `Surface parity: CLI command for "${command.trailId}" cannot dispatch complex advertised input`
      );
    }
    argv.push('--input-json', JSON.stringify(structured));
  }
  if (!command.flags.some((flag) => flag.name === 'output')) {
    throw new Error(
      `Surface parity: CLI command for "${command.trailId}" did not advertise JSON output selection`
    );
  }
  argv.push('--output', 'json');
  return argv;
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

const safeSchemaProbeSeed = (
  trail: ParityTrail,
  input: unknown,
  options: SurfaceParityOptions
): unknown =>
  trail.intent === 'read' || options.generateNonReadSchemaProbes === true
    ? undefined
    : input;

const runCliInput = async (
  app: Topo,
  trail: ParityTrail,
  input: unknown,
  options: SurfaceParityOptions,
  autoPermit = true,
  advertisedProbe = false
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
  const requestInput = advertisedProbe
    ? createAdvertisedSchemaProbe(advertised.input, {
        ...(safeSchemaProbeSeed(trail, input, options) === undefined
          ? {}
          : { seed: safeSchemaProbeSeed(trail, input, options) }),
        surface: 'cli',
        trailId: trail.id,
      })
    : input;
  assertAdvertisedInputAccepted(
    advertised.input,
    requestInput,
    'cli',
    trail.id
  );
  return normalizeCliResult(
    await harness.run(cliArgvForInput(advertised, requestInput))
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

const runMcpInput = async (
  app: Topo,
  trail: ParityTrail,
  input: unknown,
  options: SurfaceParityOptions,
  autoPermit = true,
  advertisedProbe = false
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
    const exampleInput = isObjectRecord(input) ? input : {};
    const grouped = trailheadMemberIds(advertised) !== undefined;
    const safeSeed = safeSchemaProbeSeed(trail, exampleInput, options);
    let request: unknown;
    if (advertisedProbe) {
      let probeSeed = safeSeed;
      if (grouped) {
        probeSeed = { trail: trail.id };
        if (safeSeed !== undefined) {
          probeSeed = { input: safeSeed, trail: trail.id };
        }
      }
      request = createAdvertisedSchemaProbe(advertised.inputSchema, {
        ...(probeSeed === undefined ? {} : { seed: probeSeed }),
        surface: 'mcp',
        trailId: trail.id,
      });
    } else {
      request = grouped
        ? { input: exampleInput, trail: trail.id }
        : exampleInput;
    }
    assertAdvertisedInputAccepted(
      advertised.inputSchema,
      request,
      'mcp',
      trail.id
    );
    const normalized = normalizeMcpResult(
      await harness.callTool(
        advertised.name,
        isObjectRecord(request) ? request : {}
      )
    );
    return grouped
      ? normalizeMcpTrailheadResult(normalized, trail.id)
      : normalized;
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
  rawInput: unknown
) => {
  const input = isObjectRecord(rawInput) ? rawInput : {};
  return route.inputSource === 'query'
    ? { method: route.method, path: route.path, query: input }
    : { body: input, method: route.method, path: route.path };
};

const runHttpInput = async (
  app: Topo,
  trail: ParityTrail,
  input: unknown,
  options: SurfaceParityOptions,
  autoPermit = true,
  advertisedProbe = false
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
  const requestInput = advertisedProbe
    ? createAdvertisedSchemaProbe(inputSchema, {
        ...(safeSchemaProbeSeed(trail, input, options) === undefined
          ? {}
          : { seed: safeSchemaProbeSeed(trail, input, options) }),
        surface: 'http',
        trailId: trail.id,
      })
    : input;
  assertAdvertisedInputAccepted(inputSchema, requestInput, 'http', trail.id);
  return normalizeHttpResult(
    await harness.request(httpRequestForExample(advertised, requestInput))
  );
};

const runRpcInput = async (
  app: Topo,
  trail: ParityTrail,
  input: unknown,
  options: SurfaceParityOptions,
  advertisedProbe = false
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
  const probeInput = advertisedProbe
    ? createAdvertisedSchemaProbe(advertised.input, {
        ...(safeSchemaProbeSeed(trail, input, options) === undefined
          ? {}
          : { seed: safeSchemaProbeSeed(trail, input, options) }),
        surface: 'rpc',
        trailId: trail.id,
      })
    : input;
  const requestInput = isObjectRecord(probeInput) ? probeInput : {};
  assertAdvertisedInputAccepted(
    advertised.input,
    requestInput,
    'rpc',
    trail.id
  );
  return normalizeRpcResult(await harness.call(advertised.id, requestInput));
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
        comparison.cli = await runCliInput(
          app,
          trail,
          example.input ?? {},
          options
        );
        break;
      }
      case 'http': {
        comparison.http = await runHttpInput(
          app,
          trail,
          example.input ?? {},
          options
        );
        break;
      }
      case 'mcp': {
        comparison.mcp = await runMcpInput(
          app,
          trail,
          example.input ?? {},
          options
        );
        break;
      }
      case 'rpc': {
        comparison.rpc = await runRpcInput(
          app,
          trail,
          example.input ?? {},
          options
        );
        break;
      }
      default: {
        break;
      }
    }
  }
  return comparison;
};

const assertAdvertisedProbeAccepted = (
  surface: SurfaceParitySurface,
  trail: ParityTrail,
  result: NormalizedSurfaceParityResult
): void => {
  if (!result.ok && result.error.category === 'validation') {
    throw new Error(
      `Surface parity: ${surface} advertised a valid request shape that runtime validation rejected for "${trail.id}" (${result.error.code})`
    );
  }
};

/** Submit one independently generated advertised-schema request through a surface. */
export const runAdvertisedSchemaProbe = async (
  app: Topo,
  trail: ParityTrail,
  surface: SurfaceParitySurface,
  safeInput: unknown,
  options: SurfaceParityOptions = {}
): Promise<NormalizedSurfaceParityResult> => {
  if (
    trail.intent !== 'read' &&
    options.generateNonReadSchemaProbes !== true &&
    safeInput === undefined
  ) {
    throw new Error(
      `Surface parity: ${surface} schema probe for non-read trail "${trail.id}" requires an authored safe input or generateNonReadSchemaProbes with disposable fixtures`
    );
  }
  let result: NormalizedSurfaceParityResult;
  switch (surface) {
    case 'cli': {
      result = await runCliInput(app, trail, safeInput, options, true, true);
      break;
    }
    case 'http': {
      result = await runHttpInput(app, trail, safeInput, options, true, true);
      break;
    }
    case 'mcp': {
      result = await runMcpInput(app, trail, safeInput, options, true, true);
      break;
    }
    case 'rpc': {
      result = await runRpcInput(app, trail, safeInput, options, true);
      break;
    }
    default: {
      throw new Error(`Surface parity: unsupported surface ${surface}`);
    }
  }
  assertAdvertisedProbeAccepted(surface, trail, result);
  return result;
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
          await runCliInput(app, trail, example.input ?? {}, options, false)
        );
        break;
      }
      case 'http': {
        assertPermissionResult(
          surface,
          trail,
          await runHttpInput(app, trail, example.input ?? {}, options, false)
        );
        break;
      }
      case 'mcp': {
        assertPermissionResult(
          surface,
          trail,
          await runMcpInput(app, trail, example.input ?? {}, options, false)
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
        const discoveryPermit =
          rpcOptions?.permit ??
          (options.createPermit ?? defaultCreatePermit)(trail);
        const advertisementHarness = createRpcHarness({
          graph: app,
          ...denialRpcOptions,
          ctx: mergeSurfaceContext(ctx, rpcOptions?.ctx, false),
          permit: discoveryPermit,
          resources,
        });
        const denialHarness = createRpcHarness({
          graph: app,
          ...denialRpcOptions,
          ctx: mergeSurfaceContext(ctx, rpcOptions?.ctx, false),
          resources,
        });
        const discovery = await advertisementHarness.discover();
        const advertised = discovery.trails.find(
          (entry) => entry.id === trail.id
        );
        if (advertised === undefined) {
          throw new Error(
            `Surface parity: RPC did not advertise protected trail "${trail.id}" for permit denial`
          );
        }
        const input = isObjectRecord(example.input) ? example.input : {};
        assertPermissionResult(
          surface,
          trail,
          normalizeRpcResult(await denialHarness.call(advertised.id, input))
        );
        break;
      }
      default: {
        break;
      }
    }
  }
};
