import type {
  WardenFixClass,
  WardenFixSafety,
  WardenRule,
  WardenRuleConcern,
  WardenRuleLifecycleState,
  WardenRuleMetadata,
  WardenRuleScope,
  WardenRuleTier,
} from './types.js';

/** Every execution tier a Warden rule can declare. */
export const wardenRuleTiers = [
  'source-static',
  'project-static',
  'topo-aware',
  'drift',
  'advisory',
] as const satisfies readonly WardenRuleTier[];

/** Every scope a Warden rule can declare for where it applies. */
export const wardenRuleScopes = [
  'external',
  'extension',
  'internal',
  'repo-local',
  'temporary',
  'advisory',
] as const satisfies readonly WardenRuleScope[];

/** Every concern a Warden rule can be grouped under. */
export const wardenRuleConcerns = [
  'composition',
  'general',
  'lifecycle',
  'meta',
  'permits',
  'resources',
  'results',
  'signals',
] as const satisfies readonly WardenRuleConcern[];

/** Every lifecycle state a Warden rule can declare. */
export const wardenRuleLifecycleStates = [
  'durable',
  'temporary',
  'deprecated',
] as const satisfies readonly WardenRuleLifecycleState[];

/** Every kind of change a Warden fix can make. */
export const wardenFixClasses = [
  'export-restructure',
  'term-rewrite',
] as const satisfies readonly WardenFixClass[];

/** Every safety level a Warden fix can declare. */
export const wardenFixSafeties = [
  'review',
  'safe',
] as const satisfies readonly WardenFixSafety[];

type BuiltinWardenRuleMetadataInput = Omit<
  WardenRuleMetadata,
  'concern' | 'depth'
> &
  Partial<Pick<WardenRuleMetadata, 'concern' | 'depth'>>;

const depthByTier = {
  advisory: 'all',
  drift: 'all',
  'project-static': 'project',
  'source-static': 'source',
  'topo-aware': 'topo',
} as const satisfies Record<WardenRuleTier, WardenRuleMetadata['depth']>;

const concernByRuleName: Partial<Record<string, WardenRuleConcern>> = {
  'activation-orphan': 'signals',
  'activation-source-id-grammar': 'signals',
  'asserted-permit-beside-network-surface': 'permits',
  'captured-kernel': 'general',
  'cli-command-route-coherence': 'meta',
  'composes-declarations': 'composition',
  'context-no-surface-types': 'composition',
  'dead-internal-trail': 'composition',
  'dead-public-trail': 'composition',
  'deprecation-without-guidance': 'lifecycle',
  'draft-file-marking': 'lifecycle',
  'draft-visible-debt': 'lifecycle',
  'dry-run-direct-write': 'resources',
  'duplicate-exported-symbol': 'general',
  'duplicate-public-contract': 'meta',
  'error-mapping-completeness': 'results',
  'fires-declarations': 'signals',
  'fork-without-preserved-implementation': 'lifecycle',
  'governed-symbol-residue': 'lifecycle',
  'governed-vocabulary-permutation-watch': 'lifecycle',
  'implementation-returns-result': 'results',
  'intent-propagation': 'composition',
  'library-render-coherence': 'meta',
  'marker-schema-unsupported': 'lifecycle',
  'missing-reconcile': 'resources',
  'missing-visibility': 'composition',
  'no-destructured-compose': 'composition',
  'no-dev-permit-in-source': 'permits',
  'no-direct-implementation-call': 'composition',
  'no-legacy-cli-alias-export': 'general',
  'no-native-error-result': 'results',
  'no-redundant-result-error-wrap': 'results',
  'no-retired-cross-vocabulary': 'composition',
  'no-sync-result-assumption': 'results',
  'no-throw-in-detour-recover': 'results',
  'no-throw-in-implementation': 'results',
  'on-references-exist': 'signals',
  'orphaned-signal': 'signals',
  'pending-force': 'lifecycle',
  'permit-governance': 'permits',
  'public-output-schema': 'results',
  'read-intent-fires': 'signals',
  'resolved-import-boundary': 'composition',
  'resource-declarations': 'resources',
  'resource-exists': 'resources',
  'resource-id-grammar': 'resources',
  'resource-mock-coverage': 'resources',
  'scheduled-destroy-intent': 'lifecycle',
  'signal-graph-coaching': 'signals',
  'static-resource-accessor-preference': 'resources',
  'surface-overlay-coherence': 'meta',
  'surface-trailhead-coherence': 'meta',
  'trail-fork-coaching': 'meta',
  'trailhead-override-divergence': 'meta',
  'undeclared-dry-run-read': 'resources',
  'unmaterialized-activation-source': 'lifecycle',
  'valid-detour-contract': 'results',
  'version-gap': 'lifecycle',
  'version-pinned-compose': 'composition',
  'version-without-examples': 'lifecycle',
  'webhook-route-collision': 'composition',
};

const durableExternal = {
  lifecycle: { state: 'durable' },
  scope: 'external',
} as const;

const durableExtension = {
  lifecycle: { state: 'durable' },
  scope: 'extension',
} as const;

const durableRepoLocal = {
  lifecycle: { state: 'durable' },
  scope: 'repo-local',
} as const;

const trailContractDocs = {
  label: 'Trail Rules',
  path: 'AGENTS.md#trail-rules',
} as const;

const wardenDocs = {
  label: 'Warden',
  path: 'docs/guides/warden.md',
} as const;

const builtinWardenRuleMetadataInput = {
  'activation-orphan': {
    ...durableExternal,
    invariant:
      'Signal activation consumers reference sources with producer declarations.',
    tier: 'topo-aware',
  },
  'activation-source-id-grammar': {
    ...durableExternal,
    guidance: {
      docs: [{ label: 'Lexicon', path: 'docs/lexicon.md' }],
      relatedRules: ['activation-orphan'],
      summary:
        'Start schedule, webhook and queue ids with their kind, and name signals after the event.',
    },
    invariant:
      'Activation source ids carry the kind of a delivery mechanism, and signal ids name the event.',
    tier: 'topo-aware',
  },
  'asserted-permit-beside-network-surface': {
    ...durableExternal,
    guidance: {
      docs: [
        {
          label: 'Permits and network identity ADR',
          path: 'docs/adr/0056-permits-as-oauth-resource-server.md',
        },
      ],
      relatedRules: ['no-dev-permit-in-source', 'permit-governance'],
      summary:
        'Give the host that runs as a fixed permit its own entry file, apart from any network surface.',
    },
    invariant:
      'Asserted permits stay out of files that mount a network surface.',
    tier: 'source-static',
  },
  'captured-kernel': {
    guidance: {
      relatedRules: [
        'duplicate-exported-symbol',
        'public-internal-deep-imports',
        'resolved-import-boundary',
      ],
      steps: [
        'Review whether the public subpath should become an owned package surface, move back behind the package root, or be split into a better-owned package.',
        'If the imported capability is reusable source-code machinery, serves at least two independently owned toolchain capabilities, exposes one genuinely shared contract, and owns no verdict, migration plan, graph query, or surface rendering, consider relocating it to @ontrails/source.',
        'Otherwise, preserve the current owner or choose another doctrinal owner.',
      ],
      summary:
        'Review ownership before an internal re-exported kernel hardens into a public package seam.',
    },
    invariant:
      'Public subpath exports that re-export internal kernels receive ownership review after multiple production packages consume them.',
    lifecycle: { state: 'durable' },
    scope: 'advisory',
    tier: 'project-static',
  },
  'circular-refs': {
    ...durableExternal,
    invariant: 'Entity reference graphs must be acyclic.',
    tier: 'project-static',
  },
  'cli-command-route-coherence': {
    ...durableExternal,
    guidance: {
      docs: [
        {
          label: 'CLI command routes ADR',
          path: 'docs/adr/drafts/20260613-cli-command-routes.md',
        },
        {
          label: 'CLI credentials and app login ADR',
          path: 'docs/adr/0060-cli-credentials-and-app-login.md',
        },
      ],
      relatedRules: ['surface-overlay-coherence', 'webhook-route-collision'],
      summary:
        'Keep every CLI command route, default auth shortcut, and alias normalized into one trail contract; opt out of default login/logout shortcuts via `surfaceOverlay({ cliShortcuts: false })` or rename colliding commands.',
    },
    invariant:
      'CLI command routes and aliases resolve to one coherent trail contract.',
    tier: 'topo-aware',
  },
  'composes-declarations': {
    ...durableExternal,
    invariant: 'Declared composes stay aligned with ctx.compose() usage.',
    tier: 'source-static',
  },
  'context-no-surface-types': {
    ...durableExternal,
    invariant: 'Trail logic stays surface-agnostic.',
    tier: 'source-static',
  },
  'dead-internal-trail': {
    ...durableExternal,
    invariant: 'Internal trails should be reachable through declared composes.',
    tier: 'project-static',
  },
  'dead-public-trail': {
    ...durableExternal,
    guidance: {
      relatedRules: ['dead-internal-trail', 'duplicate-public-contract'],
      summary:
        'Anchor exported public trails in a topo, composition edge, or activation source.',
    },
    invariant:
      'Exported public trails are anchored in configured app topos, composition, or activation.',
    tier: 'project-static',
  },
  'deprecation-without-guidance': {
    ...durableExternal,
    invariant:
      'Deprecated trail version entries carry successor, migration, or note guidance.',
    tier: 'topo-aware',
  },
  'draft-file-marking': {
    ...durableExternal,
    invariant: 'Draft-authored state is visibly marked in filenames.',
    tier: 'source-static',
  },
  'draft-visible-debt': {
    ...durableExternal,
    invariant: 'Draft-authored IDs remain visible debt.',
    tier: 'source-static',
  },
  'dry-run-direct-write': {
    ...durableExternal,
    guidance: {
      docs: [trailContractDocs],
      relatedRules: ['undeclared-dry-run-read', 'resource-declarations'],
      steps: [
        'Move the write behind a resource that defines dryRun.',
        'If the trail checks ctx.dryRun itself, declare dryRun: true on it.',
        'If the trail cannot dry run, declare dryRun: false on it.',
      ],
      summary:
        'Keep every change a trail makes behind its resources when its dry run comes from them.',
    },
    invariant:
      'Trails whose dry run comes from their resources make no change around those resources.',
    tier: 'topo-aware',
  },
  'duplicate-exported-symbol': {
    ...durableRepoLocal,
    guidance: {
      docs: [
        {
          label: 'Package ownership',
          path: 'docs/contributing/package-ownership.md',
        },
      ],
      relatedRules: [
        'resolved-import-boundary',
        'public-internal-deep-imports',
      ],
      summary:
        'Keep exported symbol ownership from drifting across first-party packages.',
    },
    invariant:
      'First-party packages should not define the same exported symbol name in parallel.',
    tier: 'project-static',
  },
  'duplicate-public-contract': {
    ...durableExternal,
    guidance: {
      docs: [
        {
          label: 'Surface accommodations',
          path: 'docs/concepts/surface-accommodations.md',
        },
      ],
      relatedRules: ['cli-command-route-coherence', 'trail-fork-coaching'],
      summary:
        'Keep duplicate public contract facts from drifting into separate capabilities.',
    },
    invariant:
      'Public surface trails should not expose duplicate normalized contract facts.',
    tier: 'topo-aware',
  },
  'entity-exists': {
    ...durableExternal,
    invariant: 'Declared entity references resolve to known entities.',
    tier: 'project-static',
  },
  'error-mapping-completeness': {
    ...durableExtension,
    invariant: 'Registered surface error mappers cover every error category.',
    tier: 'source-static',
  },
  'example-valid': {
    ...durableExternal,
    guidance: {
      docs: [{ label: 'Entity', path: 'docs/lexicon.md#entity' }],
      steps: [
        'Update the entity example or schema so the example matches the schema.',
        'Run Warden to verify the affected entity examples.',
      ],
      summary: 'Keep entity examples synchronized with their authored schemas.',
    },
    invariant: 'Entity examples remain valid against their authored schema.',
    tier: 'source-static',
  },
  'fires-declarations': {
    ...durableExternal,
    invariant: 'Declared fires stay aligned with signal firing usage.',
    tier: 'source-static',
  },
  'fork-without-preserved-implementation': {
    ...durableExternal,
    invariant: 'Fork version entries preserve their historical implementation.',
    tier: 'source-static',
  },
  'governed-symbol-residue': {
    ...durableExternal,
    fix: { class: 'term-rewrite', safety: 'safe' },
    guidance: {
      docs: [
        {
          label: 'Vocabulary transition workflow',
          path: 'docs/contributing/v1-vocabulary-transition-workflow.md',
        },
      ],
      steps: [
        'Run the governed transition through Regrade so committed history proves the primary migration.',
        'Use manual edits only for review or cleanup after Regrade exhausts the safe slice.',
        'Keep the transition registry and committed history evidence aligned.',
      ],
      summary:
        'Require committed Regrade evidence before completing a governed vocabulary migration.',
    },
    invariant:
      'Governed vocabulary transitions carry committed Regrade provenance and do not leave or reintroduce retired identifiers.',
    tier: 'source-static',
  },
  'governed-vocabulary-permutation-watch': {
    guidance: {
      docs: [
        {
          label: 'Vocabulary transition workflow',
          path: 'docs/contributing/v1-vocabulary-transition-workflow.md',
        },
      ],
      steps: [
        'Add the unknown form to the governed vocabulary plan and run an incremental Regrade plan.',
        'If the form is intentionally unrelated or preserved, classify it so later history suppresses the advisory.',
      ],
      summary:
        'Classify unknown governed-stem permutations recorded by committed Regrade history.',
    },
    invariant:
      'Committed Regrade history keeps unknown governed-stem permutations visible until they are classified.',
    lifecycle: { state: 'durable' },
    scope: 'advisory',
    tier: 'project-static',
  },
  'implementation-returns-result': {
    ...durableExternal,
    invariant: 'Implementations return Result values.',
    tier: 'source-static',
  },
  'incomplete-accessor-for-standard-op': {
    ...durableExternal,
    invariant: 'Standard CRUD operations expose the expected accessor shape.',
    tier: 'topo-aware',
  },
  'incomplete-crud': {
    ...durableExternal,
    invariant: 'Versioned CRUD entities expose complete operation coverage.',
    tier: 'project-static',
  },
  'intent-propagation': {
    ...durableExternal,
    invariant: 'Composite trail intent cannot be safer than composed trails.',
    tier: 'project-static',
  },
  'layer-field-name-drift': {
    ...durableExternal,
    invariant:
      'Layer input field reserved names are shared across surface renderings.',
    tier: 'source-static',
  },
  'library-render-coherence': {
    ...durableExternal,
    guidance: {
      docs: [
        {
          label: 'Library Surface ADR',
          path: 'docs/adr/drafts/20260612-library-surface-and-compiler.md',
        },
      ],
      relatedRules: [
        'cli-command-route-coherence',
        'surface-trailhead-coherence',
      ],
      steps: [
        'Rename one source trail or add an explicit library export override before generating a package.',
        'Keep serialized derived library exports attached to existing trail IDs.',
        'Run the generated-package smoke after repairing rendering drift.',
      ],
      summary:
        'Keep resolved derived library exports collision-free and attached to one trail contract.',
    },
    invariant:
      'Resolved derived library exports are collision-free and target existing trails.',
    tier: 'topo-aware',
  },
  'marker-schema-unsupported': {
    ...durableExternal,
    invariant:
      'Versioned schemas stay inside the supported marker derivation subset.',
    tier: 'source-static',
  },
  'missing-reconcile': {
    ...durableExternal,
    invariant: 'Versioned CRUD store tables provide reconcile coverage.',
    tier: 'project-static',
  },
  'missing-visibility': {
    ...durableExternal,
    invariant: 'Composition-only trails declare internal visibility.',
    tier: 'project-static',
  },
  'no-destructured-compose': {
    ...durableExternal,
    invariant:
      'Trail implementations compose through ctx.compose() directly instead of destructuring compose from the context.',
    tier: 'source-static',
  },
  'no-dev-permit-in-source': {
    ...durableExternal,
    invariant:
      'The `--dev-permit` CLI flag string never appears in committed source.',
    tier: 'source-static',
  },
  'no-direct-implementation-call': {
    ...durableExternal,
    invariant: 'Application code composes trails through ctx.compose().',
    tier: 'source-static',
  },
  'no-legacy-cli-alias-export': {
    fix: { class: 'export-restructure', safety: 'review' },
    invariant:
      'Legacy app-module CLI alias exports (cliAliases, trailsCliAliases) removed in the TRL-1207 surfaces-overlay cutover do not reappear in committed source.',
    lifecycle: {
      retireWhen:
        'TRL-1207 surfaces-overlay migration window closes and supported apps have moved CLI bindings into surfaceOverlay entries in their trailsOverlays exports.',
      state: 'temporary',
    },
    scope: 'external',
    tier: 'source-static',
  },
  'no-legacy-layer-imports': {
    fix: { class: 'term-rewrite', safety: 'review' },
    invariant:
      'Legacy layer exports removed across TRL-475/TRL-476 (authLayer, autoIterateLayer, dateShortcutsLayer) do not reappear in committed source.',
    lifecycle: {
      retireWhen:
        'Layer Evolution legacy layer migration window closes (one minor release after the legacy exports are removed).',
      state: 'temporary',
    },
    scope: 'external',
    tier: 'source-static',
  },
  'no-native-error-result': {
    ...durableExternal,
    invariant: 'Result error boundaries carry specific TrailsError subclasses.',
    tier: 'source-static',
  },
  'no-redundant-result-error-wrap': {
    ...durableExternal,
    invariant:
      'Result error pass-throughs preserve the original Result boundary.',
    tier: 'source-static',
  },
  'no-retired-cross-vocabulary': {
    fix: { class: 'term-rewrite', safety: 'safe' },
    invariant:
      'Retired cross composition vocabulary does not remain in downstream source after the beta.19 compose cutover.',
    lifecycle: {
      retireWhen:
        'Downstream beta.19 cross-to-compose migration window closes and supported apps have adopted compose vocabulary.',
      state: 'temporary',
    },
    scope: 'external',
    tier: 'source-static',
  },
  'no-sync-result-assumption': {
    ...durableExternal,
    invariant:
      'Result accessors are not used before async results are awaited.',
    tier: 'source-static',
  },
  'no-throw-in-detour-recover': {
    ...durableExternal,
    invariant: 'Detour recovery returns Result instead of throwing.',
    tier: 'source-static',
  },
  'no-throw-in-implementation': {
    ...durableExternal,
    guidance: {
      docs: [trailContractDocs],
      relatedRules: ['implementation-returns-result', 'no-native-error-result'],
      steps: [
        'Return Result.err() with the most specific TrailsError subclass available.',
        'Use detours for recoverable runtime strategies instead of throwing inside the implementation.',
      ],
      summary:
        'Convert thrown failures in implementations into explicit Result.err() outcomes.',
    },
    invariant: 'Implementations return Result.err() instead of throwing.',
    tier: 'source-static',
  },
  'no-top-level-surface': {
    ...durableExternal,
    guidance: {
      docs: [{ label: 'Architecture', path: 'docs/concepts/architecture.md' }],
      relatedRules: ['context-no-surface-types'],
      steps: [
        'Keep the topo-export module focused on exporting `topo(...)` as `default`, `graph`, or `app`.',
        'Move `surface(...)`, `connectStdio(...)`, server start, or `.listen(...)` calls into a separate entry or bin module.',
      ],
      summary:
        'Keep topo entry modules side-effect-free for survey, guide, compile, and lock generation.',
    },
    invariant: 'Topo export modules do not open surfaces at module top level.',
    tier: 'source-static',
  },
  'on-references-exist': {
    ...durableExternal,
    invariant: 'Trail on: declarations resolve to known signals.',
    tier: 'project-static',
  },
  'orphaned-signal': {
    ...durableExternal,
    invariant:
      'Derived store signals are consumed by matching trail on: consumers.',
    tier: 'project-static',
  },
  'owner-render-parity': {
    invariant: 'Framework renderings stay aligned with owner exports.',
    lifecycle: { state: 'durable' },
    scope: 'internal',
    tier: 'source-static',
  },
  'pending-force': {
    ...durableExternal,
    invariant:
      'Forced topo break audit events do not remain pending indefinitely.',
    tier: 'topo-aware',
  },
  'permit-governance': {
    ...durableExternal,
    guidance: {
      docs: [
        trailContractDocs,
        { label: 'Permits', path: 'packages/permits/README.md' },
      ],
      steps: [
        'Declare the permit required for the destructive trail.',
        'Declare every scope required by reachable composed trails on the parent, including through public or undeclared intermediate trails.',
        'If the write is intentionally development-only, keep the dev permit out of committed runtime source.',
      ],
      summary:
        'Keep destructive trails protected and composing trails explicit about required scopes.',
    },
    invariant:
      'Trails declare permit requirements for destructive intent and reachable composition.',
    tier: 'topo-aware',
  },
  'prefer-schema-inference': {
    guidance: {
      docs: [trailContractDocs],
      steps: [
        'Remove field overrides that only repeat labels or enum options already inferable from the schema.',
        'Keep field metadata only when it adds meaning the schema cannot derive.',
      ],
      summary:
        'Let schemas remain the owner for field metadata unless an override adds new information.',
    },
    invariant: 'Trail schemas should be inferred unless overrides add meaning.',
    lifecycle: { state: 'durable' },
    scope: 'advisory',
    tier: 'source-static',
  },
  'public-export-example-coverage': {
    ...durableRepoLocal,
    invariant:
      'Public API barrel exports carry leading @example TSDoc coverage.',
    tier: 'source-static',
  },
  'public-internal-deep-imports': {
    invariant: 'Cross-package imports stay on package-owned public exports.',
    lifecycle: { state: 'durable' },
    scope: 'internal',
    tier: 'project-static',
  },
  'public-output-schema': {
    ...durableExternal,
    guidance: {
      docs: [trailContractDocs, wardenDocs],
      relatedRules: ['public-union-output-discriminants'],
      steps: [
        'Add an explicit output schema to public trails that can be rendered onto MCP or HTTP surfaces.',
        'If the trail is composition-only, mark it visibility: "internal" instead of exposing it by default.',
      ],
      summary:
        'Make public surface result contracts explicit before MCP/HTTP rendering.',
    },
    invariant: 'Public MCP/HTTP surface trails declare output schemas.',
    tier: 'topo-aware',
  },
  'public-union-output-discriminants': {
    ...durableExternal,
    invariant: 'Public output object unions expose branch discriminants.',
    tier: 'topo-aware',
  },
  'read-intent-fires': {
    ...durableExternal,
    invariant: 'Read trails should not declare signal fires side effects.',
    tier: 'source-static',
  },
  'reference-exists': {
    ...durableExternal,
    invariant: 'Reference declarations resolve to known entities.',
    tier: 'project-static',
  },
  'resolved-import-boundary': {
    ...durableExternal,
    invariant: 'Cross-package imports resolve through public export maps.',
    tier: 'project-static',
  },
  'resource-declarations': {
    ...durableExternal,
    guidance: {
      docs: [trailContractDocs],
      relatedRules: ['resource-exists'],
      steps: [
        'Declare each external dependency in the trail resources array.',
        'Access statically known resources through the resource definition helper rather than constructing dependencies inline.',
      ],
      summary:
        'Keep infrastructure dependencies declared on the trail contract.',
    },
    invariant: 'Resource usage is declared on the trail contract.',
    tier: 'source-static',
  },
  'resource-exists': {
    ...durableExternal,
    guidance: {
      docs: [trailContractDocs, wardenDocs],
      relatedRules: ['resource-declarations'],
      steps: [
        'Define the referenced resource in project source or import the existing resource definition.',
        'When a resource is testable, include a mock factory so contract tests can run without real infrastructure.',
      ],
      summary:
        'Make declared resources resolve to authored resource definitions.',
    },
    invariant: 'Declared resources resolve to known resource definitions.',
    tier: 'project-static',
  },
  'resource-id-grammar': {
    ...durableExternal,
    invariant: 'Resource identifiers stay out of the scope separator grammar.',
    tier: 'source-static',
  },
  'resource-mock-coverage': {
    ...durableExternal,
    guidance: {
      docs: [trailContractDocs],
      relatedRules: ['resource-declarations', 'resource-exists'],
      steps: [
        'Add a mock() factory so testAll(app) can provision the resource without production configuration.',
        'If the resource genuinely cannot be mocked, declare unmockable: { reason } to record that intent.',
      ],
      summary:
        'Make each resource declare a test mock or an explicit unmockable reason.',
    },
    invariant:
      'Resource definitions declare a mock factory or an explicit unmockable reason.',
    tier: 'source-static',
  },
  'scheduled-destroy-intent': {
    ...durableExternal,
    invariant:
      'Schedule-activated destroy trails make unattended destructive work visible for review.',
    tier: 'topo-aware',
  },
  'shape-clone': {
    ...durableRepoLocal,
    guidance: {
      docs: [
        {
          label: 'Package ownership',
          path: 'docs/contributing/package-ownership.md',
        },
      ],
      relatedRules: ['duplicate-exported-symbol', 'owner-render-parity'],
      summary:
        'Keep one owner for each object shape that several published packages export.',
    },
    invariant:
      'Published packages should not export the same object shape under different names.',
    tier: 'project-static',
  },
  'signal-graph-coaching': {
    ...durableExternal,
    invariant:
      'Typed signal contracts either declare a producer or participate in reactive consumption.',
    tier: 'topo-aware',
  },
  'static-resource-accessor-preference': {
    ...durableExternal,
    guidance: {
      docs: [trailContractDocs],
      relatedRules: ['resource-declarations', 'resource-exists'],
      steps: [
        'Replace ctx.resource(db) or ctx.resource("id") with db.from(ctx) when the resource definition is statically in scope.',
        'Move external client construction behind resource() and declare that resource on the trail contract.',
        'Keep ctx.resource(...) for dynamic IDs, generic framework code, or cases where the definition is not statically available.',
      ],
      summary:
        'Use statically scoped resource helpers when the resource definition is already available.',
    },
    invariant:
      'Trail logic should prefer static resource helpers over dynamic accessors.',
    scope: 'advisory',
    tier: 'source-static',
  },
  'surface-overlay-coherence': {
    ...durableExternal,
    guidance: {
      relatedRules: [
        'cli-command-route-coherence',
        'surface-trailhead-coherence',
      ],
      steps: [
        'Point every binding selector at an existing trail id or dotted trail-id glob.',
        'Narrow overlapping grouped bindings so each trail has one grouped owner per surface.',
        'Rename bindings that shadow canonical CLI command paths or derived MCP tool names.',
      ],
      summary:
        'Keep surface overlay bindings pointed at real trails without shadowing canonical surface entries.',
    },
    invariant:
      'Surface overlay bindings resolve to real trails without group overlap or canonical-entry shadowing.',
    tier: 'topo-aware',
  },
  'surface-trailhead-coherence': {
    ...durableExternal,
    guidance: {
      docs: [
        {
          label: 'Trailheads ADR',
          path: 'docs/adr/drafts/20260603-surface-trailheads-shape-dense-topos.md',
        },
      ],
      steps: [
        'Keep trailhead selectors as explicit string literals or literal arrays when possible.',
        'Ensure each public trail belongs to one trailhead owner.',
        'Record explicit visibility-widening acceptance and stable-description metadata when a trailhead intentionally widens visibility.',
      ],
      summary:
        'Keep trailhead maps reviewable before they reach MCP rendering.',
    },
    invariant:
      'Trailhead maps avoid selector overlap, hidden visibility widening, and drift-prone dynamic selectors.',
    tier: 'source-static',
  },
  'trail-fork-coaching': {
    ...durableExternal,
    guidance: {
      docs: [
        {
          label: 'ADR-0050 Surface Accommodations',
          path: 'docs/adr/0050-surface-accommodations-preserve-trail-identity.md',
        },
        {
          label: 'Surface Accommodations',
          path: 'docs/concepts/surface-accommodations.md',
        },
      ],
      relatedRules: [
        'surface-trailhead-coherence',
        'cli-command-route-coherence',
      ],
      steps: [
        'Check the semantic fork boundary: intent, permits, outputs, errors, lifecycle, and side effects.',
        'Check the structural fork boundary: selected trail identity stays visible instead of hiding behind action vocabulary.',
        'Split real capability forks into distinct trails or a composing trail.',
        'Use a trailhead only when one surface entry needs to group multiple trails while preserving selected member identity.',
      ],
      summary:
        'Keep surface accommodations from hiding several capabilities behind one branching trail input.',
    },
    invariant:
      'Trails avoid hiding distinct capabilities behind branching action or operation inputs.',
    scope: 'advisory',
    tier: 'source-static',
  },
  'trailhead-override-divergence': {
    ...durableExternal,
    guidance: {
      docs: [
        {
          label: 'Surface Accommodations',
          path: 'docs/concepts/surface-accommodations.md',
        },
      ],
      relatedRules: [
        'surface-overlay-coherence',
        'surface-trailhead-coherence',
      ],
      steps: [
        'Author the grouped entry as an mcp list binding in surfaceOverlay({ mcp }) so the lock carries the default.',
        'Keep the call-site trailhead map aligned with the authored binding names and member selectors, or rename one side to make the intentional divergence explicit.',
      ],
      summary:
        'Keep call-site MCP trailhead overrides aligned with the authored overlay default.',
    },
    invariant:
      'Call-site MCP trailhead maps stay aligned with authored surfaces overlay mcp bindings.',
    tier: 'project-static',
  },
  'undeclared-dry-run-read': {
    ...durableExternal,
    guidance: {
      docs: [trailContractDocs],
      relatedRules: ['dry-run-direct-write', 'resource-declarations'],
      steps: [
        'If the trail handles dry run itself, declare dryRun: true on it.',
        'Otherwise move its writes behind resources that define dryRun and drop the ctx.dryRun read.',
      ],
      summary:
        'Read ctx.dryRun only in a trail that declares or derives dry-run support.',
    },
    invariant: 'Only trails that support dry run read ctx.dryRun.',
    tier: 'topo-aware',
  },
  'unmaterialized-activation-source': {
    ...durableExternal,
    guidance: {
      docs: [{ label: 'Deploy guide', path: 'packages/deploy/README.md' }],
      summary:
        "Declare only activation sources that the app's deploy provider can run.",
    },
    invariant:
      "Activation sources can run on the app's deploy provider before runtime delivery is assumed.",
    tier: 'topo-aware',
  },
  'unreachable-detour-shadowing': {
    ...durableExternal,
    invariant: 'Specific detours are not shadowed by earlier broader detours.',
    tier: 'source-static',
  },
  'valid-describe-refs': {
    invariant: 'Describe references point at known Trails concepts.',
    lifecycle: { state: 'durable' },
    scope: 'advisory',
    tier: 'project-static',
  },
  'valid-detour-contract': {
    ...durableExternal,
    invariant:
      'Runtime detour contracts use error constructors and recover functions.',
    tier: 'topo-aware',
  },
  'version-gap': {
    ...durableExternal,
    invariant:
      'Trail version coverage remains contiguous through the current version.',
    tier: 'topo-aware',
  },
  'version-pinned-compose': {
    ...durableExternal,
    invariant:
      'Version-pinned ctx.compose() calls stay visible migration debt.',
    tier: 'source-static',
  },
  'version-without-examples': {
    ...durableExternal,
    invariant: 'Live historical version entries include examples.',
    tier: 'topo-aware',
  },
  'warden-export-symmetry': {
    ...durableRepoLocal,
    invariant: 'The Warden package exports trail wrappers, not raw rules.',
    tier: 'source-static',
  },
  'warden-rules-use-ast': {
    ...durableRepoLocal,
    invariant:
      'Warden source rules use AST helpers instead of ad hoc parsing or raw node-field casts.',
    tier: 'source-static',
  },
  'webhook-route-collision': {
    ...durableExternal,
    invariant:
      'Webhook routes do not collide with each other or direct HTTP trail routes.',
    tier: 'topo-aware',
  },
  'workspace-lock-ownership': {
    ...durableExternal,
    guidance: {
      docs: [
        {
          label: 'TopoGraph Artifact Family Migration',
          path: 'docs/migration/topograph-artifact-family.md',
        },
      ],
      steps: [
        'Declare the lock-owning app root in workspace.apps when the artifact belongs to a runnable app.',
        'Otherwise remove or relocate stale lock evidence; do not use the artifact to infer app identity.',
        'Remove workspace-root aggregate locks from configured workspaces.',
      ],
      summary:
        'Warn on nested locks outside configured app ownership and reject workspace-root aggregate locks.',
    },
    invariant:
      'Nested locks outside configured app ownership warn, while workspace-root aggregate locks error.',
    tier: 'project-static',
  },
} as const satisfies Record<string, BuiltinWardenRuleMetadataInput>;

/** Name of a rule that ships with Warden. */
export type BuiltinWardenRuleName = keyof typeof builtinWardenRuleMetadataInput;

const withRuleDefaults = (
  name: string,
  metadata: BuiltinWardenRuleMetadataInput
): WardenRuleMetadata => ({
  concern: concernByRuleName[name] ?? 'general',
  depth: metadata.scope === 'advisory' ? 'all' : depthByTier[metadata.tier],
  ...metadata,
});

/** Metadata for each built-in Warden rule, keyed by rule name. */
export const builtinWardenRuleMetadata = Object.fromEntries(
  Object.entries(builtinWardenRuleMetadataInput).map(([name, metadata]) => [
    name,
    withRuleDefaults(name, metadata),
  ])
) as Readonly<Record<BuiltinWardenRuleName, WardenRuleMetadata>>;

const metadataByName: Readonly<Record<string, WardenRuleMetadata>> =
  builtinWardenRuleMetadata;

/**
 * Return a Warden rule's metadata, given the rule or its name.
 *
 * Metadata on the rule itself wins over the built-in entry. Returns null when
 * there is neither.
 */
export const getWardenRuleMetadata = (
  rule: Pick<WardenRule, 'metadata' | 'name'> | string
): WardenRuleMetadata | null => {
  if (typeof rule !== 'string' && rule.metadata) {
    return rule.metadata;
  }

  const name = typeof rule === 'string' ? rule : rule.name;
  return metadataByName[name] ?? null;
};

/** Return each built-in Warden rule name paired with its metadata. */
export const listWardenRuleMetadata = (): readonly (readonly [
  BuiltinWardenRuleName,
  WardenRuleMetadata,
])[] =>
  Object.entries(builtinWardenRuleMetadata) as readonly (readonly [
    BuiltinWardenRuleName,
    WardenRuleMetadata,
  ])[];
