/**
 * Multi-step scenario runner for composition testing.
 *
 * Scenarios express multi-trail flows as structured data — arrays of steps
 * with compose-step references via `ref()`. Each step invokes a trail through
 * the normal execution pipeline (validation, layers, implementation, Result).
 */

import { describe, test } from 'bun:test';

import type {
  BasePermit,
  ResourceOverrideMap,
  Result,
  Topo,
  TrailContext,
} from '@ontrails/core';
import { executeTrail } from '@ontrails/core';

import { assertPartialMatch, expectOk } from './assertions.js';
import {
  applyAutoPermit,
  createMockResources,
  createTestContext,
} from './context.js';
import type { RefToken, ScenarioOptions, ScenarioStep } from './types.js';

// ---------------------------------------------------------------------------
// ref() — compose-step reference marker
// ---------------------------------------------------------------------------

/**
 * Create a reference marker for compose-step data in scenario inputs.
 *
 * `ref('create.id')` resolves to the `id` field of the step aliased as
 * `create`. Dot-paths are supported for nested access.
 *
 * @example
 * ```typescript
 * scenario('Fork flow', app, [
 *   { compose: createGist, input: { name: 'Hello' }, as: 'original' },
 *   { compose: forkGist, input: { id: ref('original.id') } },
 * ]);
 * ```
 */
export const ref = (path: string): RefToken => ({ __ref: true, path });

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/** Type guard for RefToken. */
const isRef = (value: unknown): value is RefToken =>
  typeof value === 'object' &&
  value !== null &&
  '__ref' in value &&
  (value as Record<string, unknown>)['__ref'] === true &&
  'path' in value;

/**
 * Resolve a dot-path against the outputs map.
 *
 * `ref('create.id')` splits into step name `create` and field path `id`.
 * The first segment is the step alias; remaining segments are property lookups.
 */
/**
 * Walk remaining segments of a dot-path, drilling into the step output.
 */
const drillPath = (
  path: string,
  segments: readonly string[],
  start: unknown
): unknown => {
  let current: unknown = start;
  for (let i = 1; i < segments.length; i += 1) {
    const segment = segments[i];
    if (segment === undefined) {
      break;
    }
    if (typeof current !== 'object' || current === null) {
      throw new Error(
        `ref('${path}'): cannot access '${segment}' on ${typeof current}`
      );
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
};

const resolvePath = (path: string, outputs: Map<string, unknown>): unknown => {
  const segments = path.split('.');
  const [stepName] = segments;
  if (stepName === undefined) {
    throw new Error(`ref(): empty path`);
  }

  const stepOutput = outputs.get(stepName);
  if (stepOutput === undefined) {
    throw new Error(
      `ref('${path}'): no step output found for alias '${stepName}'`
    );
  }

  return drillPath(path, segments, stepOutput);
};

/**
 * Recursively walk a value, replacing RefToken instances with resolved values.
 */
export const deriveRefs = (
  value: unknown,
  outputs: Map<string, unknown>
): unknown => {
  if (isRef(value)) {
    return resolvePath(value.path, outputs);
  }

  if (Array.isArray(value)) {
    return value.map((item) => deriveRefs(item, outputs));
  }

  if (typeof value === 'object' && value !== null) {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      result[key] = deriveRefs(val, outputs);
    }
    return result;
  }

  return value;
};

// ---------------------------------------------------------------------------
// scenario() — the public API
// ---------------------------------------------------------------------------

/**
 * Define a multi-step scenario test for composition flows.
 *
 * Each step invokes a trail through the normal execution pipeline.
 * Steps can reference prior step outputs via `ref()`. If any step
 * fails, the scenario stops and reports which step failed.
 *
 * @example
 * ```typescript
 * scenario('Create and show', app, [
 *   { compose: createItem, input: { name: 'Test' }, as: 'created' },
 *   { compose: showItem, input: { id: ref('created.id') },
 *     expectedMatch: { found: true } },
 * ]);
 * ```
 */
/** Assert the result of a step against its expectations and record output. */
const assertStepExpectations = async (
  step: ScenarioStep,
  result: Result<unknown, Error>,
  outputs: Map<string, unknown>
): Promise<void> => {
  const value = expectOk(result);
  if (step.expected !== undefined) {
    const { expect } = await import('bun:test');
    expect(value).toEqual(deriveRefs(step.expected, outputs));
  } else if (step.expectedMatch !== undefined) {
    assertPartialMatch(result, deriveRefs(step.expectedMatch, outputs));
  }
  if (step.as !== undefined) {
    outputs.set(step.as, value);
  }
};

/**
 * Build the context for one step. The step's own permit wins over the
 * scenario's, and without either a trail that requires scopes gets a fixture
 * permit with exactly those scopes, as in `testExamples`.
 */
const createStepContext = (
  step: ScenarioStep,
  scenarioPermit: BasePermit | undefined
): TrailContext => {
  const permit = step.permit ?? scenarioPermit;
  return applyAutoPermit(
    { ...createTestContext(), ...(permit === undefined ? {} : { permit }) },
    step.compose,
    {}
  );
};

/**
 * Execute a single scenario step: run the trail, assert expectations,
 * and record outputs.
 */
const executeStep = async (
  step: ScenarioStep,
  index: number,
  app: Topo,
  outputs: Map<string, unknown>,
  resources?: ResourceOverrideMap,
  options?: ScenarioOptions
): Promise<void> => {
  if (step.as !== undefined && outputs.has(step.as)) {
    throw new Error(
      `scenario: duplicate step alias "${step.as}" — each alias must be unique`
    );
  }

  const resolvedInput = deriveRefs(step.input, outputs);
  // The context carries no compose function, so the runtime binds its own and
  // composed trails run as they do on a surface, with whatever a layer changed.
  const result = await executeTrail(step.compose, resolvedInput, {
    ctx: createStepContext(step, options?.permit),
    resources,
    topo: app,
  });

  if (result.isErr()) {
    throw new Error(
      `Step ${String(index + 1)} ("${step.as ?? step.compose.id}") failed: ${result.error.message}`
    );
  }

  await assertStepExpectations(step, result, outputs);
};

/**
 * Execute scenario steps sequentially, resolving mock resources once upfront.
 *
 * Exported for direct use in tests that need to assert on step execution
 * without the describe/test wrapper that `scenario()` provides.
 */
export const executeScenarioSteps = async (
  app: Topo,
  steps: readonly ScenarioStep[],
  options?: ScenarioOptions
): Promise<void> => {
  const outputs = new Map<string, unknown>();
  const resources = await createMockResources(app);

  for (const [index, step] of steps.entries()) {
    await executeStep(step, index, app, outputs, resources, options);
  }
};

/**
 * Register a test that runs several trails in order and checks each step.
 *
 * Uses the topo's mock resources, shared across all steps. A trail that
 * requires scopes gets a fixture permit with exactly those scopes unless the
 * step or `options` passes a permit.
 *
 * @example
 * ```typescript
 * scenario('Create and show', app, [
 *   { compose: createItem, input: { name: 'Test' }, as: 'created' },
 *   { compose: showItem, input: { id: ref('created.id') } },
 * ]);
 * ```
 */
export const scenario = (
  name: string,
  app: Topo,
  steps: readonly ScenarioStep[],
  options?: ScenarioOptions
): void => {
  describe(name, () => {
    test('executes all steps', async () => {
      await executeScenarioSteps(app, steps, options);
    });
  });
};
