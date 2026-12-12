/**
 * Example-driven parity checks across shipped surfaces.
 */

import { describe, expect, test } from 'bun:test';

import {
  deriveCliCommands,
  deriveCliSchema,
  outputModePreset,
} from '@ontrails/cli';
import {
  deriveCliPath,
  filterSurfaceTrails,
  isTrailAvailableForSurface,
} from '@ontrails/core';
import type {
  ResourceOverrideMap,
  Topo,
  Trail,
  TrailContext,
  TrailExample,
} from '@ontrails/core';
import {
  deriveHttpInputSource,
  deriveHttpMethod,
  deriveHttpRoutes,
} from '@ontrails/http';
import type { HttpMethod } from '@ontrails/http';
import {
  MCP_TOOL_ERROR_META_KEY,
  deriveMcpTools,
  deriveToolName,
} from '@ontrails/mcp';
import { deriveRpcMethods } from '@ontrails/rpc';

import type { TestAllEstablishedOptions } from './all-established.js';
import {
  createMockResources,
  defaultCreatePermit,
  mergeResourceOverrides,
  mergeTestContext,
} from './context.js';
import { deriveTrailExamples } from './effective-examples.js';
import { createCliHarness } from './harness-cli.js';
import type { CliHarnessResult } from './harness-cli.js';
import { createHttpHarness } from './harness-http.js';
import type { HttpHarnessResult } from './harness-http.js';
import { createMcpHarness } from './harness-mcp.js';
import type { McpHarnessResult } from './harness-mcp.js';
import { createRpcHarness } from './harness-rpc.js';
import type { RpcHarnessOptions, RpcHarnessResult } from './harness-rpc.js';
import { assertAdvertisedInputAccepted } from './surface-parity-schema.js';

type ParityTrail = Trail<unknown, unknown, unknown>;

export type SurfaceParitySurface = 'cli' | 'mcp' | 'http' | 'rpc';

const coreSurfaceName = (
  surface: SurfaceParitySurface
): 'cli' | 'http' | 'jsonRpc' | 'mcp' =>
  surface === 'rpc' ? 'jsonRpc' : surface;

export interface SurfaceParityExclusion {
  /** Optional example name. Omit to exclude every example for the trail. */
  readonly example?: string | undefined;
  /** Human-readable reason shown in the skipped test name. */
  readonly reason: string;
  /** Trail ID to exclude. */
  readonly trailId: string;
}

export interface SurfaceParityOptions extends TestAllEstablishedOptions {
  readonly createResources?:
    | (() => ResourceOverrideMap | Promise<ResourceOverrideMap>)
    | undefined;
  readonly exclusions?: readonly SurfaceParityExclusion[] | undefined;
  readonly rpc?: Omit<RpcHarnessOptions, 'graph'> | undefined;
  /** Surfaces to compare. Defaults to every shipped invocation surface. */
  readonly surfaces?: readonly SurfaceParitySurface[] | undefined;
}

const DEFAULT_SURFACES = ['cli', 'mcp', 'http', 'rpc'] as const;

const resolveSurfaces = (
  options: SurfaceParityOptions
): readonly SurfaceParitySurface[] => {
  const surfaces = [...new Set(options.surfaces ?? DEFAULT_SURFACES)];
  if (surfaces.length === 0) {
    throw new Error('Surface parity requires at least one configured surface');
  }
  return surfaces;
};

export type NormalizedSurfaceParityResult =
  | {
      readonly ok: true;
      readonly value: unknown;
    }
  | {
      readonly error: {
        readonly category: string;
        readonly code: string;
      };
      readonly ok: false;
    };

export type SurfaceParityComparison = Readonly<
  Partial<Record<SurfaceParitySurface, NormalizedSurfaceParityResult>>
>;

const surfaceUnavailable = (): NormalizedSurfaceParityResult => ({
  error: { category: 'not_found', code: 'SurfaceUnavailable' },
  ok: false,
});

const normalizeAvailability = (
  surface: SurfaceParitySurface,
  trail: ParityTrail,
  result: NormalizedSurfaceParityResult
): NormalizedSurfaceParityResult => {
  if (isTrailAvailableForSurface(trail, coreSurfaceName(surface))) {
    return result;
  }
  if (result.ok) {
    throw new Error(
      `Surface parity: ${surface} exposed restricted trail "${trail.id}"`
    );
  }
  return surfaceUnavailable();
};

const httpPathForTrail = (trailId: string): string =>
  `/${trailId.replaceAll('.', '/')}`;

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
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>
): string => {
  const path = deriveCliPath(trail.id).join(' ');
  const inputJson = escapeWhitespaceForCliToken(
    JSON.stringify(example.input ?? {})
  );
  const inputArgs = inputJson === '{}' ? '' : ` --input-json ${inputJson}`;
  return `${path}${inputArgs} --output json`;
};

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const readTextContent = (content: unknown): string | undefined => {
  if (!Array.isArray(content)) {
    return undefined;
  }
  const firstText = content.find(
    (item): item is { readonly text: string; readonly type: string } =>
      isObjectRecord(item) &&
      item['type'] === 'text' &&
      typeof item['text'] === 'string'
  );
  return firstText?.text;
};

const parseJsonText = (text: string | undefined): unknown => {
  if (text === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const structuredContentValue = (
  structuredContent: Record<string, unknown> | undefined
): unknown => {
  if (structuredContent === undefined) {
    return undefined;
  }
  const keys = Object.keys(structuredContent);
  return keys.length === 1 && keys[0] === 'data'
    ? structuredContent['data']
    : structuredContent;
};

const normalizeCliResult = (
  result: CliHarnessResult
): NormalizedSurfaceParityResult =>
  result.exitCode === 0
    ? { ok: true, value: result.json }
    : {
        error: {
          category: result.error?.category ?? 'internal',
          code: result.error?.code ?? 'InternalError',
        },
        ok: false,
      };

const normalizeHttpResult = (
  result: HttpHarnessResult
): NormalizedSurfaceParityResult =>
  result.ok
    ? { ok: true, value: result.data }
    : {
        error: {
          category: result.error?.category ?? 'internal',
          code: result.error?.code ?? 'InternalError',
        },
        ok: false,
      };

const readMcpError = (
  result: McpHarnessResult
): { readonly category: string; readonly code: string } => {
  const errorMeta = result.meta?.[MCP_TOOL_ERROR_META_KEY];
  if (isObjectRecord(errorMeta)) {
    return {
      category:
        typeof errorMeta['category'] === 'string'
          ? errorMeta['category']
          : 'internal',
      code:
        typeof errorMeta['name'] === 'string'
          ? errorMeta['name']
          : 'InternalError',
    };
  }
  return { category: 'internal', code: 'InternalError' };
};

const normalizeMcpResult = (
  result: McpHarnessResult
): NormalizedSurfaceParityResult =>
  result.isError
    ? { error: readMcpError(result), ok: false }
    : {
        ok: true,
        value:
          result.structuredContent === undefined
            ? parseJsonText(readTextContent(result.content))
            : structuredContentValue(result.structuredContent),
      };

const normalizeRpcResult = (
  result: RpcHarnessResult
): NormalizedSurfaceParityResult => {
  if (result.ok) {
    return { ok: true, value: result.result };
  }
  const data = result.error?.data;
  const facts = isObjectRecord(data) ? data : undefined;
  return {
    error: {
      category:
        typeof facts?.['category'] === 'string'
          ? facts['category']
          : 'internal',
      code:
        typeof facts?.['name'] === 'string' ? facts['name'] : 'InternalError',
    },
    ok: false,
  };
};

const applyAutoPermit = (
  ctx: TrailContext,
  trail: ParityTrail,
  options: SurfaceParityOptions
): TrailContext => {
  if (options.strictPermits || ctx.permit !== undefined) {
    return ctx;
  }
  const permit = (options.createPermit ?? defaultCreatePermit)(trail);
  return permit === undefined ? ctx : { ...ctx, permit };
};

const createInvocationContext = async (
  app: Topo,
  trail: ParityTrail,
  options: SurfaceParityOptions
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
  const ctx = applyAutoPermit(mergeTestContext(options.ctx), trail, options);
  return { ctx, resources };
};

const mergeSurfaceContext = (
  ctx: TrailContext,
  surfaceCtx: Partial<TrailContext> | undefined
): TrailContext =>
  surfaceCtx === undefined ? ctx : mergeTestContext({ ...ctx, ...surfaceCtx });

const runCliExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions
): Promise<NormalizedSurfaceParityResult> => {
  const { ctx, resources } = await createInvocationContext(app, trail, options);
  const cliOptions = options.cli;
  const presets = cliOptions?.presets ?? [];
  const registered = new Set(presets.flat().map((flag) => flag.name));
  const parityPresets = [
    ...presets,
    outputModePreset().filter((flag) => !registered.has(flag.name)),
  ];
  if (isTrailAvailableForSurface(trail, 'cli')) {
    const { ctx: _ctx, ...deriveOptions } = cliOptions ?? {};
    const commands = deriveCliCommands(app, {
      ...deriveOptions,
      presets: parityPresets,
    });
    if (commands.isErr()) {
      throw commands.error;
    }
    const advertised = deriveCliSchema(commands.value).commands.find(
      (entry) => entry.trailId === trail.id
    );
    if (advertised === undefined) {
      throw new Error(`Surface parity: CLI did not advertise "${trail.id}"`);
    }
    assertAdvertisedInputAccepted(
      advertised.input,
      example.input ?? {},
      'cli',
      trail.id
    );
  }
  const harness = createCliHarness({
    graph: app,
    ...cliOptions,
    ctx: mergeSurfaceContext(ctx, cliOptions?.ctx),
    presets: parityPresets,
    resources,
  });
  return normalizeAvailability(
    'cli',
    trail,
    normalizeCliResult(await harness.run(cliCommandForExample(trail, example)))
  );
};

const runMcpExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions
): Promise<NormalizedSurfaceParityResult> => {
  const { ctx, resources } = await createInvocationContext(app, trail, options);
  const mcpOptions = options.mcp;
  if (isTrailAvailableForSurface(trail, 'mcp')) {
    const { extra: _extra, ...deriveOptions } = mcpOptions ?? {};
    const tools = deriveMcpTools(app, deriveOptions);
    if (tools.isErr()) {
      throw tools.error;
    }
    const advertised = tools.value.find((tool) => tool.trailId === trail.id);
    if (advertised === undefined) {
      throw new Error(`Surface parity: MCP did not advertise "${trail.id}"`);
    }
    assertAdvertisedInputAccepted(
      advertised.inputSchema,
      example.input ?? {},
      'mcp',
      trail.id
    );
  }
  const harness = createMcpHarness({
    graph: app,
    ...mcpOptions,
    createContext: async () =>
      mergeSurfaceContext(ctx, await mcpOptions?.createContext?.()),
    resources,
  });
  const toolName = deriveToolName(app.name, trail.id);
  return normalizeAvailability(
    'mcp',
    trail,
    normalizeMcpResult(
      await harness.callTool(
        toolName,
        isObjectRecord(example.input) ? example.input : {}
      )
    )
  );
};

const httpRequestForExample = (
  method: HttpMethod,
  trailId: string,
  example: TrailExample<unknown, unknown>
) => {
  const input = isObjectRecord(example.input) ? example.input : {};
  return deriveHttpInputSource(method) === 'query'
    ? { method, path: httpPathForTrail(trailId), query: input }
    : { body: input, method, path: httpPathForTrail(trailId) };
};

const runHttpExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions
): Promise<NormalizedSurfaceParityResult> => {
  const { ctx, resources } = await createInvocationContext(app, trail, options);
  const httpOptions = options.http;
  if (isTrailAvailableForSurface(trail, 'http')) {
    const { ctx: _ctx, ...deriveOptions } = httpOptions ?? {};
    const routes = deriveHttpRoutes(app, deriveOptions);
    if (routes.isErr()) {
      throw routes.error;
    }
    const method = deriveHttpMethod(trail.intent);
    const advertised = routes.value.find(
      (route) =>
        route.method === method && route.path === httpPathForTrail(trail.id)
    );
    if (advertised === undefined) {
      throw new Error(`Surface parity: HTTP did not advertise "${trail.id}"`);
    }
    if (advertised.inputSchema === undefined) {
      throw new Error(
        `Surface parity: HTTP did not advertise an input schema for "${trail.id}"`
      );
    }
    assertAdvertisedInputAccepted(
      advertised.inputSchema,
      example.input ?? {},
      'http',
      trail.id
    );
  }
  const harness = createHttpHarness({
    graph: app,
    ...httpOptions,
    ctx: mergeSurfaceContext(ctx, httpOptions?.ctx),
    resources,
  });
  const method = deriveHttpMethod(trail.intent);
  return normalizeAvailability(
    'http',
    trail,
    normalizeHttpResult(
      await harness.request(httpRequestForExample(method, trail.id, example))
    )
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
  if (isTrailAvailableForSurface(trail, 'jsonRpc')) {
    const { ctx: _ctx, permit: _permit, ...deriveOptions } = rpcOptions ?? {};
    const methods = deriveRpcMethods(app, deriveOptions);
    if (methods.isErr()) {
      throw methods.error;
    }
    const advertised = methods.value.trails.find(
      (entry) => entry.trailId === trail.id
    );
    if (advertised === undefined) {
      throw new Error(`Surface parity: RPC did not advertise "${trail.id}"`);
    }
    assertAdvertisedInputAccepted(
      advertised.inputSchema,
      example.input ?? {},
      'rpc',
      trail.id
    );
  }
  const harness = createRpcHarness({
    graph: app,
    ...rpcOptions,
    ctx: mergeSurfaceContext(ctx, rpcOptions?.ctx),
    permit: rpcOptions?.permit ?? ctx.permit,
    resources,
  });
  return normalizeAvailability(
    'rpc',
    trail,
    normalizeRpcResult(
      await harness.call(
        trail.id,
        isObjectRecord(example.input) ? example.input : {}
      )
    )
  );
};

export const runSurfaceParityExample = async (
  app: Topo,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>,
  options: SurfaceParityOptions = {}
): Promise<SurfaceParityComparison> => {
  // CLI harness output capture is process-scoped, so keep surface execution
  // ordered even though MCP and HTTP do not share that constraint.
  const surfaces = resolveSurfaces(options);
  const comparison: Partial<
    Record<SurfaceParitySurface, NormalizedSurfaceParityResult>
  > = {};
  for (const surface of surfaces) {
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

const assertExampleExpectation = (
  result: NormalizedSurfaceParityResult,
  example: TrailExample<unknown, unknown>
): void => {
  if (example.error !== undefined) {
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe(example.error);
    }
    return;
  }
  if (example.expected !== undefined) {
    expect(result).toEqual({ ok: true, value: example.expected });
    return;
  }
  if (example.expectedMatch !== undefined) {
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject(example.expectedMatch);
    }
  }
};

const findExclusion = (
  exclusions: readonly SurfaceParityExclusion[] | undefined,
  trail: ParityTrail,
  example: TrailExample<unknown, unknown>
): SurfaceParityExclusion | undefined =>
  exclusions?.find(
    (exclusion) =>
      exclusion.trailId === trail.id &&
      (exclusion.example === undefined || exclusion.example === example.name)
  );

const parityTrails = (app: Topo): readonly ParityTrail[] =>
  filterSurfaceTrails(app.list()).filter(
    (trail) => deriveTrailExamples(trail).length > 0
  );

/**
 * Register example-driven parity tests for CLI, MCP, and HTTP.
 *
 * @example
 * ```ts
 * import { testSurfaceParity } from '@ontrails/testing/surface-parity';
 * import { graph } from '../src/app.js';
 *
 * testSurfaceParity(graph);
 * ```
 */
export const testSurfaceParity = (
  app: Topo,
  optionsOrFactory?:
    | SurfaceParityOptions
    | (() => SurfaceParityOptions | undefined)
): void => {
  const resolveOptions =
    typeof optionsOrFactory === 'function'
      ? optionsOrFactory
      : () => optionsOrFactory;

  describe('surface parity', () => {
    for (const trail of parityTrails(app)) {
      describe(trail.id, () => {
        for (const example of deriveTrailExamples(trail)) {
          const options = resolveOptions() ?? {};
          const exclusion = findExclusion(options.exclusions, trail, example);
          const testName = `example: ${example.name}`;
          if (exclusion !== undefined) {
            test.skip(`${testName} (excluded: ${exclusion.reason})`, () => {
              throw new Error('Skipped parity exclusion should not execute');
            });
            continue;
          }

          test(testName, async () => {
            const comparison = await runSurfaceParityExample(
              app,
              trail,
              example,
              resolveOptions() ?? {}
            );
            const surfaces = resolveSurfaces(options);
            const referenceSurface = surfaces.find((surface) =>
              isTrailAvailableForSurface(trail, coreSurfaceName(surface))
            );
            if (referenceSurface !== undefined) {
              const reference = comparison[referenceSurface];
              if (reference === undefined) {
                throw new Error(
                  `Surface parity: ${referenceSurface} did not produce a result for "${trail.id}"`
                );
              }
              assertExampleExpectation(reference, example);
              for (const surface of surfaces.filter(
                (candidate) =>
                  candidate !== referenceSurface &&
                  isTrailAvailableForSurface(trail, coreSurfaceName(candidate))
              )) {
                expect(comparison[surface]).toEqual(reference);
              }
            }
            for (const surface of surfaces.filter(
              (candidate) =>
                !isTrailAvailableForSurface(trail, coreSurfaceName(candidate))
            )) {
              expect(comparison[surface]).toEqual(surfaceUnavailable());
            }
          });
        }
      });
    }
  });
};
