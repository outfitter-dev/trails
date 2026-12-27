/**
 * Types for topo graphs, diffing, and lock files.
 */

import type {
  CliCommandRoute,
  OverlayProvenance,
  StructuredSignalExample,
  StructuredTrailExample,
  Topo,
  TrailVersionStatus,
} from '@ontrails/core';
import { z } from 'zod';

/** Schema version that a topo graph must have to be read from a lock. */
export const TOPO_GRAPH_SCHEMA_VERSION = 4;
export const TRAIL_METADATA_HASH_VERSION = 1;
/** Schema version that a lock manifest must have to be read or written. */
export const LOCK_MANIFEST_SCHEMA_VERSION = 4;
/** Schema version of the current `trails.lock` format. */
export const TRAILS_LOCK_SCHEMA_VERSION = 5;

export type TopoGraphExample = StructuredSignalExample | StructuredTrailExample;

// ---------------------------------------------------------------------------
// JSON Schema (lightweight alias)
// ---------------------------------------------------------------------------

/** A JSON Schema object produced by zodToJsonSchema. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** A field on one entity that holds the ID of another entity. */
export interface TopoGraphEntityReference {
  readonly entity: string;
  readonly field: string;
  readonly identity: string;
}

/** Part of an input field's presentation that a trail can override. */
export type TopoGraphFieldOverrideKey =
  | 'hint'
  | 'label'
  | 'message'
  | 'options';

/**
 * An input field whose presentation a trail overrides, and which parts it
 * overrides.
 */
export interface TopoGraphFieldOverride {
  readonly field: string;
  readonly overrides: readonly TopoGraphFieldOverrideKey[];
  readonly provenance: {
    readonly source: 'trail.fields';
  };
}

/**
 * A layer attached to a trail or to the whole topo, with its input schema if it
 * has one.
 */
export interface TopoGraphLayerReference {
  readonly input?: JsonSchema | undefined;
  readonly name: string;
  readonly scope: 'topo' | 'trail';
}

/**
 * Facts about one activation source in a topo graph, such as its kind,
 * schedule, and route.
 */
export interface TopoGraphActivationSource extends Readonly<
  Record<string, unknown>
> {
  readonly cron?: string | undefined;
  readonly hasParse?: true | undefined;
  readonly hasPayloadSchema?: true | undefined;
  readonly hasVerify?: true | undefined;
  readonly id: string;
  readonly input?: unknown;
  readonly inputSchema?: JsonSchema | undefined;
  readonly kind: string;
  readonly key: string;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  readonly method?: string | undefined;
  readonly parseOutputSchema?: JsonSchema | undefined;
  readonly path?: string | undefined;
  readonly payloadSchema?: JsonSchema | undefined;
  readonly timezone?: string | undefined;
}

/**
 * One link in a topo graph from an activation source to a trail it activates.
 */
export interface TopoGraphActivationEdge extends Readonly<
  Record<string, unknown>
> {
  readonly hasWhere: boolean;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  readonly sourceId: string;
  readonly sourceKey: string;
  readonly sourceKind: string;
  readonly trailId: string;
  readonly where?: { readonly predicate: true } | undefined;
}

export interface TopoGraphActivationGraph {
  readonly edgeCount: number;
  readonly edges: readonly TopoGraphActivationEdge[];
  readonly sourceCount: number;
  readonly sourceKeys: readonly string[];
  readonly trailIds: readonly string[];
}

/**
 * An activation source declared by a trail, as listed on that trail's topo
 * graph entry.
 */
export interface TopoGraphActivationEntry {
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  readonly source: TopoGraphActivationSource;
  readonly where?: { readonly predicate: true } | undefined;
}

export interface TopoGraphPermitRequirement {
  readonly scopes: readonly string[];
}

/**
 * A detour on an earlier trail version: the error it recovers from and its
 * attempt limit.
 */
export interface TopoGraphVersionDetour {
  readonly maxAttempts: number;
  readonly on: string;
}

/**
 * An earlier version of a trail that a topo graph still describes. `composes`,
 * `detours`, and `resources` are set only when `kind` is `fork`.
 */
export interface TopoGraphVersionEntry {
  readonly exampleCount: number;
  readonly examples?: readonly StructuredTrailExample[] | undefined;
  readonly kind: 'revision' | 'fork';
  readonly input: JsonSchema;
  readonly marker: string;
  readonly output: JsonSchema;
  readonly status?: TrailVersionStatus | undefined;
  readonly composes?: readonly string[] | undefined;
  readonly detours?: readonly TopoGraphVersionDetour[] | undefined;
  readonly resources?: readonly string[] | undefined;
}

/**
 * Record of a breaking change that was accepted with `trails compile --force`.
 */
export interface TopoGraphForceEntry {
  readonly acceptedAt: string;
  readonly change: 'modified' | 'removed';
  readonly detail: string;
  readonly id: string;
  readonly kind: 'entity' | 'trail' | 'signal' | 'resource';
  readonly reason?: string | undefined;
  readonly severity: 'breaking';
  readonly source: 'trails compile --force';
}

/**
 * A trailhead in a topo graph: one surface entry that groups several trails.
 */
export interface TopoGraphTrailheadEntry {
  readonly id: string;
  readonly description: string;
  readonly memberIds: readonly string[];
  readonly memberSetHash: string;
  readonly surfaces: readonly string[];
  readonly visibility?: 'public' | 'internal' | undefined;
  readonly visibilityWideningAccepted?: true | undefined;
}

/** Where the name of a library export came from. */
export type TopoGraphLibraryExportSource =
  | 'derived'
  | 'trail-hint'
  | 'package-config';

/**
 * One function that a topo exposes as a library, with the trail it runs and its
 * schemas.
 */
export interface TopoGraphLibraryExport {
  readonly description?: string | undefined;
  readonly exportName: string;
  readonly input?: JsonSchema | undefined;
  readonly intent: 'read' | 'write' | 'destroy';
  readonly nameSource: TopoGraphLibraryExportSource;
  readonly output?: JsonSchema | undefined;
  readonly resources: readonly string[];
  readonly trailId: string;
  readonly version?: number | undefined;
}

/**
 * Why a trail is not exported from the library: a draft ID, activation sources,
 * or internal visibility.
 */
export type TopoGraphLibraryExclusionReason =
  | 'activation'
  | 'draft'
  | 'internal';

/** A trail left out of the library exports, and why. */
export interface TopoGraphLibraryExclusion {
  readonly reason: TopoGraphLibraryExclusionReason;
  readonly trailId: string;
}

/** A library export name that more than one trail resolves to. */
export interface TopoGraphLibraryCollision {
  readonly exportName: string;
  readonly trailIds: readonly string[];
}

/**
 * How a topo appears as a library: its exports, the trails left out, and any
 * name collisions.
 */
export interface TopoGraphLibraryDerived {
  readonly app: string;
  readonly collisions: readonly TopoGraphLibraryCollision[];
  readonly excluded: readonly TopoGraphLibraryExclusion[];
  readonly exports: readonly TopoGraphLibraryExport[];
}

// ---------------------------------------------------------------------------
// TopoGraph
// ---------------------------------------------------------------------------

/**
 * Namespaced fact overlays embedded on a topo graph, keyed by contribution
 * namespace. Values are overlay-owned JSON-plain facts; readers that do not
 * recognize a namespace preserve it verbatim.
 */
export type TopoGraphOverlays = Readonly<Record<string, unknown>>;

/**
 * A namespaced overlay contribution consumed by the topo graph derivers as
 * data. Each registration owns one namespace and supplies the schema its
 * derived facts must satisfy before they enter the graph.
 */
export interface TopoGraphOverlayRegistration {
  /** Unique dotted-kebab namespace, e.g. "cloudflare" or "cloudflare.workers". */
  readonly namespace: string;
  /**
   * Who authored the registration. Absent means adapter-derived. The
   * reserved `surfaces` namespace requires `'app-authored'` provenance.
   */
  readonly provenance?: OverlayProvenance | undefined;
  /** Zod schema the derived facts must satisfy before they enter the graph. */
  readonly schema: z.ZodType;
  /** Derive the namespace's facts from the topo. Must be deterministic. */
  readonly derive: (topo: Topo) => unknown;
}

/**
 * One trail, entity, signal, or resource in a topo graph, with its contract.
 * Most fields are set only for the kinds they apply to.
 */
export interface TopoGraphEntry {
  readonly id: string;
  readonly kind: 'entity' | 'trail' | 'signal' | 'resource';
  readonly surfaces: readonly string[];
  readonly allowedSurfaces?:
    | readonly ('cli' | 'http' | 'jsonRpc' | 'mcp' | 'library' | 'tui')[]
    | undefined;
  readonly cli?:
    | {
        readonly path: readonly string[];
        readonly routes?: readonly CliCommandRoute[] | undefined;
      }
    | undefined;
  readonly input?: JsonSchema | undefined;
  readonly marker?: string | undefined;
  readonly payload?: JsonSchema | undefined;
  readonly output?: JsonSchema | undefined;
  readonly version?: number | undefined;
  readonly versions?:
    | Readonly<Record<string, TopoGraphVersionEntry>>
    | undefined;
  readonly supports?: readonly number[] | undefined;
  readonly forces?: readonly TopoGraphForceEntry[] | undefined;
  readonly intent?: 'read' | 'write' | 'destroy' | undefined;
  readonly idempotent?: boolean | undefined;
  readonly access?: 'readonly' | 'readwrite' | undefined;
  readonly dryRunCapable?: boolean | undefined;
  readonly permit?: 'public' | TopoGraphPermitRequirement | undefined;
  readonly pattern?: string | undefined;
  readonly deprecated?: boolean | undefined;
  readonly replacedBy?: string | undefined;
  readonly activationSources?: readonly TopoGraphActivationEntry[] | undefined;
  readonly composes?: readonly string[] | undefined;
  readonly entities?: readonly string[] | undefined;
  readonly schema?: JsonSchema | undefined;
  readonly identity?: string | undefined;
  readonly references?: readonly TopoGraphEntityReference[] | undefined;
  readonly resources?: readonly string[] | undefined;
  readonly fires?: readonly string[] | undefined;
  readonly on?: readonly string[] | undefined;
  readonly from?: readonly string[] | undefined;
  readonly producers?: readonly string[] | undefined;
  readonly consumers?: readonly string[] | undefined;
  readonly diagnostics?: Readonly<Record<string, unknown>> | undefined;
  readonly governance?: Readonly<Record<string, unknown>> | undefined;
  readonly meta?: Readonly<Record<string, unknown>> | undefined;
  readonly fieldOverrides?: readonly TopoGraphFieldOverride[] | undefined;
  readonly layers?: readonly TopoGraphLayerReference[] | undefined;
  readonly detours?:
    | readonly { readonly on: string; readonly maxAttempts: number }[]
    | undefined;
  readonly healthcheck?: boolean | undefined;
  readonly exampleCount: number;
  readonly examples?: readonly TopoGraphExample[] | undefined;
  readonly description?: string | undefined;
}

/**
 * A serializable description of an app: its trails, entities, signals, and
 * resources, and how they connect.
 */
export interface TopoGraph {
  readonly topoGraphSchemaVersion: typeof TOPO_GRAPH_SCHEMA_VERSION;
  readonly trailMetadataHashVersion?:
    | typeof TRAIL_METADATA_HASH_VERSION
    | undefined;
  readonly activationGraph: TopoGraphActivationGraph;
  readonly activationSources: Readonly<
    Record<string, TopoGraphActivationSource>
  >;
  /**
   * Wallclock provenance for in-memory derivations only. The committed
   * `trails.lock` omits it so recompiles are byte-identical; it is always
   * excluded from the graph hash.
   */
  readonly generatedAt?: string | undefined;
  readonly entries: readonly TopoGraphEntry[];
  readonly trailheads?: readonly TopoGraphTrailheadEntry[] | undefined;
  readonly forces?: readonly TopoGraphForceEntry[] | undefined;
  readonly library?: TopoGraphLibraryDerived | undefined;
  /**
   * Namespaced fact overlays contributed by registered overlay contributions
   * (adapters). Unknown namespaces are preserved verbatim by every reader
   * (tolerant reader) and covered by the canonical graph hash.
   */
  readonly overlays?: TopoGraphOverlays | undefined;
  readonly workspace?: WorkspaceTopoMetadata | undefined;
}

/**
 * Options for `deriveTopoGraph`: the overlays to include and whether to derive
 * CLI auth shortcuts.
 */
export interface DeriveTopoGraphOptions {
  readonly cliShortcuts?: boolean | undefined;
  readonly overlays?: readonly TopoGraphOverlayRegistration[] | undefined;
}

// ---------------------------------------------------------------------------
// Lock Manifest
// ---------------------------------------------------------------------------

/** Workspace-owned trail entry serialized into a workspace topo graph. */
export const workspaceTrailEntrySchema = z
  .object({
    appName: z.string(),
    modulePath: z.string(),
    trailId: z.string(),
  })
  .strict();

/** The app and module that own one trail in a workspace. */
export type WorkspaceTrailEntry = z.infer<typeof workspaceTrailEntrySchema>;

/**
 * Workspace-wide trail-id index serialized into a workspace topo graph.
 *
 * Each key is a fully-qualified trail identifier. Each value carries the app
 * that owns it plus the app module path used by consumers that need to load
 * the owning topo without re-walking workspace manifests.
 *
 * @see TopoGraph for the artifact envelope that may carry this index.
 */
export const workspaceTrailIndexSchema = z.record(
  z.string(),
  workspaceTrailEntrySchema
);

/** Lookup from trail ID to the app and module that own it in a workspace. */
export type WorkspaceTrailIndex = z.infer<typeof workspaceTrailIndexSchema>;

/** A trail id exported by more than one app in a workspace topo graph. */
export const workspaceTrailCollisionSchema = z
  .object({
    apps: z.array(z.string()).min(2),
    owners: z.array(workspaceTrailEntrySchema).min(2),
    trailId: z.string(),
  })
  .strict();

/**
 * A trail ID that more than one app in a workspace defines, with the apps that
 * own it.
 */
export type WorkspaceTrailCollision = z.infer<
  typeof workspaceTrailCollisionSchema
>;

/** Workspace metadata serialized into a workspace-scope TopoGraph. */
export const workspaceTopoMetadataSchema = z
  .object({
    collisions: z.array(workspaceTrailCollisionSchema).optional(),
    trails: workspaceTrailIndexSchema,
  })
  .strict();

/**
 * Trail index and ID collisions stored in a topo graph that covers a whole
 * workspace.
 */
export type WorkspaceTopoMetadata = z.infer<typeof workspaceTopoMetadataSchema>;

const topoGraphForceEntrySchema = z
  .object({
    acceptedAt: z.string(),
    change: z.enum(['modified', 'removed']),
    detail: z.string(),
    id: z.string(),
    kind: z.enum(['entity', 'trail', 'signal', 'resource']),
    reason: z.string().optional(),
    severity: z.literal('breaking'),
    source: z.literal('trails compile --force'),
  })
  .strict();

/** Zod schema for a trailhead in a topo graph. */
export const topoGraphTrailheadEntrySchema = z
  .object({
    description: z.string(),
    id: z.string(),
    memberIds: z.array(z.string()),
    memberSetHash: z.string().regex(/^[0-9a-f]{64}$/),
    surfaces: z.array(z.string()),
    visibility: z.enum(['public', 'internal']).optional(),
    visibilityWideningAccepted: z.literal(true).optional(),
  })
  .strict();

const topoGraphLibraryExportSourceSchema = z.enum([
  'derived',
  'package-config',
  'trail-hint',
]);

const topoGraphLibraryExportSchema = z
  .object({
    description: z.string().optional(),
    exportName: z.string(),
    input: z.record(z.string(), z.unknown()).optional(),
    intent: z.enum(['destroy', 'read', 'write']),
    nameSource: topoGraphLibraryExportSourceSchema,
    output: z.record(z.string(), z.unknown()).optional(),
    resources: z.array(z.string()),
    trailId: z.string(),
    version: z.number().int().positive().optional(),
  })
  .strict();

const topoGraphLibraryExclusionSchema = z
  .object({
    reason: z.enum(['activation', 'draft', 'internal']),
    trailId: z.string(),
  })
  .strict();

const topoGraphLibraryCollisionSchema = z
  .object({
    exportName: z.string(),
    trailIds: z.array(z.string()),
  })
  .strict();

/**
 * Zod schema for the library section of a topo graph: exports, exclusions, and
 * collisions.
 */
export const topoGraphLibraryDerivedSchema = z
  .object({
    app: z.string(),
    collisions: z.array(topoGraphLibraryCollisionSchema),
    excluded: z.array(topoGraphLibraryExclusionSchema),
    exports: z.array(topoGraphLibraryExportSchema),
  })
  .strict();

const topoGraphEntityReferenceSchema = z
  .object({
    entity: z.string(),
    field: z.string(),
    identity: z.string(),
  })
  .strict();

const openFactBagSchema = z.record(z.string(), z.unknown());

// Validate like a record without dropping authored JSON keys during parsing.
const topoGraphEntryMetaSchema = z
  .unknown()
  .refine(z.util.isPlainObject, { abort: true })
  .overwrite((meta) => Object.fromEntries(Object.entries(meta)))
  .meta({ additionalProperties: {}, type: 'object' });

const topoGraphWhereSchema = z
  .object({
    predicate: z.literal(true),
  })
  .strict();

const topoGraphActivationSourceSchema = z
  .object({
    cron: z.string().optional(),
    hasParse: z.literal(true).optional(),
    hasPayloadSchema: z.literal(true).optional(),
    hasVerify: z.literal(true).optional(),
    id: z.string(),
    input: z.unknown().optional(),
    inputSchema: openFactBagSchema.optional(),
    key: z.string(),
    kind: z.string(),
    meta: openFactBagSchema.optional(),
    method: z.string().optional(),
    parseOutputSchema: openFactBagSchema.optional(),
    path: z.string().optional(),
    payloadSchema: openFactBagSchema.optional(),
    timezone: z.string().optional(),
  })
  .passthrough();

const topoGraphActivationEdgeSchema = z
  .object({
    hasWhere: z.boolean(),
    meta: openFactBagSchema.optional(),
    sourceId: z.string(),
    sourceKey: z.string(),
    sourceKind: z.string(),
    trailId: z.string(),
    where: topoGraphWhereSchema.optional(),
  })
  .passthrough();

const topoGraphActivationGraphSchema = z
  .object({
    edgeCount: z.number().int().nonnegative(),
    edges: z.array(topoGraphActivationEdgeSchema),
    sourceCount: z.number().int().nonnegative(),
    sourceKeys: z.array(z.string()),
    trailIds: z.array(z.string()),
  })
  .strict();

const topoGraphActivationEntrySchema = z
  .object({
    meta: openFactBagSchema.optional(),
    source: topoGraphActivationSourceSchema,
    where: topoGraphWhereSchema.optional(),
  })
  .strict();

const topoGraphCliRouteSchema = z
  .object({
    kind: z.enum(['alias', 'canonical']),
    path: z.array(z.string()),
    source: z.enum(['derived', 'surface', 'trail']),
    target: z.string(),
  })
  .strict();

const topoGraphCliSchema = z
  .object({
    path: z.array(z.string()),
    routes: z.array(topoGraphCliRouteSchema).optional(),
  })
  .strict();

const structuredTrailExampleSignalAssertionSchema = z
  .object({
    payload: z.unknown().optional(),
    payloadMatch: z.unknown().optional(),
    signalId: z.string(),
    times: z.number().optional(),
  })
  .strict();

const structuredTrailExampleSchema = z
  .object({
    description: z.string().optional(),
    error: z.string().optional(),
    expected: z.unknown().optional(),
    expectedMatch: z.unknown().optional(),
    input: z.unknown(),
    kind: z.enum(['error', 'success']),
    name: z.string(),
    provenance: z
      .object({
        source: z.enum(['trail.examples', 'trail.versions.examples']),
      })
      .strict(),
    signals: z.array(structuredTrailExampleSignalAssertionSchema).optional(),
  })
  .strict();

const structuredSignalExampleSchema = z
  .object({
    kind: z.literal('payload'),
    payload: z.unknown(),
    provenance: z
      .object({
        source: z.literal('signal.examples'),
      })
      .strict(),
  })
  .strict();

const topoGraphExampleSchema = z.union([
  structuredSignalExampleSchema,
  structuredTrailExampleSchema,
]);

const trailVersionStatusSchema = z.discriminatedUnion('state', [
  z
    .object({
      migration: z.array(z.string()).optional(),
      note: z.string().optional(),
      state: z.literal('deprecated'),
      successor: z.number().int().positive().optional(),
    })
    .passthrough(),
  z
    .object({
      reason: z.string().optional(),
      state: z.literal('archived'),
    })
    .passthrough(),
]);

const topoGraphVersionDetourSchema = z
  .object({
    maxAttempts: z.number().int().positive(),
    on: z.string(),
  })
  .strict();

const topoGraphVersionEntrySchema = z
  .object({
    composes: z.array(z.string()).optional(),
    detours: z.array(topoGraphVersionDetourSchema).optional(),
    exampleCount: z.number().int().nonnegative(),
    examples: z.array(structuredTrailExampleSchema).optional(),
    input: openFactBagSchema,
    kind: z.enum(['fork', 'revision']),
    marker: z.string(),
    output: openFactBagSchema,
    resources: z.array(z.string()).optional(),
    status: trailVersionStatusSchema.optional(),
  })
  .strict();

export const topoGraphPermitRequirementSchema = z
  .object({
    scopes: z.array(z.string()).readonly(),
  })
  .strict();

const topoGraphFieldOverrideSchema = z
  .object({
    field: z.string(),
    overrides: z.array(z.enum(['hint', 'label', 'message', 'options'])),
    provenance: z
      .object({
        source: z.literal('trail.fields'),
      })
      .strict(),
  })
  .strict();

const topoGraphLayerReferenceSchema = z
  .object({
    input: openFactBagSchema.optional(),
    name: z.string(),
    scope: z.enum(['topo', 'trail']),
  })
  .strict();

const topoGraphEntrySchema = z
  .object({
    access: z.enum(['readonly', 'readwrite']).optional(),
    activationSources: z.array(topoGraphActivationEntrySchema).optional(),
    allowedSurfaces: z
      .array(z.enum(['cli', 'http', 'jsonRpc', 'mcp', 'library', 'tui']))
      .optional(),
    cli: topoGraphCliSchema.optional(),
    composes: z.array(z.string()).optional(),
    consumers: z.array(z.string()).optional(),
    deprecated: z.boolean().optional(),
    description: z.string().optional(),
    detours: z.array(topoGraphVersionDetourSchema).optional(),
    diagnostics: openFactBagSchema.optional(),
    dryRunCapable: z.boolean().optional(),
    entities: z.array(z.string()).optional(),
    exampleCount: z.number().int().nonnegative(),
    examples: z.array(topoGraphExampleSchema).optional(),
    fieldOverrides: z.array(topoGraphFieldOverrideSchema).optional(),
    fires: z.array(z.string()).optional(),
    forces: z.array(topoGraphForceEntrySchema).optional(),
    from: z.array(z.string()).optional(),
    governance: openFactBagSchema.optional(),
    healthcheck: z.boolean().optional(),
    id: z.string(),
    idempotent: z.boolean().optional(),
    identity: z.string().optional(),
    input: openFactBagSchema.optional(),
    intent: z.enum(['destroy', 'read', 'write']).optional(),
    kind: z.enum(['entity', 'trail', 'signal', 'resource']),
    layers: z.array(topoGraphLayerReferenceSchema).optional(),
    marker: z.string().optional(),
    meta: topoGraphEntryMetaSchema.optional(),
    on: z.array(z.string()).optional(),
    output: openFactBagSchema.optional(),
    pattern: z.string().optional(),
    payload: openFactBagSchema.optional(),
    permit: z
      .union([z.literal('public'), topoGraphPermitRequirementSchema])
      .optional(),
    producers: z.array(z.string()).optional(),
    references: z.array(topoGraphEntityReferenceSchema).optional(),
    replacedBy: z.string().optional(),
    resources: z.array(z.string()).optional(),
    schema: openFactBagSchema.optional(),
    supports: z.array(z.number().int().positive()).optional(),
    surfaces: z.array(z.string()),
    version: z.number().int().positive().optional(),
    versions: z.record(z.string(), topoGraphVersionEntrySchema).optional(),
  })
  .strict()
  .overwrite((entry) =>
    entry.kind === 'trail' || entry.meta === undefined
      ? entry
      : { ...entry, meta: openFactBagSchema.parse(entry.meta) }
  );

/** Zod schema for a saved topo graph, as `trails.lock` embeds it. */
export const topoGraphSchema = z
  .object({
    activationGraph: topoGraphActivationGraphSchema,
    activationSources: z.record(z.string(), topoGraphActivationSourceSchema),
    entries: z.array(topoGraphEntrySchema),
    forces: z.array(topoGraphForceEntrySchema).optional(),
    generatedAt: z.string().optional(),
    library: topoGraphLibraryDerivedSchema.optional(),
    overlays: z.record(z.string(), z.unknown()).optional(),
    topoGraphSchemaVersion: z.literal(TOPO_GRAPH_SCHEMA_VERSION),
    trailMetadataHashVersion: z.literal(TRAIL_METADATA_HASH_VERSION).optional(),
    trailheads: z.array(topoGraphTrailheadEntrySchema).optional(),
    workspace: workspaceTopoMetadataSchema.optional(),
  })
  .strict();

/**
 * Lock v4 manifest artifact pointer.
 */
export const lockManifestArtifactSchema = z
  .object({
    path: z.string(),
    role: z.literal('topo'),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();

/** Zod schema for the entry counts in a lock. */
export const lockManifestSummarySchema = z
  .object({
    entities: z.number().int().nonnegative(),
    resources: z.number().int().nonnegative(),
    signals: z.number().int().nonnegative(),
    trails: z.number().int().nonnegative(),
  })
  .strict();

/**
 * Zod schema for a lock manifest: its scope, entry counts, and topo graph file
 * and hash.
 */
export const lockManifestSchema = z
  .object({
    artifacts: z.array(lockManifestArtifactSchema).min(1),
    scope: z.record(z.string(), z.string()),
    summary: lockManifestSummarySchema,
    version: z.literal(LOCK_MANIFEST_SCHEMA_VERSION),
  })
  .strict();

/**
 * Path and SHA-256 hash of the topo graph file that a lock manifest describes.
 */
export type LockManifestArtifact = z.infer<typeof lockManifestArtifactSchema>;
/**
 * Number of trails, entities, signals, and resources in a locked topo graph.
 */
export type LockManifestSummary = z.infer<typeof lockManifestSummarySchema>;
/**
 * Summary of a lock: its scope, its entry counts, and the hash of its topo
 * graph.
 */
export type LockManifest = z.infer<typeof lockManifestSchema>;

/**
 * Zod schema for the contents of a `trails.lock` file. It does not check that
 * the hash or counts match the topo graph.
 */
export const trailsLockSchema = z
  .object({
    scope: z.record(z.string(), z.string()),
    summary: lockManifestSummarySchema,
    topoGraph: topoGraphSchema,
    topoGraphHash: z.string().regex(/^[0-9a-f]{64}$/),
    version: z.literal(TRAILS_LOCK_SCHEMA_VERSION),
  })
  .strict();

/**
 * Contents of a `trails.lock` file: the topo graph, its hash, its scope, and
 * entry counts.
 */
export type TrailsLock = z.infer<typeof trailsLockSchema>;

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

/**
 * One change between two topo graphs, with its severity and a description of
 * each difference.
 */
export interface DiffEntry {
  readonly id: string;
  /** An `overlay` entry's `id` is the overlay's namespace. */
  readonly kind:
    | 'entity'
    | 'trail'
    | 'signal'
    | 'resource'
    | 'trailhead'
    | 'overlay';
  readonly change: 'added' | 'removed' | 'modified';
  readonly severity: 'info' | 'warning' | 'breaking';
  readonly details: readonly string[];
}

/**
 * All changes between two topo graphs, listed together and grouped by severity.
 */
export interface DiffResult {
  readonly entries: readonly DiffEntry[];
  readonly breaking: readonly DiffEntry[];
  readonly warnings: readonly DiffEntry[];
  readonly info: readonly DiffEntry[];
  readonly hasBreaking: boolean;
}

// ---------------------------------------------------------------------------
// I/O options
// ---------------------------------------------------------------------------

/** Where to write lock files. */
export interface WriteOptions {
  /** Artifact directory; use the selected app root for current locks. Defaults to ".trails/". */
  readonly dir?: string | undefined;
}

/** Where to read lock files from. */
export interface ReadOptions {
  /** Artifact directory; use the same selected app root as the current-lock write. Defaults to ".trails/". */
  readonly dir?: string | undefined;
}
