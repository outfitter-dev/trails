/**
 * `run.example` trail -- run one named example and compare the result.
 */

import {
  NotFoundError,
  Result,
  TrailsError,
  ValidationError,
  deriveStructuredTrailExamples,
  run,
  trail,
} from '@ontrails/core';
import type { BasePermit, StructuredTrailExample, Topo } from '@ontrails/core';
import { z } from 'zod';

import { withFreshAppLease } from './operator-context.js';
import { assertConfiguredAppBinding } from './project-context.js';
import {
  operatorProjectContextOutput,
  operatorProjectContextOutputSchema,
} from './project-context-output.js';
import { resolveRunTargetProject } from './run.js';
import type { RunTargetProject } from './run.js';
import {
  createCurrentAppExampleInput,
  readCurrentAppExampleSelection,
} from './topo-support.js';
import type { CurrentAppExampleSelection } from './topo-support.js';

export const RUN_EXAMPLE_COMPARISON_KIND = 'example-comparison' as const;

export const runExampleComparisonSchema = z.object({
  actual: z.unknown(),
  diff: z.array(z.string()).readonly().optional(),
  exampleName: z.string(),
  executedAppId: z.string(),
  expected: z.unknown(),
  input: z.unknown(),
  kind: z.literal(RUN_EXAMPLE_COMPARISON_KIND),
  match: z.boolean(),
  mode: z.union([
    z.literal('expected'),
    z.literal('expectedMatch'),
    z.literal('error'),
    z.literal('none'),
  ]),
  project: operatorProjectContextOutputSchema,
  trailId: z.string(),
});

export type RunExampleComparison = z.infer<typeof runExampleComparisonSchema>;
export type RunExampleComparisonMode = RunExampleComparison['mode'];

interface ActualOutcomeOk {
  readonly outcome: 'ok';
  readonly value: unknown;
}

interface ActualOutcomeErr {
  readonly errorCategory?: string;
  readonly errorClassName: string;
  readonly errorMessage: string;
  readonly outcome: 'err';
}

type ActualOutcome = ActualOutcomeOk | ActualOutcomeErr;

const buildHappyExampleInput = (): {
  readonly exampleName: string;
  readonly id: string;
  readonly module: string;
  readonly rootDir: string;
} => ({
  ...createCurrentAppExampleInput({ selection: 'configured-project' }),
  exampleName: 'Brief capability report',
  id: 'survey.brief',
});

const deriveActualOutcome = (result: Result<unknown, Error>): ActualOutcome => {
  if (result.isOk()) {
    return { outcome: 'ok', value: result.value };
  }
  const { error } = result;
  return {
    errorClassName: error.constructor.name,
    errorMessage: error.message,
    outcome: 'err',
    ...(error instanceof TrailsError ? { errorCategory: error.category } : {}),
  };
};

const formatLeaf = (value: unknown): string => {
  try {
    const encoded = JSON.stringify(value);
    return encoded === undefined ? String(value) : encoded;
  } catch {
    return String(value);
  }
};

const formatPath = (segments: readonly string[]): string =>
  segments.length === 0 ? 'value' : `value.${segments.join('.')}`;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const deepEqualWithDiff = (
  actual: unknown,
  expected: unknown,
  path: readonly string[],
  diffs: string[]
): boolean => {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      diffs.push(`${formatPath(path)}: expected array, got ${typeof actual}`);
      return false;
    }
    if (actual.length !== expected.length) {
      diffs.push(
        `${formatPath(path)}: array length ${actual.length} != ${expected.length}`
      );
      return false;
    }
    let ok = true;
    for (let i = 0; i < expected.length; i += 1) {
      if (
        !deepEqualWithDiff(actual[i], expected[i], [...path, `[${i}]`], diffs)
      ) {
        ok = false;
      }
    }
    return ok;
  }

  if (isPlainObject(expected)) {
    if (!isPlainObject(actual)) {
      diffs.push(`${formatPath(path)}: expected object, got ${typeof actual}`);
      return false;
    }
    let ok = true;
    for (const key of Object.keys(expected)) {
      if (!(key in actual)) {
        diffs.push(`${formatPath([...path, key])}: missing in actual`);
        ok = false;
        continue;
      }
      if (
        !deepEqualWithDiff(actual[key], expected[key], [...path, key], diffs)
      ) {
        ok = false;
      }
    }
    for (const key of Object.keys(actual)) {
      if (!(key in expected)) {
        diffs.push(`${formatPath([...path, key])}: unexpected key in actual`);
        ok = false;
      }
    }
    return ok;
  }

  if (actual !== expected) {
    if (
      typeof actual === 'number' &&
      typeof expected === 'number' &&
      Number.isNaN(actual) &&
      Number.isNaN(expected)
    ) {
      return true;
    }
    diffs.push(
      `${formatPath(path)}: ${formatLeaf(actual)} != ${formatLeaf(expected)}`
    );
    return false;
  }
  return true;
};

const partialMatchWithDiff = (
  actual: unknown,
  expected: unknown,
  path: readonly string[],
  diffs: string[]
): boolean => {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) {
      diffs.push(`${formatPath(path)}: expected array, got ${typeof actual}`);
      return false;
    }
    let ok = true;
    const consumed = new Set<number>();
    for (const [index, expectedEntry] of expected.entries()) {
      const matchIndex = actual.findIndex((candidate, candidateIndex) => {
        if (consumed.has(candidateIndex)) {
          return false;
        }
        const probe: string[] = [];
        return partialMatchWithDiff(candidate, expectedEntry, [], probe);
      });
      if (matchIndex === -1) {
        diffs.push(
          `${formatPath([...path, `[${index}]`])}: expected array to contain ${formatLeaf(expectedEntry)}`
        );
        ok = false;
        continue;
      }
      consumed.add(matchIndex);
    }
    return ok;
  }

  if (isPlainObject(expected)) {
    if (!isPlainObject(actual)) {
      diffs.push(`${formatPath(path)}: expected object, got ${typeof actual}`);
      return false;
    }
    let ok = true;
    for (const key of Object.keys(expected)) {
      if (!(key in actual)) {
        diffs.push(`${formatPath([...path, key])}: missing in actual`);
        ok = false;
        continue;
      }
      if (
        !partialMatchWithDiff(actual[key], expected[key], [...path, key], diffs)
      ) {
        ok = false;
      }
    }
    return ok;
  }

  if (actual !== expected) {
    diffs.push(
      `${formatPath(path)}: ${formatLeaf(actual)} != ${formatLeaf(expected)}`
    );
    return false;
  }
  return true;
};

const compareExpected = (
  result: Result<unknown, Error>,
  expected: unknown
): {
  readonly diff?: readonly string[] | undefined;
  readonly match: boolean;
} => {
  if (result.isErr()) {
    return {
      diff: [
        `value: expected Result.ok(...), got Result.err(${result.error.constructor.name}: ${result.error.message})`,
      ],
      match: false,
    };
  }
  const diffs: string[] = [];
  const match = deepEqualWithDiff(result.value, expected, [], diffs);
  return { diff: match ? undefined : diffs, match };
};

const compareExpectedMatch = (
  result: Result<unknown, Error>,
  expectedMatch: unknown
): {
  readonly diff?: readonly string[] | undefined;
  readonly match: boolean;
} => {
  if (result.isErr()) {
    return {
      diff: [
        `value: expected Result.ok(...), got Result.err(${result.error.constructor.name}: ${result.error.message})`,
      ],
      match: false,
    };
  }
  const diffs: string[] = [];
  const match = partialMatchWithDiff(result.value, expectedMatch, [], diffs);
  return { diff: match ? undefined : diffs, match };
};

const compareError = (
  result: Result<unknown, Error>,
  expectedErrorName: string
): {
  readonly diff?: readonly string[] | undefined;
  readonly match: boolean;
} => {
  if (result.isOk()) {
    return {
      diff: [
        `value: expected Result.err(${expectedErrorName}), got Result.ok(${formatLeaf(result.value)})`,
      ],
      match: false,
    };
  }
  const className = result.error.constructor.name;
  if (className === expectedErrorName) {
    return { diff: undefined, match: true };
  }
  return {
    diff: [
      `value: expected Result.err(${expectedErrorName}), got Result.err(${className}: ${result.error.message})`,
    ],
    match: false,
  };
};

/**
 * The error, when the target trail refused to dry run at all.
 *
 * It says nothing about the example, and shares the `ValidationError` class
 * that error examples commonly expect.
 */
const findDryRunRefusal = (
  result: Result<unknown, Error>,
  trailId: string
): Error | undefined =>
  result.isErr() &&
  result.error instanceof ValidationError &&
  result.error.context?.['code'] === 'dry_run_unsupported' &&
  result.error.context['trailId'] === trailId
    ? result.error
    : undefined;

interface ResolvedExample {
  readonly example: StructuredTrailExample;
  readonly selection?: CurrentAppExampleSelection | undefined;
  readonly nestedInputSelection?: CurrentAppExampleSelection | undefined;
}

const findExample = (
  app: Topo,
  trailId: string,
  exampleName: string
): Result<ResolvedExample, Error> => {
  const target = app.get(trailId);
  if (target === undefined) {
    return Result.err(
      new NotFoundError(
        `Trail '${trailId}' was not found in the resolved app.`,
        { context: { trailId } }
      )
    );
  }

  const structured = deriveStructuredTrailExamples(target.examples) ?? [];
  const match = structured.find((entry) => entry.name === exampleName);
  if (match !== undefined) {
    const authored = target.examples?.find(
      (entry) => entry.name === exampleName
    );
    const authoredInput = authored?.input;
    const nestedInput = isPlainObject(authoredInput)
      ? authoredInput['input']
      : undefined;
    return Result.ok({
      example: match,
      nestedInputSelection: readCurrentAppExampleSelection(nestedInput),
      selection: readCurrentAppExampleSelection(authoredInput),
    });
  }

  const available = structured.map((entry) => entry.name);
  const listing = available.length === 0 ? '<none>' : available.join(', ');
  return Result.err(
    new NotFoundError(
      `Example '${exampleName}' not found on trail '${trailId}'. Available: ${listing}.`,
      {
        context: {
          available,
          exampleName,
          trailId,
        },
      }
    )
  );
};

const determineMode = (
  example: StructuredTrailExample
): RunExampleComparisonMode => {
  if (example.error !== undefined) {
    return 'error';
  }
  if (example.expectedMatch !== undefined) {
    return 'expectedMatch';
  }
  if (example.expected !== undefined) {
    return 'expected';
  }
  return 'none';
};

const isCurrentAppExampleInput = (input: unknown): boolean =>
  isPlainObject(input) &&
  ('rootDir' in input || 'module' in input) &&
  (!('rootDir' in input) || input['rootDir'] === '.') &&
  (!('module' in input) || input['module'] === './src/app.ts');

const rebaseCurrentAppMarker = (
  input: Record<string, unknown>,
  target: RunTargetProject,
  selection: CurrentAppExampleSelection
): Record<string, unknown> => {
  const configuredAppId =
    selection === 'configured-project' &&
    target.context.selectedExtent === 'configured-app'
      ? target.context.app.id
      : undefined;
  return {
    ...input,
    ...(configuredAppId === undefined ? {} : { app: configuredAppId }),
    ...('module' in input ? { module: target.modulePath } : {}),
    ...('rootDir' in input
      ? {
          rootDir:
            configuredAppId === undefined
              ? target.rootDir
              : target.context.projectRoot,
        }
      : {}),
  };
};

const resolveCurrentAppExampleInput = (
  input: unknown,
  target: RunTargetProject,
  selection: CurrentAppExampleSelection | undefined,
  nestedInputSelection: CurrentAppExampleSelection | undefined
): unknown => {
  if (
    selection === undefined ||
    !(isPlainObject(input) && isCurrentAppExampleInput(input))
  ) {
    return input;
  }
  const resolved = rebaseCurrentAppMarker(input, target, selection);
  return nestedInputSelection !== undefined &&
    isPlainObject(input['input']) &&
    isCurrentAppExampleInput(input['input'])
    ? {
        ...resolved,
        input: rebaseCurrentAppMarker(
          input['input'],
          target,
          nestedInputSelection
        ),
      }
    : resolved;
};

const buildComparisonEnvelope = async (
  app: Topo,
  trailId: string,
  exampleName: string,
  permit: BasePermit | undefined,
  target: RunTargetProject,
  dryRun: boolean
): Promise<Result<RunExampleComparison, Error>> => {
  const exampleResult = findExample(app, trailId, exampleName);
  if (exampleResult.isErr()) {
    return exampleResult;
  }
  const { example, nestedInputSelection, selection } = exampleResult.value;
  const mode = determineMode(example);
  const executed = await run(
    app,
    trailId,
    resolveCurrentAppExampleInput(
      example.input,
      target,
      selection,
      nestedInputSelection
    ),
    {
      ctx: {
        cwd: target.rootDir,
        ...(permit === undefined ? {} : { permit }),
      },
      ...(dryRun ? { dryRun } : {}),
    }
  );
  const refusal = findDryRunRefusal(executed, trailId);
  if (dryRun && refusal !== undefined) {
    return Result.err(refusal);
  }
  const project = operatorProjectContextOutput(target.context);
  const actual = deriveActualOutcome(executed);

  if (mode === 'error') {
    const expectedName = example.error ?? '';
    const { diff, match } = compareError(executed, expectedName);
    return Result.ok({
      actual,
      diff,
      exampleName,
      executedAppId: app.name,
      expected: { errorClassName: expectedName },
      input: example.input,
      kind: RUN_EXAMPLE_COMPARISON_KIND,
      match,
      mode,
      project,
      trailId,
    });
  }
  if (mode === 'expectedMatch') {
    const { diff, match } = compareExpectedMatch(
      executed,
      example.expectedMatch
    );
    return Result.ok({
      actual,
      diff,
      exampleName,
      executedAppId: app.name,
      expected: example.expectedMatch,
      input: example.input,
      kind: RUN_EXAMPLE_COMPARISON_KIND,
      match,
      mode,
      project,
      trailId,
    });
  }
  if (mode === 'none') {
    return Result.ok({
      actual,
      exampleName,
      executedAppId: app.name,
      expected: undefined,
      input: example.input,
      kind: RUN_EXAMPLE_COMPARISON_KIND,
      match: true,
      mode,
      project,
      trailId,
    });
  }

  const { diff, match } = compareExpected(executed, example.expected);
  return Result.ok({
    actual,
    diff,
    exampleName,
    executedAppId: app.name,
    expected: example.expected,
    input: example.input,
    kind: RUN_EXAMPLE_COMPARISON_KIND,
    match,
    mode,
    project,
    trailId,
  });
};

const runExampleTrailInputSchema = z.object({
  app: z
    .string()
    .optional()
    .describe(
      'Workspace app to resolve the trail ID against; required when the ID is exposed by more than one app'
    ),
  exampleName: z.string().describe('Name of the example to run'),
  id: z.string().describe('Trail ID whose example should run'),
  module: z.string().optional().describe('Path to the app module'),
  rootDir: z.string().optional().describe('Workspace root directory'),
});

type RunExampleTrailInput = z.output<typeof runExampleTrailInputSchema>;

export const runExampleTrail = trail('run.example', {
  args: ['id', 'exampleName'],
  description: 'Run a named example on a trail and compare actual vs expected',
  // A dry run becomes a dry run of the example's own trail.
  dryRun: true,
  examples: [
    {
      description: 'Run a named example on a target trail',
      input: buildHappyExampleInput(),
      name: 'Run named example',
    },
  ],
  implementation: async (input: RunExampleTrailInput, ctx) => {
    const target = await resolveRunTargetProject(input, input.id, {
      cwd: ctx.cwd,
    });
    if (target.isErr()) {
      return target;
    }
    return withFreshAppLease(
      target.value.modulePath,
      target.value.rootDir,
      (lease) => {
        const binding = assertConfiguredAppBinding(
          target.value.context,
          lease.app.name
        );
        if (binding.isErr()) {
          return binding;
        }
        return buildComparisonEnvelope(
          lease.app,
          input.id,
          input.exampleName,
          ctx.permit,
          target.value,
          ctx.dryRun === true
        );
      }
    );
  },
  input: runExampleTrailInputSchema,
  intent: 'write',
  output: runExampleComparisonSchema,
  permit: { scopes: ['trails:run'] },
});
