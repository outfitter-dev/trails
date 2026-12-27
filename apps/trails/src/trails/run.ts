/**
 * `run` trail -- Direct trail invocation by ID.
 *
 * Resolves a trail through the shared operator project context and executes it
 * through the `run()` pipeline from `@ontrails/core`. The CLI surface drives
 * this trail with `trails run <id> [--app <id>] [inline-json]`.
 *
 * Resolution order:
 *
 *  1. Resolve Config-owned project/app identity through the shared selector.
 *  2. A selected app loads only that app for execution; an absent ID receives
 *     wrong-app or collision coaching from a complete live Config-owned view.
 *     Unavailable unrelated apps leave that coaching explicitly incomplete
 *     without replacing the selected app's result.
 *  3. An unqualified workspace selection derives the complete ownership view
 *     live before choosing one owner. Missing apps fail closed and collisions
 *     return `AmbiguousError` for the CLI's optional TTY recovery.
 *  4. `module` refines the selected app entry; it never replaces the selected
 *     app identity or collection boundary.
 *
 * The trail's output keeps a typed discriminator around the heterogeneous
 * inner trail value. The value itself remains `unknown` because direct
 * invocation can target any trail in the loaded app.
 */

import { join } from 'node:path';

import {
  AmbiguousError,
  NotFoundError,
  Result,
  ValidationError,
  isPlainObject,
  run,
  trail,
} from '@ontrails/core';
import type { AnyTrail, Layer, Topo } from '@ontrails/core';
import { z } from 'zod';

import {
  RUN_TRAIL_CONTROL_KEYS,
  quotedNames,
  reservedFieldsMessage,
} from '../run-payload.js';
import { withFreshAppLease } from './operator-context.js';
import {
  assertConfiguredAppBinding,
  resolveOperatorAppModuleContext,
  resolveOperatorProjectContext,
} from './project-context.js';
import type {
  OperatorAppProjectContext,
  OperatorProjectApp,
  OperatorProjectContext,
  OperatorWorkspaceProjectContext,
} from './project-context.js';
import {
  operatorProjectContextOutput,
  operatorProjectContextOutputSchema,
} from './project-context-output.js';
import { createCurrentAppExampleInput } from './topo-support.js';

export const INNER_TRAIL_RESULT_KIND = 'inner-trail-result' as const;

export const innerTrailResultSchema = z.object({
  executedAppId: z.string(),
  kind: z.literal(INNER_TRAIL_RESULT_KIND),
  project: operatorProjectContextOutputSchema,
  trailId: z.string(),
  value: z.unknown(),
});

export type InnerTrailResult = z.infer<typeof innerTrailResultSchema>;

// ---------------------------------------------------------------------------
// Resolution outcomes
// ---------------------------------------------------------------------------

const ambiguousMessage = (
  trailId: string,
  candidates: readonly string[]
): string =>
  `Trail ID '${trailId}' exists in apps: ${candidates.join(', ')}. Re-run with --app <id>.`;

const configuredApps = (
  context: OperatorProjectContext
): readonly OperatorProjectApp[] =>
  context.selectedExtent === 'workspace'
    ? context.apps
    : context.identity.apps.map((app) => ({
        configured: true,
        id: app.id,
        lockPath: join(app.rootDir, 'trails.lock'),
        modulePath: app.entry,
        moduleSource: app.entrySource === 'explicit' ? 'config' : 'convention',
        root: app.root,
        rootDir: app.rootDir,
      }));

interface LiveOwnershipView {
  readonly owners: readonly string[];
  readonly unavailableAppIds: readonly string[];
}

const collectLiveOwners = async (
  context: OperatorProjectContext,
  trailId: string
): Promise<Result<LiveOwnershipView, Error>> => {
  const owners: string[] = [];
  const unavailableAppIds: string[] = [];
  for (const app of configuredApps(context)) {
    if (app.id === undefined) {
      return Result.err(
        new ValidationError(
          'Configured ownership discovery requires a stable app ID.',
          {
            context: {
              modulePath: app.modulePath,
              reason: 'invalid-binding',
              rootDir: app.rootDir,
            },
          }
        )
      );
    }
    const appId = app.id;
    const loaded = await withFreshAppLease(
      app.modulePath,
      app.rootDir,
      (lease) => {
        if (lease.app.name !== appId) {
          return Result.err(
            new ValidationError(
              `Configured app "${appId}" loaded topo "${lease.app.name}" while resolving trail ownership.`,
              {
                context: {
                  actualAppId: lease.app.name,
                  expectedAppId: appId,
                  modulePath: app.modulePath,
                  reason: 'invalid-binding',
                },
              }
            )
          );
        }
        if (lease.app.get(trailId) !== undefined) {
          owners.push(appId);
        }
        return Result.ok();
      }
    );
    if (loaded.isErr()) {
      if (context.selectedExtent === 'workspace') {
        return loaded;
      }
      unavailableAppIds.push(appId);
    }
  }
  return Result.ok({
    owners: owners.toSorted(),
    unavailableAppIds: unavailableAppIds.toSorted(),
  });
};

const ownerError = (
  context: OperatorProjectContext,
  trailId: string,
  owners: readonly string[]
): Error => {
  const requestedApp =
    context.selectedExtent === 'configured-app' ? context.app.id : undefined;
  const [actualOwner] = owners;
  if (
    requestedApp !== undefined &&
    owners.includes(requestedApp) &&
    context.selectedExtent === 'configured-app'
  ) {
    return new NotFoundError(
      `Trail '${trailId}' is not exposed by module '${context.app.modulePath}' selected for app '${requestedApp}', but the app's Config-owned default entry does expose it. Remove --module or select a module that exposes the trail.`,
      {
        context: {
          modulePath: context.app.modulePath,
          requestedApp,
          trailId,
        },
      }
    );
  }
  if (owners.length > 1) {
    return new AmbiguousError(ambiguousMessage(trailId, owners), {
      context: { candidates: owners, trailId },
    });
  }
  if (
    requestedApp !== undefined &&
    actualOwner !== undefined &&
    actualOwner !== requestedApp
  ) {
    return new NotFoundError(
      `Trail '${trailId}' is owned by '${actualOwner}', not '${requestedApp}'.`,
      { context: { actualOwner, requestedApp, trailId } }
    );
  }
  const appContext =
    requestedApp === undefined ? '' : ` for app '${requestedApp}'`;
  return new NotFoundError(
    `Trail '${trailId}' was not found${appContext} in any configured app under ${context.projectRoot}.`,
    {
      context: {
        ...(requestedApp === undefined ? {} : { requestedApp }),
        rootDir: context.projectRoot,
        trailId,
      },
    }
  );
};

const incompleteConfiguredOwnerError = (
  context: OperatorAppProjectContext,
  trailId: string,
  ownership: LiveOwnershipView
): Error => {
  const requestedApp = context.app.id;
  if (requestedApp !== undefined && ownership.owners.includes(requestedApp)) {
    return ownerError(context, trailId, [requestedApp]);
  }
  return new NotFoundError(
    `Trail '${trailId}' is not exposed by the selected app${requestedApp === undefined ? '' : ` '${requestedApp}'`}. Ownership coaching is incomplete because configured apps are unavailable: ${ownership.unavailableAppIds.join(', ')}.`,
    {
      context: {
        ...(requestedApp === undefined ? {} : { requestedApp }),
        rootDir: context.projectRoot,
        trailId,
        unavailableAppIds: ownership.unavailableAppIds,
      },
    }
  );
};

const selectedOwnerContext = (
  context: OperatorWorkspaceProjectContext,
  appId: string
): Result<OperatorAppProjectContext, ValidationError> => {
  const app = context.apps.find((candidate) => candidate.id === appId);
  return app === undefined
    ? Result.err(
        new ValidationError(
          `Resolved trail owner "${appId}" is not present in configured project context.`,
          { context: { appId, reason: 'invalid-binding' } }
        )
      )
    : Result.ok({
        app,
        boundaryDir: context.boundaryDir,
        identity: context.identity,
        projectRoot: context.projectRoot,
        selectedExtent: 'configured-app',
        selectionProvenance: context.selectionProvenance,
      });
};

const resolveRunContext = async (
  context: OperatorProjectContext,
  trailId: string
): Promise<Result<OperatorAppProjectContext, Error>> => {
  if (context.selectedExtent === 'standalone-app') {
    return resolveOperatorAppModuleContext(context);
  }
  if (context.selectedExtent === 'configured-app') {
    const owns = await withFreshAppLease(
      context.app.modulePath,
      context.app.rootDir,
      (lease) => {
        const binding = assertConfiguredAppBinding(context, lease.app.name);
        return binding.isErr()
          ? binding
          : Result.ok(lease.app.get(trailId) !== undefined);
      }
    );
    if (owns.isErr()) {
      return owns;
    }
    if (owns.value) {
      return Result.ok(context);
    }
  }
  const owners = await collectLiveOwners(context, trailId);
  if (owners.isErr()) {
    return owners;
  }
  if (context.selectedExtent === 'configured-app') {
    return Result.err(
      owners.value.unavailableAppIds.length === 0
        ? ownerError(context, trailId, owners.value.owners)
        : incompleteConfiguredOwnerError(context, trailId, owners.value)
    );
  }
  const [owner] = owners.value.owners;
  if (owners.value.owners.length !== 1 || owner === undefined) {
    return Result.err(ownerError(context, trailId, owners.value.owners));
  }
  return context.selectedExtent === 'workspace'
    ? selectedOwnerContext(context, owner)
    : Result.err(
        new ValidationError('Unable to resolve workspace run context.', {
          context: { reason: 'invalid-binding' },
        })
      );
};

interface RunTargetInput {
  readonly app?: string | undefined;
  readonly module?: string | undefined;
  readonly rootDir?: string | undefined;
}

interface RunTargetRuntime {
  readonly cwd?: string | undefined;
}

export interface RunTargetProject {
  readonly context: OperatorAppProjectContext;
  readonly modulePath: string;
  readonly rootDir: string;
}

/** Resolve one run target without collapsing inferred CWD into explicit root selection. */
export const resolveRunTargetProject = async (
  input: RunTargetInput,
  trailId: string,
  runtime: RunTargetRuntime
): Promise<Result<RunTargetProject, Error>> => {
  const context = await resolveOperatorProjectContext(input, runtime);
  if (context.isErr()) {
    return context;
  }
  const selected = await resolveRunContext(context.value, trailId);
  if (selected.isErr()) {
    return selected;
  }
  return Result.ok({
    context: selected.value,
    modulePath: selected.value.app.modulePath,
    rootDir: selected.value.app.rootDir,
  });
};

// ---------------------------------------------------------------------------
// Example input helpers
// ---------------------------------------------------------------------------

const buildHappyExampleInput = (): {
  readonly input: { readonly module: string; readonly rootDir: string };
  readonly id: string;
  readonly module: string;
  readonly rootDir: string;
} => {
  const isolated = createCurrentAppExampleInput();
  const configured = createCurrentAppExampleInput({
    selection: 'configured-project',
  });
  return {
    id: 'survey.brief',
    input: isolated,
    ...configured,
  };
};

const buildNotFoundExampleInput = (): {
  readonly id: string;
  readonly module: string;
  readonly rootDir: string;
} => ({
  ...createCurrentAppExampleInput({ selection: 'configured-project' }),
  id: 'does.not.exist',
});

const runTrailInputSchema = z
  .object({
    app: z
      .string()
      .optional()
      .describe(
        'Workspace app to resolve the trail ID against; required when the ID is exposed by more than one app'
      ),
    id: z.string().describe('Trail ID to invoke'),
    input: z
      .unknown()
      .optional()
      .describe(
        'Whole input for the resolved trail. Required when the trail has a field named app, id, input, module or rootDir, because this trail reads those names itself; otherwise the fields may be passed beside `id`'
      ),
    module: z.string().optional().describe('Path to the app module'),
    rootDir: z.string().optional().describe('Workspace root directory'),
  })
  .catchall(z.unknown());

type RunTrailInput = z.output<typeof runTrailInputSchema>;

const directInputEntries = (
  input: RunTrailInput
): readonly (readonly [string, unknown])[] =>
  Object.entries(input).filter(([key]) => !RUN_TRAIL_CONTROL_KEYS.has(key));

const resolveInnerTrailInput = (
  input: RunTrailInput
): Result<unknown, ValidationError> => {
  const entries = directInputEntries(input);
  if (entries.length === 0) {
    return Result.ok(input.input);
  }
  if (Object.hasOwn(input, 'input')) {
    const names = quotedNames(entries.map(([key]) => key));
    return Result.err(
      new ValidationError(
        `trails run received the "input" wrapper together with ${names}. Move every field into the wrapper: {"input":{${JSON.stringify(entries[0]?.[0])}: …}}. If the trail has a field named "input", nest it: {"input":{"input": …}}.`
      )
    );
  }
  return Result.ok(Object.fromEntries(entries));
};

/** The schema an input is first read with, without calling any of its code. */
const readingSchema = (schema: unknown): unknown => {
  if (schema instanceof z.ZodReadonly) {
    return readingSchema(schema.unwrap());
  }
  return schema instanceof z.ZodPipe ? readingSchema(schema.in) : schema;
};

const readsObject = (schema: unknown): boolean => {
  const reading = readingSchema(schema);
  return reading instanceof z.ZodObject || reading instanceof z.ZodRecord;
};

const declaresField = (schema: unknown, name: string): boolean => {
  const reading = readingSchema(schema);
  return reading instanceof z.ZodObject && Object.hasOwn(reading.shape, name);
};

/**
 * Turn a missing payload into `{}` for a trail that reads an object.
 *
 * `trails run <id>` and `trails run <id> '{}'` both arrive here without a
 * payload. Any other input, such as one with a default, keeps `undefined`. The
 * schema is only inspected, because the run itself parses the input, and a
 * default or a transform must not run twice.
 */
const completeMissingInput = (
  app: Topo,
  id: string,
  value: unknown
): unknown =>
  value === undefined && readsObject(app.get(id)?.input) ? {} : value;

const inputIssuesSchema = z.array(
  z.object({
    message: z.string(),
    path: z.array(z.union([z.string(), z.number()])),
  })
);

type InputIssue = z.output<typeof inputIssuesSchema>[number];

/** The issues that input validation recorded on its error. */
const recordedIssues = (error: Error): readonly InputIssue[] =>
  error instanceof ValidationError
    ? (inputIssuesSchema.safeParse(error.context?.['issues']).data ?? [])
    : [];

/** Reserved field names that the target needed and `trails run` kept. */
const keptFields = (
  target: AnyTrail,
  input: RunTrailInput,
  payload: unknown,
  issues: readonly InputIssue[]
): readonly string[] => {
  const fields = issues.flatMap(({ path: [field] }) =>
    typeof field === 'string' ? [field] : []
  );
  if (input.input === undefined) {
    return fields.filter((name) => RUN_TRAIL_CONTROL_KEYS.has(name));
  }
  const needsInput = isPlainObject(payload)
    ? !Object.hasOwn(payload, 'input') && fields.includes('input')
    : issues.length > 0 && declaresField(target.input, 'input');
  return needsInput ? ['input'] : [];
};

/**
 * Explain a target field that `trails run` kept for itself. Without this, the
 * target reports the field as missing although the caller passed it. The
 * fields that did reach the target keep their own issues.
 *
 * `refusal` must come from the target's input validation. Its recorded issues
 * are enough, so a default or a transform never runs a second time.
 */
const explainReservedFields = (
  target: AnyTrail | undefined,
  input: RunTrailInput,
  payload: unknown,
  refusal: Error
): Error => {
  if (target === undefined) {
    return refusal;
  }
  const issues = recordedIssues(refusal);
  const kept = keptFields(target, input, payload, issues);
  if (kept.length === 0) {
    return refusal;
  }
  // A payload that is not an object was the kept field's own value, so its
  // issues say nothing about the other fields.
  const others = isPlainObject(payload)
    ? issues.filter(({ path }) => !kept.includes(String(path[0])))
    : [];
  const message = reservedFieldsMessage(target.id, kept);
  if (others.length === 0) {
    return new ValidationError(message, { cause: refusal });
  }
  const details = others.map(({ message: text, path }) =>
    path.length === 0 ? text : `${path.join('.')}: ${text}`
  );
  return new ValidationError(`${message} Also fix: ${details.join('; ')}`, {
    cause: refusal,
    context: { issues: others },
  });
};

/** Tells whether a run got past input validation, where layers first apply. */
const createStartMarker = (): {
  readonly layer: Layer;
  readonly started: () => boolean;
} => {
  let started = false;
  return {
    layer: {
      name: 'run-start-marker',
      wrap: (_trail, implementation) => {
        started = true;
        return implementation;
      },
    },
    started: () => started,
  };
};

// ---------------------------------------------------------------------------
// Trail definition
// ---------------------------------------------------------------------------

export const runTrail = trail('run', {
  args: ['id'],
  description:
    'Resolve a trail by ID in the current app and execute it through the shared pipeline',
  // This trail changes nothing itself. A dry run becomes a dry run of the
  // resolved trail, which refuses it when it cannot support one.
  dryRun: true,
  examples: [
    {
      description:
        'Resolve and execute a trail by ID, returning the inner trail Result value',
      input: buildHappyExampleInput(),
      name: 'Run trail by ID',
    },
    {
      description: 'Reject an unknown trail ID with NotFoundError',
      error: 'NotFoundError',
      input: buildNotFoundExampleInput(),
      name: 'Reject unknown trail ID',
    },
  ],
  implementation: async (
    input: RunTrailInput,
    ctx
  ): Promise<Result<InnerTrailResult, Error>> => {
    const contextResult = await resolveOperatorProjectContext(input, {
      cwd: ctx.cwd,
    });
    if (contextResult.isErr()) {
      return contextResult;
    }
    const context = contextResult.value;
    const resolved = await resolveRunContext(context, input.id);
    if (resolved.isErr()) {
      return resolved;
    }
    const selected = resolved.value;
    const innerInput = resolveInnerTrailInput(input);
    if (innerInput.isErr()) {
      return innerInput;
    }
    return withFreshAppLease(
      selected.app.modulePath,
      selected.app.rootDir,
      async (lease) => {
        const binding = assertConfiguredAppBinding(selected, lease.app.name);
        if (binding.isErr()) {
          return binding;
        }
        const payload = completeMissingInput(
          lease.app,
          input.id,
          innerInput.value
        );
        const marker = createStartMarker();
        const result = await run(lease.app, input.id, payload, {
          ctx: {
            cwd: selected.app.rootDir,
            ...(ctx.permit === undefined ? {} : { permit: ctx.permit }),
          },
          ...(ctx.dryRun === true ? { dryRun: true } : {}),
          topoLayers: [marker.layer, ...lease.app.layers],
        });
        if (result.isErr()) {
          return marker.started()
            ? result
            : Result.err(
                explainReservedFields(
                  lease.app.get(input.id),
                  input,
                  payload,
                  result.error
                )
              );
        }
        return Result.ok({
          executedAppId: lease.app.name,
          kind: INNER_TRAIL_RESULT_KIND,
          project: operatorProjectContextOutput(selected),
          trailId: input.id,
          value: result.value,
        });
      }
    );
  },
  input: runTrailInputSchema,
  intent: 'write',
  output: innerTrailResultSchema,
  permit: { scopes: ['trails:run'] },
});
