# Warden Guidance For Trails Skills

<!-- GENERATED from the bundled @ontrails/warden manifest. Do not edit. -->

This file is generated from the `@ontrails/warden` rule manifest bundled with this skill. Skills, agents, and plugin prompts should reference this file instead of copying rule prose by hand.

- Source: bundled `@ontrails/warden` rule manifest
- Rule count: 81

## Agent Instructions

- Treat Warden rules as enforceable Trails doctrine when working in this repository.
- Prefer the rule guidance summary and ordered steps over diagnostic prose when deciding how to remediate a finding.
- When guidance is absent, use the invariant, concern, tier, and scope as classification metadata rather than inventing a rule-specific fix.
- Use the inspected project's governing guidance as higher-authority orientation when prose conflicts with generated rule summaries.
- Do not manually duplicate the rule index into skill prompts. Refresh the bundled guide when Warden metadata changes.

## Rule Index

### Composition

- `composes-declarations` (error, source/source-static, external): Declared composes stay aligned with ctx.compose() usage.
- `context-no-surface-types` (error, source/source-static, external): Trail logic stays surface-agnostic.
- `dead-internal-trail` (warn, project/project-static, external): Internal trails should be reachable through declared composes.
- `dead-public-trail` (warn, project/project-static, external): Exported public trails are anchored in configured app topos, composition, or activation. Guidance: Anchor exported public trails in a topo, composition edge, or activation source.
- `intent-propagation` (warn, project/project-static, external): Composite trail intent cannot be safer than composed trails.
- `missing-visibility` (warn, project/project-static, external): Composition-only trails declare internal visibility.
- `no-destructured-compose` (warn, source/source-static, external): Trail implementations compose through ctx.compose() directly instead of destructuring compose from the context.
- `no-direct-implementation-call` (warn, source/source-static, external): Application code composes trails through ctx.compose().
- `no-retired-cross-vocabulary` (error, source/source-static, external): Retired cross composition vocabulary does not remain in downstream source after the beta.19 compose cutover.
- `resolved-import-boundary` (error, project/project-static, external): Cross-package imports resolve through public export maps.
- `version-pinned-compose` (warn, source/source-static, external): Version-pinned ctx.compose() calls stay visible migration debt.
- `webhook-route-collision` (error, topo/topo-aware, external): Webhook routes do not collide with each other or direct HTTP trail routes.

### General

- `captured-kernel` (warn, all/project-static, advisory): Public subpath exports that re-export internal kernels receive ownership review after multiple production packages consume them. Guidance: Review ownership before an internal re-exported kernel hardens into a public package seam.
- `circular-refs` (warn, project/project-static, external): Entity reference graphs must be acyclic.
- `duplicate-exported-symbol` (warn, project/project-static, repo-local): First-party packages should not define the same exported symbol name in parallel. Guidance: Keep exported symbol ownership from drifting across first-party packages.
- `entity-exists` (error, project/project-static, external): Declared entity references resolve to known entities.
- `example-valid` (error, source/source-static, external): Entity examples remain valid against their authored schema. Guidance: Keep entity examples synchronized with their authored schemas.
- `incomplete-accessor-for-standard-op` (error, topo/topo-aware, external): Standard CRUD operations expose the expected accessor shape.
- `incomplete-crud` (warn, project/project-static, external): Versioned CRUD entities expose complete operation coverage.
- `layer-field-name-drift` (error, source/source-static, external): Layer input field reserved names are shared across surface renderings.
- `no-legacy-cli-alias-export` (error, source/source-static, external): Legacy app-module CLI alias exports (cliAliases, trailsCliAliases) removed in the TRL-1207 surfaces-overlay cutover do not reappear in committed source.
- `no-legacy-layer-imports` (error, source/source-static, external): Legacy layer exports removed across TRL-475/TRL-476 (authLayer, autoIterateLayer, dateShortcutsLayer) do not reappear in committed source.
- `no-top-level-surface` (warn, source/source-static, external): Topo export modules do not open surfaces at module top level. Guidance: Keep topo entry modules side-effect-free for survey, guide, compile, and lock generation.
- `owner-render-parity` (error, source/source-static, internal): Framework renderings stay aligned with owner exports.
- `prefer-schema-inference` (warn, all/source-static, advisory): Trail schemas should be inferred unless overrides add meaning. Guidance: Let schemas remain the owner for field metadata unless an override adds new information.
- `public-export-example-coverage` (error, source/source-static, repo-local): Public API barrel exports carry leading @example TSDoc coverage.
- `public-internal-deep-imports` (error, project/project-static, internal): Cross-package imports stay on package-owned public exports.
- `public-union-output-discriminants` (error, topo/topo-aware, external): Public output object unions expose branch discriminants.
- `reference-exists` (error, project/project-static, external): Reference declarations resolve to known entities.
- `shape-clone` (warn, project/project-static, repo-local): Published packages should not export the same object shape under different names. Guidance: Keep one owner for each object shape that several published packages export.
- `unreachable-detour-shadowing` (error, source/source-static, external): Specific detours are not shadowed by earlier broader detours.
- `valid-describe-refs` (warn, all/project-static, advisory): Describe references point at known Trails concepts.
- `warden-export-symmetry` (error, source/source-static, repo-local): The Warden package exports trail wrappers, not raw rules.
- `warden-rules-use-ast` (error, source/source-static, repo-local): Warden source rules use AST helpers instead of ad hoc parsing or raw node-field casts.
- `workspace-lock-ownership` (warn, project/project-static, external): Nested locks outside configured app ownership warn, while workspace-root aggregate locks error. Guidance: Warn on nested locks outside configured app ownership and reject workspace-root aggregate locks.

### Lifecycle

- `deprecation-without-guidance` (error, topo/topo-aware, external): Deprecated trail version entries carry successor, migration, or note guidance.
- `draft-file-marking` (error, source/source-static, external): Draft-authored state is visibly marked in filenames.
- `draft-visible-debt` (warn, source/source-static, external): Draft-authored IDs remain visible debt.
- `fork-without-preserved-implementation` (error, source/source-static, external): Fork version entries preserve their historical implementation.
- `governed-symbol-residue` (error, source/source-static, external): Governed vocabulary transitions carry committed Regrade provenance and do not leave or reintroduce retired identifiers. Guidance: Require committed Regrade evidence before completing a governed vocabulary migration.
- `governed-vocabulary-permutation-watch` (warn, all/project-static, advisory): Committed Regrade history keeps unknown governed-stem permutations visible until they are classified. Guidance: Classify unknown governed-stem permutations recorded by committed Regrade history.
- `marker-schema-unsupported` (error, source/source-static, external): Versioned schemas stay inside the supported marker derivation subset.
- `pending-force` (warn, topo/topo-aware, external): Forced topo break audit events do not remain pending indefinitely.
- `scheduled-destroy-intent` (warn, topo/topo-aware, external): Schedule-activated destroy trails make unattended destructive work visible for review.
- `unmaterialized-activation-source` (warn, topo/topo-aware, external): Activation sources can run on the app's deploy provider before runtime delivery is assumed. Guidance: Declare only activation sources that the app's deploy provider can run.
- `version-gap` (error, topo/topo-aware, external): Trail version coverage remains contiguous through the current version.
- `version-without-examples` (warn, topo/topo-aware, external): Live historical version entries include examples.

### Meta

- `cli-command-route-coherence` (error, topo/topo-aware, external): CLI command routes and aliases resolve to one coherent trail contract. Guidance: Keep every CLI command route, default auth shortcut, and alias normalized into one trail contract; opt out of default login/logout shortcuts via `surfaceOverlay({ cliShortcuts: false })` or rename colliding commands.
- `duplicate-public-contract` (warn, topo/topo-aware, external): Public surface trails should not expose duplicate normalized contract facts. Guidance: Keep duplicate public contract facts from drifting into separate capabilities.
- `library-render-coherence` (error, topo/topo-aware, external): Resolved derived library exports are collision-free and target existing trails. Guidance: Keep resolved derived library exports collision-free and attached to one trail contract.
- `surface-overlay-coherence` (warn, topo/topo-aware, external): Surface overlay bindings resolve to real trails without group overlap or canonical-entry shadowing. Guidance: Keep surface overlay bindings pointed at real trails without shadowing canonical surface entries.
- `surface-trailhead-coherence` (warn, source/source-static, external): Trailhead maps avoid selector overlap, hidden visibility widening, and drift-prone dynamic selectors. Guidance: Keep trailhead maps reviewable before they reach MCP rendering.
- `trail-fork-coaching` (warn, all/source-static, advisory): Trails avoid hiding distinct capabilities behind branching action or operation inputs. Guidance: Keep surface accommodations from hiding several capabilities behind one branching trail input.
- `trailhead-override-divergence` (warn, project/project-static, external): Call-site MCP trailhead maps stay aligned with authored surfaces overlay mcp bindings. Guidance: Keep call-site MCP trailhead overrides aligned with the authored overlay default.

### Permits

- `asserted-permit-beside-network-surface` (warn, source/source-static, external): Asserted permits stay out of files that mount a network surface. Guidance: Give the host that runs as a fixed permit its own entry file, apart from any network surface.
- `no-dev-permit-in-source` (error, source/source-static, external): The `--dev-permit` CLI flag string never appears in committed source.
- `permit-governance` (warn, topo/topo-aware, external): Trails declare permit requirements for destructive intent and reachable composition. Guidance: Keep destructive trails protected and composing trails explicit about required scopes.

### Resources

- `dry-run-direct-write` (error, topo/topo-aware, external): Trails whose dry run comes from their resources make no change around those resources. Guidance: Keep every change a trail makes behind its resources when its dry run comes from them.
- `missing-reconcile` (warn, project/project-static, external): Versioned CRUD store tables provide reconcile coverage.
- `resource-declarations` (error, source/source-static, external): Resource usage is declared on the trail contract. Guidance: Keep infrastructure dependencies declared on the trail contract.
- `resource-exists` (error, project/project-static, external): Declared resources resolve to known resource definitions. Guidance: Make declared resources resolve to authored resource definitions.
- `resource-id-grammar` (error, source/source-static, external): Resource identifiers stay out of the scope separator grammar.
- `resource-mock-coverage` (warn, source/source-static, external): Resource definitions declare a mock factory or an explicit unmockable reason. Guidance: Make each resource declare a test mock or an explicit unmockable reason.
- `static-resource-accessor-preference` (warn, all/source-static, advisory): Trail logic should prefer static resource helpers over dynamic accessors. Guidance: Use statically scoped resource helpers when the resource definition is already available.
- `undeclared-dry-run-read` (error, topo/topo-aware, external): Only trails that support dry run read ctx.dryRun. Guidance: Read ctx.dryRun only in a trail that declares or derives dry-run support.

### Results

- `error-mapping-completeness` (error, source/source-static, extension): Registered surface error mappers cover every error category.
- `implementation-returns-result` (error, source/source-static, external): Implementations return Result values.
- `no-native-error-result` (error, source/source-static, external): Result error boundaries carry specific TrailsError subclasses.
- `no-redundant-result-error-wrap` (warn, source/source-static, external): Result error pass-throughs preserve the original Result boundary.
- `no-sync-result-assumption` (error, source/source-static, external): Result accessors are not used before async results are awaited.
- `no-throw-in-detour-recover` (error, source/source-static, external): Detour recovery returns Result instead of throwing.
- `no-throw-in-implementation` (error, source/source-static, external): Implementations return Result.err() instead of throwing. Guidance: Convert thrown failures in implementations into explicit Result.err() outcomes.
- `public-output-schema` (error, topo/topo-aware, external): Public MCP/HTTP surface trails declare output schemas. Guidance: Make public surface result contracts explicit before MCP/HTTP rendering.
- `valid-detour-contract` (error, topo/topo-aware, external): Runtime detour contracts use error constructors and recover functions.

### Signals

- `activation-orphan` (warn, topo/topo-aware, external): Signal activation consumers reference sources with producer declarations.
- `activation-source-id-grammar` (error, topo/topo-aware, external): Activation source ids carry the kind of a delivery mechanism, and signal ids name the event. Guidance: Start schedule, webhook and queue ids with their kind, and name signals after the event.
- `fires-declarations` (error, source/source-static, external): Declared fires stay aligned with signal firing usage.
- `on-references-exist` (error, project/project-static, external): Trail on: declarations resolve to known signals.
- `orphaned-signal` (warn, project/project-static, external): Derived store signals are consumed by matching trail on: consumers.
- `read-intent-fires` (warn, source/source-static, external): Read trails should not declare signal fires side effects.
- `signal-graph-coaching` (warn, topo/topo-aware, external): Typed signal contracts either declare a producer or participate in reactive consumption.
