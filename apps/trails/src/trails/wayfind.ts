import { join, resolve } from 'node:path';

import {
  AmbiguousError,
  NotFoundError,
  Result,
  ValidationError,
  trail,
} from '@ontrails/core';
import type { Result as TrailResult, TrailContext } from '@ontrails/core';
import {
  deriveWorkspaceView,
  deriveTopoGraphHash,
  listWayfinderEntityRefs,
  loadWayfinderArtifacts,
  wayfinderDriftFromArtifactStatus,
  wayfinderEntityKindSchema,
  wayfinderIncludeSchema,
  wayfinderResolverSchema,
  wayfinderSourceModeSchema,
  wayfinderViewSchema,
} from '@ontrails/topography';
import type {
  WayfinderEntityKind,
  WayfinderInclude,
  WayfinderGraphSnapshot,
  WayfinderResolver,
  WayfinderView,
  WorkspaceViewApp,
} from '@ontrails/topography';
import { z } from 'zod';

import {
  assertObservableProjectApps,
  assertSelectedArtifactBinding,
  resolveOperatorAppModuleContext,
  resolveOperatorProjectContext,
} from './project-context.js';
import type {
  OperatorProjectApp,
  OperatorProjectContext,
} from './project-context.js';
import {
  operatorProjectContextOutput,
  operatorProjectContextOutputSchema,
} from './project-context-output.js';
import { enrichWayfindAmbiguousError } from '../wayfind-cli-diagnostics.js';

export { wayfindDiffTrail } from './wayfind-diff.js';

const wayfindInputSchema = z
  .object({
    adapter: z
      .string()
      .optional()
      .describe('Filter graph facts delivered through an adapter package'),
    app: z.string().optional().describe('Configured workspace app ID'),
    contract: z
      .boolean()
      .default(false)
      .describe('Render the contract view for the selected target'),
    deps: z
      .boolean()
      .default(false)
      .describe('Resolve upstream dependencies for the selected target'),
    depth: z
      .number()
      .int()
      .positive()
      .max(10)
      .default(2)
      .describe('Maximum graph traversal depth for relational views'),
    describe: z
      .boolean()
      .default(false)
      .describe('Render the describe view for the selected target'),
    entities: z.boolean().default(false).describe('Resolve entity facts'),
    errors: z.boolean().default(false).describe('Resolve trail error facts'),
    impact: z
      .boolean()
      .default(false)
      .describe('Resolve downstream impact for the selected target'),
    include: z
      .array(wayfinderIncludeSchema)
      .default([])
      .describe(
        'Attach bounded fact families to the selected result (adapters, errors, examples, surfaces, versions)'
      ),
    intent: z
      .enum(['destroy', 'read', 'write'])
      .optional()
      .describe('Filter trails by intent'),
    kind: wayfinderEntityKindSchema
      .optional()
      .describe('Disambiguate a target lookup by graph entity kind'),
    limit: z.number().int().positive().max(500).default(100),
    map: z
      .boolean()
      .default(false)
      .describe('Render the map view for the selected target'),
    module: z
      .string()
      .optional()
      .describe('Workspace-relative app module for live source reads'),
    outline: z
      .boolean()
      .default(false)
      .describe('Render the outline view for a source file target'),
    overlay: z
      .string()
      .optional()
      .describe(
        'Read a namespaced fact overlay from the saved graph (e.g. --overlay cloudflare)'
      ),
    overview: z
      .boolean()
      .default(false)
      .describe('Render the graph overview view'),
    resources: z.boolean().default(false).describe('Resolve resource facts'),
    rootDir: z.string().optional().describe('Workspace root directory'),
    signals: z.boolean().default(false).describe('Resolve signal facts'),
    source: wayfinderSourceModeSchema
      .default('locked')
      .describe('Graph source to read'),
    surfaces: z.boolean().default(false).describe('Resolve surface facts'),
    target: z
      .string()
      .optional()
      .describe(
        'Graph entity ID, versioned trail ID (<trail-id>@<version>), or source file path to inspect'
      ),
    trailheads: z
      .boolean()
      .default(false)
      .describe('Resolve surface trailhead facts'),
    trails: z.boolean().default(false).describe('Resolve trail facts'),
    view: wayfinderViewSchema
      .default('list')
      .describe('View to render for the resolved target or population'),
  })
  .strict()
  .refine((input) => !(input.deps && input.impact), {
    message: 'Provide only one relation flag: --deps or --impact.',
    path: ['deps'],
  })
  .refine((input) => input.source === 'live' || input.module === undefined, {
    message:
      '--module selects live source only. Remove --module or add --source live.',
    path: ['module'],
  })
  .refine(
    (input) => !(input.deps || input.impact) || input.target !== undefined,
    {
      message: 'Relation flags require a Wayfinder target.',
      path: ['target'],
    }
  )
  .refine(
    (input) =>
      [
        input.contract,
        input.describe,
        input.map,
        input.outline,
        input.overview,
      ].filter(Boolean).length <= 1,
    {
      message: 'Provide only one view shortcut flag.',
      path: ['view'],
    }
  )
  .refine(
    (input) =>
      ![
        input.contract,
        input.describe,
        input.map,
        input.outline,
        input.overview,
      ].some(Boolean) || input.view === 'list',
    {
      message: 'Use either --view or one view shortcut flag, not both.',
      path: ['view'],
    }
  )
  .refine(
    (input) =>
      input.target === undefined ||
      input.deps ||
      input.impact ||
      (input.adapter === undefined &&
        !input.entities &&
        !input.errors &&
        !input.trailheads &&
        input.intent === undefined &&
        !input.resources &&
        !input.signals &&
        !input.surfaces &&
        !input.trails),
    {
      message:
        'Target lookup cannot be combined with population selector flags. Use --include for bounded fact attachments.',
      path: ['target'],
    }
  )
  .refine(
    (input) =>
      input.include.length === 0 ||
      (input.source !== 'live' && !input.deps && !input.impact),
    {
      message:
        '--include attaches facts to a target or filtered population from locked artifacts; impact/deps and live-source includes are not supported yet.',
      path: ['include'],
    }
  )
  .refine(
    (input) =>
      input.overlay === undefined ||
      (input.target === undefined &&
        input.kind === undefined &&
        !input.deps &&
        !input.impact &&
        input.include.length === 0 &&
        input.adapter === undefined &&
        !input.entities &&
        !input.errors &&
        !input.trailheads &&
        input.intent === undefined &&
        !input.resources &&
        !input.signals &&
        !input.surfaces &&
        !input.trails),
    {
      message:
        'The --overlay flag reads one lock overlay and cannot be combined with targets, kind selectors, population selectors, or includes.',
      path: ['overlay'],
    }
  )
  .refine((input) => input.kind === undefined || input.target !== undefined, {
    message:
      'The --kind flag disambiguates a target lookup and requires a Wayfinder target.',
    path: ['kind'],
  })
  .refine(
    (input) =>
      input.kind === undefined ||
      (!input.outline &&
        !input.overview &&
        input.view !== 'outline' &&
        input.view !== 'overview'),
    {
      message:
        'The --kind flag disambiguates an entity lookup and cannot be combined with overview or outline views.',
      path: ['kind'],
    }
  )
  .refine((input) => input.overlay === undefined || input.source !== 'live', {
    message:
      '--overlay reads namespaced overlays from locked artifacts; live source does not carry lock overlays.',
    path: ['overlay'],
  });

const wayfindComposeInputSchema = z
  .object({
    resolver: wayfinderResolverSchema.optional(),
  })
  .strict();

const wayfindOutputSchema = z.object({
  includes: z.record(z.string(), z.unknown()).optional(),
  project: operatorProjectContextOutputSchema.optional(),
  result: z.unknown(),
  source: wayfinderSourceModeSchema,
  target: z.string().optional(),
  view: wayfinderViewSchema,
});

type WayfindOutput = z.output<typeof wayfindOutputSchema>;
type WayfindInput = z.output<typeof wayfindInputSchema> & {
  readonly graphSnapshot?: WayfinderGraphSnapshot | undefined;
  readonly configuredApp?:
    | {
        readonly id: string;
        readonly modulePath: string;
        readonly projectRoot: string;
      }
    | undefined;
  readonly resolver?: WayfinderResolver | undefined;
};
type TrailContextWithCompose = TrailContext & {
  readonly compose: NonNullable<TrailContext['compose']>;
};

const rootInput = (input: WayfindInput) =>
  input.rootDir === undefined ? {} : { rootDir: input.rootDir };

const sourceInput = (input: WayfindInput) => ({
  ...rootInput(input),
  ...(input.graphSnapshot === undefined
    ? {}
    : { graphSnapshot: input.graphSnapshot }),
});

const liveSourceError = (message: string): ValidationError =>
  new ValidationError(message);

const liveModuleInput = (
  input: WayfindInput
): {
  readonly module?: string | undefined;
  readonly rootDir?: string | undefined;
} => ({
  ...(input.module === undefined ? {} : { module: input.module }),
  ...sourceInput(input),
});

const hasLiveTypedFilter = (input: WayfindInput): boolean =>
  input.adapter !== undefined ||
  input.entities ||
  input.errors ||
  input.trailheads ||
  input.intent !== undefined ||
  input.resources ||
  input.signals ||
  input.surfaces ||
  input.trails;

const populationFilters = (
  input: WayfindInput
): {
  readonly intent?: WayfindInput['intent'];
  readonly kind?:
    | readonly (
        | 'entity'
        | 'trailhead'
        | 'resource'
        | 'signal'
        | 'surface'
        | 'trail'
      )[]
    | 'entity'
    | 'trailhead'
    | 'resource'
    | 'signal'
    | 'surface'
    | 'trail'
    | undefined;
  readonly query?: string | undefined;
  readonly surface?: readonly string[] | string | undefined;
} => {
  const kinds = [
    ...(input.entities ? ['entity' as const] : []),
    ...(input.trailheads ? ['trailhead' as const] : []),
    ...(input.resources ? ['resource' as const] : []),
    ...(input.signals ? ['signal' as const] : []),
    ...(input.surfaces ? ['surface' as const] : []),
    ...(input.trails ? ['trail' as const] : []),
  ];
  return {
    ...(input.intent === undefined ? {} : { intent: input.intent }),
    ...(kinds.length === 0
      ? {}
      : { kind: kinds.length === 1 ? kinds[0] : kinds }),
    ...(input.resolver === 'query' && input.target !== undefined
      ? { query: input.target }
      : {}),
  };
};

const targetLooksLikeFile = (target: string): boolean =>
  target.includes('/') || /\.[cm]?[jt]sx?$/.test(target);

/**
 * Whether the target means a source file. An explicit resolver decides, and a
 * `kind` always names a graph entry, whose ID may hold a slash (`@acme/db`).
 * Without either, a target that looks like a path is a file.
 */
const targetsFile = (
  input: Pick<WayfindInput, 'kind' | 'resolver' | 'target'>
): boolean =>
  input.resolver === undefined
    ? input.kind === undefined &&
      input.target !== undefined &&
      targetLooksLikeFile(input.target)
    : input.resolver === 'file';

const targetLooksLikePattern = (target: string): boolean =>
  target.includes('*') || target.includes('?');

const targetFilter = (input: WayfindInput) => {
  if (input.target === undefined) {
    return populationFilters(input);
  }
  if (input.resolver === 'pattern') {
    return { idGlob: input.target };
  }
  if (input.resolver === 'query') {
    return { query: input.target };
  }
  return {
    id: input.target,
    ...(input.kind === undefined ? {} : { kind: input.kind }),
  };
};

const includeResultKey = (include: WayfinderInclude): string => include;

const includeInput = (input: WayfindInput) => ({
  filters: targetFilter(input),
  limit: input.limit,
  ...sourceInput(input),
});

const composeInclude = (
  include: WayfinderInclude,
  input: WayfindInput,
  ctx: TrailContextWithCompose
) => {
  switch (include) {
    case 'adapters': {
      return ctx.compose('wayfind.adapters', {
        ...(input.adapter === undefined
          ? {}
          : { filters: { packageName: input.adapter } }),
        limit: input.limit,
        ...rootInput(input),
      });
    }
    case 'errors': {
      return ctx.compose('wayfind.errors', includeInput(input));
    }
    case 'examples': {
      return ctx.compose('wayfind.examples', includeInput(input));
    }
    case 'surfaces': {
      return ctx.compose('wayfind.surfaces', includeInput(input));
    }
    case 'versions': {
      return ctx.compose('wayfind.versions', includeInput(input));
    }
    default: {
      return Result.err(
        new ValidationError(`Unsupported Wayfinder include: ${include}`)
      );
    }
  }
};

const resolveIncludes = async (
  input: WayfindInput,
  ctx: TrailContextWithCompose
) => {
  if (input.include.length === 0) {
    return Result.ok();
  }
  const includes: Record<string, unknown> = {};
  for (const include of input.include) {
    const result = await composeInclude(include, input, ctx);
    if (result.isErr()) {
      return Result.err(result.error);
    }
    includes[includeResultKey(include)] = result.value;
  }
  return Result.ok(includes);
};

const envelopeFor = async (
  result: Awaited<ReturnType<TrailContextWithCompose['compose']>>,
  input: WayfindInput,
  ctx: TrailContextWithCompose,
  view: WayfinderView
): Promise<TrailResult<z.output<typeof wayfindOutputSchema>, Error>> => {
  if (result.isErr()) {
    return Result.err(result.error);
  }
  const includes = await resolveIncludes(input, ctx);
  if (includes.isErr()) {
    return Result.err(includes.error);
  }
  return Result.ok({
    ...(includes.value === undefined ? {} : { includes: includes.value }),
    result: result.value,
    source: input.source,
    ...(input.target === undefined ? {} : { target: input.target }),
    view,
  });
};

const viewFor = (input: WayfindInput): WayfinderView => {
  if (input.contract) {
    return 'contract';
  }
  if (input.describe) {
    return 'describe';
  }
  if (input.map) {
    return 'map';
  }
  if (input.outline) {
    return 'outline';
  }
  if (input.overview) {
    return 'overview';
  }
  return input.view;
};

const liveSourceInputError = (
  input: WayfindInput
): ValidationError | undefined => {
  if (input.deps || input.impact) {
    return liveSourceError(
      '`trails wayfind --source live` supports overview and ID lookup; use locked artifacts for relational graph views.'
    );
  }
  if (input.kind !== undefined) {
    return liveSourceError(
      '`trails wayfind --source live` does not support `--kind`; use locked artifacts for kind-disambiguated lookups.'
    );
  }
  if (hasLiveTypedFilter(input)) {
    return liveSourceError(
      '`trails wayfind --source live` supports overview and ID lookup; use locked artifacts for typed filters.'
    );
  }
  if (targetsFile(input)) {
    return liveSourceError(
      '`trails wayfind --source live` does not support source file targets; use locked artifacts for file outlines.'
    );
  }
  const view = viewFor(input);
  if (view === 'contract' || view === 'map' || view === 'outline') {
    return liveSourceError(
      '`trails wayfind --source live` supports overview and ID lookup; use locked artifacts for this view.'
    );
  }
  return undefined;
};

const viewLiveSource = async (
  input: WayfindInput,
  ctx: TrailContextWithCompose
) => {
  const view = viewFor(input);
  const inputError = liveSourceInputError(input);
  if (inputError !== undefined) {
    return {
      result: Result.err(inputError),
      view,
    };
  }
  return {
    result: ctx.compose('survey', {
      ...(input.configuredApp === undefined
        ? {}
        : { configuredApp: input.configuredApp }),
      ...(input.target === undefined ? {} : { id: input.target }),
      ...liveModuleInput(input),
    }),
    view:
      input.target === undefined
        ? ('overview' as const)
        : ('describe' as const),
  };
};

const viewRelation = (input: WayfindInput, ctx: TrailContextWithCompose) => {
  if (input.target === undefined || !(input.deps || input.impact)) {
    return Promise.resolve();
  }
  if (targetsFile(input) || targetLooksLikePattern(input.target)) {
    return {
      result: Result.err(
        new ValidationError('Relation flags require a graph entity target.')
      ),
      view: 'map' as const,
    };
  }
  return {
    result: ctx.compose('wayfind.impact', {
      direction: input.deps ? 'upstream' : 'downstream',
      filters: populationFilters(input),
      id: input.target,
      ...(input.kind === undefined ? {} : { kind: input.kind }),
      limit: input.limit,
      maxDepth: input.depth,
      ...sourceInput(input),
    }),
    view: 'map' as const,
  };
};

const explicitGlobError = (view: WayfinderView) => ({
  result: Result.err(
    new ValidationError(
      'Glob patterns require `trails wayfind pattern <glob>` so the selector is explicit.'
    )
  ),
  view,
});

const viewSelectorTarget = (
  input: WayfindInput,
  ctx: TrailContextWithCompose,
  resolver: WayfinderResolver,
  view: WayfinderView
) => {
  const { target } = input;
  if (target === undefined) {
    return null;
  }
  if (
    resolver !== 'file' &&
    resolver !== 'pattern' &&
    targetLooksLikePattern(target)
  ) {
    return explicitGlobError(view);
  }
  if (resolver === 'pattern') {
    return {
      result: ctx.compose('wayfind.search', {
        filters: { idGlob: target, ...populationFilters(input) },
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  if (resolver === 'query') {
    return {
      result: ctx.compose('wayfind.search', {
        filters: { query: target, ...populationFilters(input) },
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  if (resolver === 'file' && !targetLooksLikeFile(target)) {
    return {
      result: Result.err(
        new ValidationError(
          '`trails wayfind file` requires a source file path target.'
        )
      ),
      view: 'outline' as const,
    };
  }
  if (resolver === 'file') {
    return {
      result: ctx.compose('wayfind.outline', {
        all: false,
        contracts: false,
        file: target,
        review: false,
        source: false,
        ...rootInput(input),
        surfaces: false,
      }),
      view: 'outline' as const,
    };
  }
  return null;
};

const viewTarget = async (
  input: WayfindInput,
  ctx: TrailContextWithCompose
) => {
  const { target } = input;
  if (target === undefined) {
    return;
  }
  const view = viewFor(input);
  if (input.resolver === undefined && targetLooksLikePattern(target)) {
    return explicitGlobError(view);
  }
  const resolver = input.resolver ?? (targetsFile(input) ? 'file' : 'id');
  if (input.kind !== undefined && resolver !== 'id') {
    return {
      result: Result.err(
        new ValidationError(
          'The --kind flag disambiguates an exact target lookup and cannot be combined with pattern, query, or file selectors.'
        )
      ),
      view,
    };
  }
  const selectorView = viewSelectorTarget(input, ctx, resolver, view);
  if (selectorView !== null) {
    return selectorView;
  }
  if (resolver !== 'file' && view === 'outline') {
    return {
      result: Result.err(
        new ValidationError(
          'The outline view requires a source file path target. Use `trails wayfind file <file> --view outline` or pass a file-like target.'
        )
      ),
      view: 'outline' as const,
    };
  }
  if (view === 'overview') {
    return {
      result: Result.err(
        new ValidationError('The overview view does not accept a target.')
      ),
      view,
    };
  }
  if (view === 'contract') {
    return {
      result: ctx.compose('wayfind.contract', {
        id: target,
        ...(input.kind === undefined ? {} : { kind: input.kind }),
        ...sourceInput(input),
      }),
      view: 'contract' as const,
    };
  }
  if (view === 'describe' || view === 'summary') {
    return {
      result: ctx.compose('wayfind.describe', {
        id: target,
        ...(input.kind === undefined ? {} : { kind: input.kind }),
        ...sourceInput(input),
      }),
      view,
    };
  }
  if (view === 'map') {
    return {
      result: ctx.compose('wayfind.impact', {
        direction: 'both',
        filters: populationFilters(input),
        id: target,
        ...(input.kind === undefined ? {} : { kind: input.kind }),
        limit: input.limit,
        maxDepth: 1,
        ...sourceInput(input),
      }),
      view: 'map' as const,
    };
  }
  return {
    result: ctx.compose('wayfind.nearby', {
      id: target,
      ...(input.kind === undefined ? {} : { kind: input.kind }),
      ...sourceInput(input),
    }),
    view: 'summary' as const,
  };
};

const adapterSurfaceTargets = async (
  input: WayfindInput,
  ctx: TrailContextWithCompose
): Promise<TrailResult<readonly string[], Error>> => {
  if (input.adapter === undefined) {
    return Result.ok([]);
  }
  const facts = await ctx.compose('wayfind.adapters', {
    filters: { packageName: input.adapter },
    limit: input.limit,
    ...rootInput(input),
  });
  if (facts.isErr()) {
    return facts;
  }
  const { adapters } = facts.value as { adapters?: unknown };
  if (!Array.isArray(adapters)) {
    return Result.ok([]);
  }
  return Result.ok(
    [
      ...new Set(
        adapters
          .map((fact) =>
            typeof fact === 'object' && fact !== null
              ? (fact as { target?: unknown }).target
              : undefined
          )
          .filter((target): target is string => typeof target === 'string')
      ),
    ].toSorted()
  );
};

const populationFiltersWithAdapter = async (
  input: WayfindInput,
  ctx: TrailContextWithCompose
): Promise<TrailResult<ReturnType<typeof populationFilters>, Error>> => {
  const filters = populationFilters(input);
  const adapterTargets = await adapterSurfaceTargets(input, ctx);
  if (adapterTargets.isErr()) {
    return adapterTargets;
  }
  if (adapterTargets.value.length === 0) {
    return Result.ok(
      input.adapter === undefined
        ? filters
        : { ...filters, surface: '__no_adapter_target__' }
    );
  }
  return Result.ok({ ...filters, surface: adapterTargets.value });
};

const viewPopulation = async (
  input: WayfindInput,
  ctx: TrailContextWithCompose
) => {
  const filtersResult = await populationFiltersWithAdapter(input, ctx);
  if (filtersResult.isErr()) {
    return { result: filtersResult, view: 'list' as const };
  }
  const filters = filtersResult.value;
  const view = viewFor(input);
  if (view === 'overview') {
    return {
      result: ctx.compose('wayfind.overview', sourceInput(input)),
      view: 'overview' as const,
    };
  }
  if (input.resources) {
    return {
      result: ctx.compose('wayfind.resources', {
        filters,
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  if (input.entities) {
    return {
      result: ctx.compose('wayfind.entities', {
        filters,
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  if (input.signals) {
    return {
      result: ctx.compose('wayfind.signals', {
        filters,
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  if (input.surfaces) {
    return {
      result: ctx.compose('wayfind.surfaces', {
        filters,
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  if (input.trailheads) {
    return {
      result: ctx.compose('wayfind.trailheads', {
        filters,
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  if (input.errors) {
    return {
      result: ctx.compose('wayfind.errors', {
        filters,
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  if (input.trails || input.intent !== undefined) {
    return {
      result: ctx.compose('wayfind.trails', {
        filters,
        limit: input.limit,
        ...sourceInput(input),
      }),
      view: 'list' as const,
    };
  }
  return {
    result: ctx.compose('wayfind.search', {
      filters,
      limit: input.limit,
      ...sourceInput(input),
    }),
    view: 'list' as const,
  };
};

const isFileOutlineException = (input: WayfindInput): boolean =>
  input.target !== undefined &&
  targetLooksLikeFile(input.target) &&
  (input.resolver === 'file' || viewFor(input) === 'outline');

/** Whether a navigation request would read a source file, not graph facts. */
export const asksForSourceOutline = (input: unknown): boolean => {
  const parsed = wayfindInputSchema.safeParse(input);
  return (
    parsed.success &&
    (viewFor(parsed.data) === 'outline' || targetsFile(parsed.data))
  );
};

const appWayfindInput = (
  input: WayfindInput,
  app: OperatorProjectApp,
  projectRoot: string
): WayfindInput => ({
  ...input,
  app: undefined,
  ...(input.source !== 'live' || !app.configured || app.id === undefined
    ? {}
    : {
        configuredApp: {
          id: app.id,
          modulePath: app.modulePath,
          projectRoot,
        },
      }),
  module: input.source === 'live' ? app.modulePath : undefined,
  rootDir: app.rootDir,
});

const dispatchWayfind = async (
  input: WayfindInput,
  ctx: TrailContextWithCompose
): Promise<Result<WayfindOutput, Error>> => {
  if (input.source === 'live') {
    const dispatched = await viewLiveSource(input, ctx);
    if (dispatched !== undefined) {
      return await envelopeFor(
        await dispatched.result,
        input,
        ctx,
        dispatched.view
      );
    }
  }
  if (input.overlay !== undefined) {
    return await envelopeFor(
      await ctx.compose('wayfind.overlay', {
        namespace: input.overlay,
        ...sourceInput(input),
      }),
      input,
      ctx,
      'list'
    );
  }
  const dispatched =
    (await viewRelation(input, ctx)) ??
    (await (input.target === undefined
      ? viewPopulation(input, ctx)
      : viewTarget(input, ctx)));
  if (dispatched === undefined) {
    return Result.err(
      new ValidationError('Provide a Wayfinder target or population filter.')
    );
  }
  return await envelopeFor(
    await dispatched.result,
    input,
    ctx,
    dispatched.view
  );
};

const workspaceAppsForWayfind = async (
  context: Extract<OperatorProjectContext, { selectedExtent: 'workspace' }>,
  source: WayfindInput['source']
) => {
  if (source === 'live') {
    return {
      apps: context.apps,
      collisions: undefined,
      evidence: {
        configuredAppIds: context.apps.map((app) => app.id as string),
        configuredCompleteness: 'complete' as const,
        source: 'live' as const,
      },
      graphs: undefined,
      workspaceViewHash: undefined,
    };
  }
  const view = await deriveWorkspaceView({ identity: context.identity });
  const availableIds = new Set(view.content.apps.map((app) => app.id));
  return {
    apps: context.apps.filter((app) => availableIds.has(app.id as string)),
    collisions: view.content.collisions,
    evidence: view.evidence,
    graphs: view.content.apps,
    workspaceViewHash: view.workspaceViewHash,
  };
};

const captureWorkspaceGraphSnapshots = async (
  graphs: readonly WorkspaceViewApp[] | undefined,
  projectRoot: string
): Promise<Result<ReadonlyMap<string, WayfinderGraphSnapshot>, Error>> => {
  const snapshots = new Map<string, WayfinderGraphSnapshot>();
  for (const app of graphs ?? []) {
    const rootDir = resolve(projectRoot, app.root);
    let loaded;
    try {
      loaded = await loadWayfinderArtifacts({ rootDir });
    } catch (error) {
      const cause = error instanceof Error ? error : new Error(String(error));
      return Result.err(
        new ValidationError(
          `Cannot read the saved graph of app "${app.id}": ${cause.message}`,
          {
            cause,
            context: { appId: app.id },
          }
        )
      );
    }
    if (
      loaded.topoGraph === null ||
      deriveTopoGraphHash(loaded.topoGraph) !== app.topoGraphHash
    ) {
      return Result.err(
        new ValidationError(
          'Workspace Wayfinder lock changed while capturing its graph snapshot. Retry the query.',
          {
            context: {
              appId: app.id,
              reason: 'workspace-lock-generation-changed',
            },
          }
        )
      );
    }
    snapshots.set(app.id, {
      drift: wayfinderDriftFromArtifactStatus(loaded.artifactStatus),
      graph: {
        ...app.topoGraph,
        ...(loaded.topoGraph.generatedAt === undefined
          ? {}
          : { generatedAt: loaded.topoGraph.generatedAt }),
      },
      source: {
        kind: 'topoGraph',
        path: join(rootDir, 'trails.lock'),
        schemaVersion: app.topoGraph.topoGraphSchemaVersion,
      },
    });
  }
  return Result.ok(snapshots);
};

const workspaceLookupError = (
  input: WayfindInput,
  selected: Awaited<ReturnType<typeof workspaceAppsForWayfind>>,
  notFound: NotFoundError | undefined
): ValidationError | NotFoundError => {
  const lookupContext =
    input.target === undefined
      ? { overlay: input.overlay }
      : { target: input.target };
  const lookupLabel =
    input.target === undefined
      ? `overlay namespace "${input.overlay}"`
      : `target "${input.target}"`;
  if (selected.evidence.configuredCompleteness === 'partial') {
    return new ValidationError(
      `Wayfinder cannot determine whether ${lookupLabel} exists because configured app evidence is incomplete.`,
      {
        context: {
          evidence: selected.evidence,
          reason: 'workspace-incomplete',
          ...lookupContext,
        },
      }
    );
  }
  return (
    notFound ??
    new NotFoundError(
      `Wayfinder ${lookupLabel} was not found in any available configured app artifact.`,
      {
        context: {
          configuredAppIds: selected.evidence.configuredAppIds,
          ...lookupContext,
        },
      }
    )
  );
};

const executeWorkspaceWayfind = async (
  input: WayfindInput,
  context: Extract<OperatorProjectContext, { selectedExtent: 'workspace' }>,
  ctx: TrailContextWithCompose
): Promise<Result<WayfindOutput, Error>> => {
  const selected = await workspaceAppsForWayfind(context, input.source);
  const snapshots = await captureWorkspaceGraphSnapshots(
    selected.graphs,
    context.projectRoot
  );
  if (snapshots.isErr()) {
    return snapshots;
  }
  const lookup = input.target !== undefined || input.overlay !== undefined;
  const apps: { appId: string; appRoot: string; result: unknown }[] = [];
  let notFound: NotFoundError | undefined;
  let resolvedView: WayfinderView | undefined;
  for (const app of selected.apps) {
    const result = await dispatchWayfind(
      {
        ...appWayfindInput(input, app, context.projectRoot),
        graphSnapshot: snapshots.value.get(app.id as string),
      },
      ctx
    );
    if (result.isErr()) {
      if (lookup && result.error instanceof NotFoundError) {
        notFound ??= result.error;
        continue;
      }
      return result;
    }
    if (resolvedView !== undefined && resolvedView !== result.value.view) {
      return Result.err(
        new ValidationError(
          `Workspace Wayfinder apps resolved conflicting views: ${resolvedView}, ${result.value.view}.`,
          {
            context: {
              appId: app.id,
              expectedView: resolvedView,
              reason: 'workspace-view-divergence',
              resolvedView: result.value.view,
            },
          }
        )
      );
    }
    resolvedView = result.value.view;
    apps.push({
      appId: app.id as string,
      appRoot: app.root,
      result: result.value,
    });
  }
  if (apps.length === 0 && lookup) {
    return Result.err(workspaceLookupError(input, selected, notFound));
  }
  return Result.ok({
    project: operatorProjectContextOutput(context),
    result: {
      apps,
      ...(selected.collisions === undefined
        ? {}
        : { collisions: selected.collisions }),
      ...(selected.evidence === undefined
        ? {}
        : { evidence: selected.evidence }),
      ...(selected.workspaceViewHash === undefined
        ? {}
        : { workspaceViewHash: selected.workspaceViewHash }),
    },
    source: input.source,
    ...(input.target === undefined ? {} : { target: input.target }),
    view: resolvedView ?? viewFor(input),
  });
};

export const wayfindTrail = trail('wayfind.navigate', {
  args: ['target'],
  cli: {
    path: 'wayfind',
  },
  composeInput: wayfindComposeInputSchema,
  composes: [
    'survey',
    'wayfind.adapters',
    'wayfind.contract',
    'wayfind.entities',
    'wayfind.describe',
    'wayfind.errors',
    'wayfind.examples',
    'wayfind.overlay',
    'wayfind.trailheads',
    'wayfind.impact',
    'wayfind.nearby',
    'wayfind.outline',
    'wayfind.overview',
    'wayfind.resources',
    'wayfind.search',
    'wayfind.signals',
    'wayfind.surfaces',
    'wayfind.trails',
    'wayfind.versions',
  ],
  description: 'Navigate Trails graph facts by target, filters, and view',
  examples: [
    {
      input: {},
      name: 'List graph entries',
    },
    {
      input: { contract: true, target: 'wayfind.search' },
      name: 'Inspect a trail contract',
    },
    {
      input: { target: 'wayfind.search' },
      name: 'Inspect nearby graph context',
    },
    {
      input: { map: true, target: 'wayfind.search' },
      name: 'Map nearby graph context',
    },
    {
      input: { resources: true },
      name: 'List resource facts',
    },
    {
      input: { entities: true },
      name: 'List entity facts',
    },
    {
      input: { signals: true },
      name: 'List signal facts',
    },
    {
      input: { surfaces: true },
      name: 'List surface facts',
    },
    {
      input: { trailheads: true },
      name: 'List trailhead facts',
    },
    {
      input: { overview: true },
      name: 'Show graph overview',
    },
    {
      input: { overlay: 'cloudflare' },
      name: 'Read a namespaced lock overlay',
    },
    {
      input: { include: ['examples'], target: 'wayfind.search' },
      name: 'Attach examples for a target',
    },
    {
      input: { include: ['versions'], target: 'wayfind.search' },
      name: 'Attach version facts for a target',
    },
    {
      input: { kind: 'trail', target: 'wayfind.search' },
      name: 'Disambiguate target lookup by entity kind',
    },
    {
      input: { source: 'live', target: 'wayfind.search' },
      name: 'Inspect a live app entity',
    },
    {
      input: { impact: true, target: 'db.main' },
      name: 'Trace downstream graph impact',
    },
    {
      input: { deps: true, target: 'wayfind.search' },
      name: 'Inspect upstream dependencies',
    },
    {
      input: { intent: 'read', trails: true },
      name: 'List read trails',
    },
  ],
  implementation: async (input, ctx): Promise<Result<WayfindOutput, Error>> => {
    if (isFileOutlineException(input)) {
      if (input.app !== undefined) {
        return Result.err(
          new ValidationError(
            'Source-file outlines are the explicit live-source exception and do not accept --app. Remove --app or navigate saved app facts without --outline.'
          )
        );
      }
      const outlined = await dispatchWayfind(input, ctx);
      return outlined;
    }
    if (input.source === 'live') {
      const inputError = liveSourceInputError(input);
      if (inputError !== undefined) {
        return Result.err(inputError);
      }
    }
    const contextResult = await resolveOperatorProjectContext(input, {
      cwd: ctx.cwd,
    });
    if (contextResult.isErr()) {
      return contextResult;
    }
    let context = contextResult.value;
    if (input.source === 'live' && context.selectedExtent !== 'workspace') {
      const moduleContext = resolveOperatorAppModuleContext(context);
      if (moduleContext.isErr()) {
        return moduleContext;
      }
      context = moduleContext.value;
    }
    if (context.selectedExtent !== 'workspace' && input.source !== 'live') {
      const observable = await assertObservableProjectApps(context);
      if (observable.isErr()) {
        return observable;
      }
    }
    if (context.selectedExtent !== 'workspace' && input.source !== 'live') {
      const binding = await assertSelectedArtifactBinding(context);
      if (binding.isErr()) {
        return binding;
      }
    }
    const rawResult =
      context.selectedExtent === 'workspace'
        ? await executeWorkspaceWayfind(input, context, ctx)
        : await dispatchWayfind(
            appWayfindInput(input, context.app, context.projectRoot),
            ctx
          );
    const result =
      rawResult.isErr() && rawResult.error instanceof AmbiguousError
        ? Result.err(enrichWayfindAmbiguousError(rawResult.error, input))
        : rawResult;
    if (result.isErr()) {
      return result;
    }
    return context.selectedExtent === 'workspace'
      ? result
      : Result.ok({
          ...result.value,
          project: operatorProjectContextOutput(context),
        });
  },
  input: wayfindInputSchema,
  intent: 'read',
  output: wayfindOutputSchema,
  visibility: 'public',
});

const wayfindSelectorBaseInputSchema = (selectorDescription: string) =>
  z
    .object({
      app: z.string().optional().describe('Configured workspace app ID'),
      limit: z.number().int().positive().max(500).default(100),
      rootDir: z.string().optional().describe('Workspace root directory'),
      selector: z.string().min(1).describe(selectorDescription),
    })
    .strict();

const wayfindPatternInputSchema = wayfindSelectorBaseInputSchema(
  'Wayfinder ID glob pattern'
);
const wayfindQueryInputSchema = wayfindSelectorBaseInputSchema(
  'Wayfinder indexed text query'
);
const wayfindFileInputSchema = z
  .object({
    limit: z.number().int().positive().max(500).default(100),
    outline: z
      .boolean()
      .default(false)
      .describe('Render the outline view for a source file target'),
    rootDir: z.string().optional().describe('Workspace root directory'),
    selector: z.string().min(1).describe('Wayfinder source file path'),
  })
  .strict();

const selectorSourceInput = (
  input: Readonly<{
    app?: string | undefined;
    rootDir?: string | undefined;
  }>
): {
  readonly app?: string | undefined;
  readonly rootDir?: string | undefined;
} => ({
  ...(input.app === undefined ? {} : { app: input.app }),
  ...(input.rootDir === undefined ? {} : { rootDir: input.rootDir }),
});

export const wayfindPatternTrail = trail('wayfind.pattern', {
  args: ['selector'],
  cli: {
    path: 'wayfind pattern',
  },
  composes: ['wayfind.navigate'],
  description: 'Find Wayfinder graph facts by explicit ID glob pattern',
  examples: [
    {
      input: { selector: 'wayfind.*' },
      name: 'Find Wayfinder trails',
    },
  ],
  implementation: (input, ctx) =>
    ctx.compose('wayfind.navigate', {
      limit: input.limit,
      resolver: 'pattern',
      target: input.selector,
      view: 'list',
      ...selectorSourceInput(input),
    }),
  input: wayfindPatternInputSchema,
  intent: 'read',
  meta: {
    internal: true,
  },
  output: wayfindOutputSchema,
  visibility: 'internal',
});

export const wayfindQueryTrail = trail('wayfind.query', {
  args: ['selector'],
  cli: {
    path: 'wayfind query',
  },
  composes: ['wayfind.navigate'],
  description: 'Find Wayfinder graph facts by explicit text query',
  examples: [
    {
      input: { selector: 'release drift' },
      name: 'Find release drift facts',
    },
  ],
  implementation: (input, ctx) =>
    ctx.compose('wayfind.navigate', {
      limit: input.limit,
      resolver: 'query',
      target: input.selector,
      view: 'list',
      ...selectorSourceInput(input),
    }),
  input: wayfindQueryInputSchema,
  intent: 'read',
  meta: {
    internal: true,
  },
  output: wayfindOutputSchema,
  visibility: 'internal',
});

export const wayfindFileTrail = trail('wayfind.file', {
  args: ['selector'],
  cli: {
    path: 'wayfind file',
  },
  composes: ['wayfind.navigate'],
  description: 'Outline one source file through Wayfinder',
  examples: [
    {
      input: { selector: 'apps/trails/src/app.ts' },
      name: 'Outline the Trails app module',
    },
  ],
  implementation: (input, ctx) =>
    ctx.compose('wayfind.navigate', {
      limit: input.limit,
      // The file command already selects the outline view, even with --outline.
      resolver: 'file',
      target: input.selector,
      view: 'outline',
      ...selectorSourceInput(input),
    }),
  input: wayfindFileInputSchema,
  intent: 'read',
  meta: {
    internal: true,
  },
  output: wayfindOutputSchema,
  visibility: 'internal',
});

/**
 * Resolve matching entity kinds for one target ID from saved lock artifacts
 * so pre-Commander CLI diagnostics avoid inventing invalid `--kind` hints.
 */
export const resolveWayfindTargetKindsForCli = async (input: {
  readonly app?: string | undefined;
  readonly rootDir?: string | undefined;
  readonly target: string;
}): Promise<readonly WayfinderEntityKind[] | undefined> => {
  try {
    const contextResult = await resolveOperatorProjectContext(
      { app: input.app, rootDir: input.rootDir },
      { cwd: process.cwd() }
    );
    if (contextResult.isErr()) {
      return undefined;
    }
    const context = contextResult.value;
    const roots =
      context.selectedExtent === 'workspace'
        ? context.apps.map((appEntry) =>
            resolve(context.projectRoot, appEntry.root)
          )
        : [context.app.rootDir];
    const kinds = new Set<WayfinderEntityKind>();
    let loadedGraphs = 0;
    for (const rootDir of roots) {
      try {
        const loaded = await loadWayfinderArtifacts({ rootDir });
        if (loaded.topoGraph === null) {
          continue;
        }
        loadedGraphs += 1;
        for (const ref of listWayfinderEntityRefs(loaded.topoGraph)) {
          if (ref.id === input.target) {
            kinds.add(ref.kind);
          }
        }
      } catch {
        // Ignore unreadable lock files while computing best-effort CLI hints.
      }
    }
    return loadedGraphs === 0 ? undefined : [...kinds].toSorted();
  } catch {
    return undefined;
  }
};
