/**
 * Example-driven parity checks across shipped surfaces.
 */

import { describe, expect, test } from 'bun:test';

import { outputModePreset } from '@ontrails/cli';
import {
  deriveCliPath,
  filterSurfaceTrails,
  isTrailAvailableForSurface,
} from '@ontrails/core';
import type {
  AnyTrail,
  ResourceOverrideMap,
  Topo,
  TrailExample,
} from '@ontrails/core';
import { deriveHttpInputSource, deriveHttpMethod } from '@ontrails/http';
import { deriveToolName } from '@ontrails/mcp';

import type { TestAllEstablishedOptions } from './all-established.js';
import { deriveTrailExamples } from './effective-examples.js';
import { createCliHarness } from './harness-cli.js';
import { createHttpHarness } from './harness-http.js';
import { createMcpHarness } from './harness-mcp.js';
import { createRpcHarness } from './harness-rpc.js';
import type { RpcHarnessOptions } from './harness-rpc.js';
import {
  advertisedMcpTool,
  assertSurfacePermitDenied,
  coreSurfaceName,
  createInvocationContext,
  httpPathForTrail,
  mcpInvocationOptions,
  mergeSurfaceContext,
  resolveSurfaces,
  runAdvertisedSchemaProbe,
  runSurfaceParityExample,
} from './surface-parity-run.js';

export {
  runAdvertisedSchemaProbe,
  runSurfaceParityExample,
} from './surface-parity-run.js';

/** Name of a surface that parity tests can compare. */
export type SurfaceParitySurface = 'cli' | 'mcp' | 'http' | 'rpc';

/**
 * A trail, or one of its examples, to skip in parity tests, with the reason.
 */
export interface SurfaceParityExclusion {
  /** Optional example name. Omit to exclude every example for the trail. */
  readonly example?: string | undefined;
  /** Human-readable reason shown in the skipped test name. */
  readonly reason: string;
  /** Trail ID to exclude. */
  readonly trailId: string;
}

/** Options for comparing a topo across surfaces. */
export interface SurfaceParityOptions extends TestAllEstablishedOptions {
  readonly createResources?:
    | (() => ResourceOverrideMap | Promise<ResourceOverrideMap>)
    | undefined;
  readonly exclusions?: readonly SurfaceParityExclusion[] | undefined;
  /** Opt into independent write/destroy schema probes. Use only with disposable fixtures. */
  readonly generateNonReadSchemaProbes?: boolean | undefined;
  readonly rpc?: Omit<RpcHarnessOptions, 'graph'> | undefined;
  /** Surfaces to compare. Defaults to every shipped invocation surface. */
  readonly surfaces?: readonly SurfaceParitySurface[] | undefined;
}

/** One surface's result, reduced to a value or an error category and code. */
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

/** The normalized result each surface returned for one call. */
export type SurfaceParityComparison = Readonly<
  Partial<Record<SurfaceParitySurface, NormalizedSurfaceParityResult>>
>;

const assertSurfaceDenied = async (
  app: Topo,
  trail: AnyTrail,
  surface: SurfaceParitySurface,
  options: SurfaceParityOptions
): Promise<void> => {
  const { ctx, resources } = await createInvocationContext(app, trail, options);
  switch (surface) {
    case 'cli': {
      const cliOptions = options.cli;
      const presets = cliOptions?.presets ?? [];
      const registered = new Set(presets.flat().map((flag) => flag.name));
      const harness = createCliHarness({
        graph: app,
        ...cliOptions,
        ctx: mergeSurfaceContext(ctx, cliOptions?.ctx),
        presets: [
          ...presets,
          outputModePreset().filter((flag) => !registered.has(flag.name)),
        ],
        resources,
      });
      expect(
        harness
          .discover()
          .commands.some((command) => command.trailId === trail.id)
      ).toBe(false);
      const result = await harness.run(deriveCliPath(trail.id).join(' '));
      expect(result.exitCode).not.toBe(0);
      return;
    }
    case 'http': {
      const httpOptions = options.http;
      const harness = createHttpHarness({
        graph: app,
        ...httpOptions,
        ctx: mergeSurfaceContext(ctx, httpOptions?.ctx),
        resources,
      });
      expect(
        harness.discover().some((route) => route.trailId === trail.id)
      ).toBe(false);
      const method = deriveHttpMethod(trail.intent);
      const path = httpPathForTrail(trail.id, httpOptions?.basePath);
      const request =
        deriveHttpInputSource(method) === 'query'
          ? { method, path, query: {} }
          : { body: {}, method, path };
      const result = await harness.request(request);
      expect(result.ok).toBe(false);
      return;
    }
    case 'mcp': {
      const mcpOptions = options.mcp;
      const harness = createMcpHarness({
        graph: app,
        ...mcpOptions,
        ...(await mcpInvocationOptions(ctx, mcpOptions)),
        resources,
      });
      try {
        const tools = await harness.listTools();
        expect(advertisedMcpTool(tools, app, trail)).toBeUndefined();
        const result = await harness.callTool(
          deriveToolName(app.name, trail.id),
          {}
        );
        expect(result.isError).toBe(true);
      } finally {
        await harness.close();
      }
      return;
    }
    case 'rpc': {
      const rpcOptions = options.rpc;
      const harness = createRpcHarness({
        graph: app,
        ...rpcOptions,
        ctx: mergeSurfaceContext(ctx, rpcOptions?.ctx),
        permit: rpcOptions?.permit ?? ctx.permit,
        resources,
      });
      const discovery = await harness.discover();
      expect(discovery.trails.some((entry) => entry.id === trail.id)).toBe(
        false
      );
      const result = await harness.call(trail.id, {});
      expect(result.ok).toBe(false);
      break;
    }
    default: {
      break;
    }
  }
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
  trail: AnyTrail,
  example: TrailExample<unknown, unknown>
): SurfaceParityExclusion | undefined =>
  exclusions?.find(
    (exclusion) =>
      exclusion.trailId === trail.id &&
      (exclusion.example === undefined || exclusion.example === example.name)
  );

const parityTrails = (app: Topo): readonly AnyTrail[] =>
  filterSurfaceTrails(app.list());

/**
 * Register example-driven parity tests for CLI, MCP, HTTP, and RPC.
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
    | ((trail: AnyTrail) => SurfaceParityOptions | undefined)
): void => {
  describe('surface parity', () => {
    for (const trail of parityTrails(app)) {
      const resolveOptions = () =>
        typeof optionsOrFactory === 'function'
          ? optionsOrFactory(trail)
          : optionsOrFactory;
      describe(trail.id, () => {
        const configured = resolveOptions() ?? {};
        for (const surface of resolveSurfaces(configured).filter(
          (candidate) =>
            !isTrailAvailableForSurface(trail, coreSurfaceName(candidate))
        )) {
          test(`denies ${surface} exposure`, async () => {
            await assertSurfaceDenied(
              app,
              trail,
              surface,
              resolveOptions() ?? {}
            );
          });
        }
        const examples = deriveTrailExamples(trail);
        for (const surface of resolveSurfaces(configured).filter((candidate) =>
          isTrailAvailableForSurface(trail, coreSurfaceName(candidate))
        )) {
          const probeName = `accepts independently generated advertised ${surface} schema probe`;
          if (
            trail.intent !== 'read' &&
            configured.generateNonReadSchemaProbes !== true
          ) {
            test.skip(`${probeName} (${trail.intent} probe requires disposable fixtures and generateNonReadSchemaProbes)`, () => {
              throw new Error(
                'Skipped non-read schema probe should not execute'
              );
            });
            continue;
          }
          test(probeName, async () => {
            await runAdvertisedSchemaProbe(
              app,
              trail,
              surface,
              resolveOptions() ?? {}
            );
          });
        }
        if (
          configured.strictPermits === true &&
          trail.permit !== undefined &&
          trail.permit !== 'public' &&
          examples.length > 0
        ) {
          test('denies missing permit', async () => {
            // A negative example can fail validation before authorization runs.
            for (const example of examples) {
              const parsed = await trail.input.safeParseAsync(
                example.input ?? {}
              );
              if (parsed.success) {
                await assertSurfacePermitDenied(
                  app,
                  trail,
                  example,
                  resolveOptions() ?? {}
                );
                return;
              }
            }
            throw new Error(
              `Surface parity: strictPermits requires a schema-valid example for "${trail.id}"`
            );
          });
        }
        for (const example of examples) {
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
          });
        }
      });
    }
  });
};
