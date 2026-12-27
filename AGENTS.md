# AGENTS.md

Our primary fieldguide for agents working in on the Trails project.

## Commands

Use repo scripts first:

```bash
bun run build
bun run test
bun run test:scripts
bun run lint
bun run lint:ast-grep
bun run typecheck
bun run check
bun run clean
bun run ropes:check
bun run format:fix
```

`bun run check` runs three groups of checks at once and reports every group that fails. Before you add a check to it, or make one write files, read [Root Check](docs/contributing/root-check.md).

Type `bun run check`, not bare `bun check`. Bun 1.4 has its own `check` command: with a `check` script in `package.json` it runs that script, and `bun check --no-script` runs Bun's TypeScript checker. `bun format` runs the `format` script.

Inside a package or app, use the local scripts:

```bash
bun run build
bun test
bun run typecheck
bun run clean
```

Repository agent source lives in `skillset.yaml` and `.skillset/`. Root `.skillset/skills` and `.skillset/agents` own project-only workflows and agents, `.skillset/plugins/trails-dev` owns portable framework-contributor guidance, and `.skillset/plugins/trails` owns adopter guidance for building with Trails. Skillset 0.27 projects plugin skills into `.agents/skills`; reviewed contributor symlinks under `.claude/skills` preserve Claude Code discovery from the same canonical source. See [Agent Guidance Ownership](docs/contributing/agent-guidance-ownership.md) for the inventory and compatibility policy. Treat regular files in `.claude/skills`, `.agents/skills`, `.claude/agents`, `.codex/agents`, `plugin/`, `plugin-dev/`, `plugins/`, `.claude-plugin/marketplace.json`, and their `skillset.lock` files as generated Skillset output. Run `bun run skillset:sync` to render source, `bun run skillset:check` to detect content or mode drift, and `bun run skillset:hosts` to check that Codex and Claude Code accept the result; do not hand-edit managed output or locks, and do not replace the contributor symlinks with copies. For `skillset.lock` conflicts, take the base lock and regenerate; see [Skillset Lock Recovery](docs/contributing/skillset-lock-recovery.md).

`bun run ropes:check` runs the repo-wide lint, format, type, Markdown and dead-code checks through [Ropes](https://github.com/outfitter-dev/ropes), and `bun run format:fix` applies the lint, format and Markdown fixes. Both build the private Oxlint plugin first, because `oxlint.config.ts` loads it. If you run `bunx rope check`, `bunx rope fix`, or package-local `oxlint ./src` directly on a fresh checkout, run `bun run oxlint-plugin:build` first. `ropes.toml` names the checks. A new package needs its `tsconfig.json` listed there under `projects`, and `ropes:check` stops with a message until it is. A new published package also needs a `description` and a `trails.family` in its `package.json`: `bun run reference:sync` builds the package list in the README from them, and `reference:check` names a package that lacks one. `bun run typecheck` still runs `tsc` in each package, and CI runs it too because it also reports a file outside a package's `rootDir`. The formatter is `bun fmt`, so the pinned Bun decides the formatting. Apps that Trails scaffolds still use Ultracite.

Markdown follows the shared Ropes standard, with this repo's differences under `[tools.rumdl]` in `ropes.toml`. After changing them, run `bunx rope doctor --fix`; do not edit `.rumdl.toml` or `.ropes/generated/` by hand. Fenced TypeScript must parse and be formatted. Put `<!-- ropes-disable-next-line code-block-parse -->` above a fence that shows a fragment on purpose, and label a listing that is not TypeScript as `text`. No commit hook fixes Markdown, so run `bun run format:fix` before pushing docs.

## Project Overview

Trails is an agent-native, contract-first TypeScript framework. Define a trail once with typed input, `Result` output, examples, and meta, then surface it on CLI, MCP, HTTP, RPC, or plain TypeScript library calls. The RPC surface speaks JSON-RPC 2.0 over a Bun WebSocket host in `@ontrails/rpc`.

The architecture is designed to make consistency easier than drift. Agents building with Trails should naturally produce aligned surfaces. Agents consuming Trails apps should be able to inspect contracts, examples, schemas, and errors at runtime without guessing.

## Project Documentation

`AGENTS.md` is the canonical project guidance file. Tool-specific compatibility files such as `CLAUDE.md` should stay as thin pointers here plus any tool-bootstrap-specific notes.

1. Contracts are at the core of how Trails works, and the contract for how Trails is worked on is governed by our [Tenets](docs/tenets.md).
2. Decisions that define what Trails is, and what it is not, are defined by our [ADRs](docs/adr/README.md).
   - Future directions for Trails are outlined in speculative or [draft ADRs](docs/adr/drafts/README.md).
3. Repo contribution guidance lives in [Contributing to Trails](docs/contributing/README.md), including [Language Styleguide](docs/contributing/language-styleguide.md), [Code Standards](docs/contributing/code-standards.md), [Codebase Navigation](docs/contributing/codebase-navigation.md), [Warden Rules](docs/contributing/warden-rules.md), and [Script Graduation](docs/contributing/script-graduation.md) — root scripts never own derivation of durable Trails-contract facts, and new or heavily edited root scripts get the script-graduation review check.
4. We keep a log of our working notes, session recaps, learnings, etc. in `.agents/notes/` (gitignored — local only) as a historical record of our journey.

## Wayfinder First

For Trails graph-navigation questions, use Wayfinder before reconstructing topo facts manually. Start with `trails schema wayfind` or the repo-local `bun apps/trails/bin/trails.ts schema wayfind` to check accepted routes and flags. When saved artifacts exist, run `trails wayfind --overview --root-dir . --json` or the repo-local `bun apps/trails/bin/trails.ts wayfind --overview --root-dir . --json` to check artifact source and drift, then use `trails wayfind <id>`, `trails wayfind <id> --contract`, `trails wayfind <id> --deps`, `trails wayfind <id> --impact`, `trails wayfind pattern "wayfind.*"`, `trails wayfind query "release drift"`, or population flags such as `--trails`, `--resources`, `--surfaces`, and `--errors` for saved graph facts. `trails wayfind --overlay <namespace>` reads a namespaced lock overlay (adapter-contributed facts, e.g. `--overlay cloudflare`) generically and lists the available namespaces on a miss.

`trails wayfind file <file> --outline` is the Trails operator's live-source exception within the `wayfind` CLI family: the operator parses the explicit source file through `@ontrails/source`, then cross-references Wayfinder's saved graph artifacts when they are available.

Use the shared glob vocabulary precisely. Trail-id selectors use dotted globs (`entity.*`, `entity.**`, `entity.????`). Warden and Regrade scope controls use root-relative path globs through the stable `PathScope` shape: `include`, `exclude`, and `extensions`. Regrade vocabulary plans may additionally declare `policyClassified` protected paths and census-derived `teachingSurfaces`; these extend migration evidence without changing `PathScope`. Do not reintroduce Regrade `ignore` or Warden `jurisdiction` naming.

Fall back to `rg`, qmd, source reads, or a fresh compile when Wayfinder reports missing or stale artifacts, when the task needs source text that Topography does not derive, or when writing new artifacts would violate the current work authority. When you fall back, say why so the next agent does not silently repeat the same graph reconstruction.

## Lexicon

Use the project language consistently:

- `trail`, not action or handler
- `implementation`, not handler or impl (the authored behavior that establishes how a trail runs)
- `topo`, not registry or collection
- `compose`, not cross or follow (for composition declaration and runtime invocation)
- `surface`, not transport terminology (the API function and user-facing noun)
- `resource`, not service or dependency
- `layer`, not middleware
- `overlay`, not section or contribution (the lock's one extension mechanism; layers wrap what runs; overlays enrich the map)

`mount` is reserved for cross-app composition. See `docs/lexicon.md` for the full lexicon.

The v1 vocabulary families are live. Use `derive` for contract-owned fact production and `render` for surface presentation. Preserve retired terms only in explicitly historical release, migration, or decision evidence.

## Trail Rules

- Implementations return `Result`, never throw.
- Use `Result.ok()` and `Result.err()` to construct outcomes.
- Branch on results with `isOk()`, `isErr()`, or `match()`.
- Keep `TrailContext` and implementations surface-agnostic. Do not import `Request`, `Response`, `McpSession`, or similar surface types into trail logic.
- Trails with `composes` compose through `ctx.compose()`, never by calling another trail's `.implementation()` directly.
- Keep `composes` declarations aligned with actual `ctx.compose()` usage.
- Every trail exposed on MCP or HTTP surfaces must define an `output` schema.
- Use `meta` for annotations and ownership data.
- Declare `intent` truthfully and a `permit` on every trail that writes or destroys. [Safety Model](docs/concepts/safety-model.md) explains what each one derives and what it does not.
- Use `detours` for recovery strategies instead of inline retry logic.
  - **Narrow factory carve-out.** Detours execute at runtime. Factory-built trails such as the store's `reconcile` factory (`packages/store/src/trails/reconcile.ts`) may still keep a tightly-scoped inline recovery bridge when the current detour model cannot yet express the required store-specific behavior. Prefer detours first; treat inline recovery as a local exception, not the default pattern.
- Prefer the most specific `TrailsError` subclass available.
- Keep error taxonomy behavior aligned across surfaces so CLI, HTTP, and JSON-RPC mappings stay coherent.
- Trails that use external dependencies declare them with `resources: [...]`.
- Access resources through `db.from(ctx)` whenever the resource definition is statically in scope. `ctx.resource(id|definition)` is the underlying primitive — reach for it only when the definition isn't in scope (dynamic IDs from config, generic harness/framework code over `AnyResource`, or `TrailContextInit.resource` injection seams). Never construct dependencies inline.
- Keep `composes` declarations for composition and `resources` declarations for infrastructure — they serve different purposes.
- Every resource should define a `mock` factory so `testAll(app)` works without configuration.

## Surface Accommodations

Land the capability in the trail and accommodate the surface in rendering. Surface accommodations include aliases, future input mappings, and trailheads. They are valid only while the same authored trail contract remains true.

- Aliases and input mappings live on the approach axis: many approaches may converge on one trail, but they must normalize without lying.
- Trailheads live on the entry axis: one grouped entry may gather several trails, but it must preserve selected member trail identity at invocation and response time.
- Treat a shape as a trail fork when it changes intent, permits, errors, outputs, lifecycle, side effects, or hides which trail is running. Use a distinct trail, a composing trail, or a trailhead that preserves member identity instead.

See [ADR-0050](docs/adr/0050-surface-accommodations-preserve-trail-identity.md) and [Surface Accommodations](docs/concepts/surface-accommodations.md).

## Warden Rule Guide

<!-- warden-guide:start -->
<!-- GENERATED: run `bun run warden:agents:sync`; check with `bun run warden:agents:check`. -->

This section is generated from the live `@ontrails/warden` rule manifest. Keep the human-authored guidance above as orientation; use this block as the enforceable-rule index.

- Guide input command: `bun apps/trails/bin/trails.ts warden guide --manifest`
- Rule count: 81

### Rule Index

#### Composition

- `composes-declarations` (error, source/source-static, external): Declared composes stay aligned with ctx.compose() usage.
- `context-no-surface-types` (error, source/source-static, external): Trail logic stays surface-agnostic.
- `dead-internal-trail` (warn, project/project-static, external): Internal trails should be reachable through declared composes.
- `dead-public-trail` (warn, project/project-static, external): Exported public trails are anchored in configured app topos, composition, or activation.
- `intent-propagation` (warn, project/project-static, external): Composite trail intent cannot be safer than composed trails.
- `missing-visibility` (warn, project/project-static, external): Composition-only trails declare internal visibility.
- `no-destructured-compose` (warn, source/source-static, external): Trail implementations compose through ctx.compose() directly instead of destructuring compose from the context.
- `no-direct-implementation-call` (warn, source/source-static, external): Application code composes trails through ctx.compose().
- `no-retired-cross-vocabulary` (error, source/source-static, external): Retired cross composition vocabulary does not remain in downstream source after the beta.19 compose cutover.
- `resolved-import-boundary` (error, project/project-static, external): Cross-package imports resolve through public export maps.
- `version-pinned-compose` (warn, source/source-static, external): Version-pinned ctx.compose() calls stay visible migration debt.
- `webhook-route-collision` (error, topo/topo-aware, external): Webhook routes do not collide with each other or direct HTTP trail routes.

#### General

- `captured-kernel` (warn, all/project-static, advisory): Public subpath exports that re-export internal kernels receive ownership review after multiple production packages consume them.
- `circular-refs` (warn, project/project-static, external): Entity reference graphs must be acyclic.
- `duplicate-exported-symbol` (warn, project/project-static, repo-local): First-party packages should not define the same exported symbol name in parallel.
- `entity-exists` (error, project/project-static, external): Declared entity references resolve to known entities.
- `example-valid` (error, source/source-static, external): Entity examples remain valid against their authored schema.
- `incomplete-accessor-for-standard-op` (error, topo/topo-aware, external): Standard CRUD operations expose the expected accessor shape.
- `incomplete-crud` (warn, project/project-static, external): Versioned CRUD entities expose complete operation coverage.
- `layer-field-name-drift` (error, source/source-static, external): Layer input field reserved names are shared across surface renderings.
- `no-legacy-cli-alias-export` (error, source/source-static, external): Legacy app-module CLI alias exports (cliAliases, trailsCliAliases) removed in the TRL-1207 surfaces-overlay cutover do not reappear in committed source.
- `no-legacy-layer-imports` (error, source/source-static, external): Legacy layer exports removed across TRL-475/TRL-476 (authLayer, autoIterateLayer, dateShortcutsLayer) do not reappear in committed source.
- `no-top-level-surface` (warn, source/source-static, external): Topo export modules do not open surfaces at module top level.
- `owner-render-parity` (error, source/source-static, internal): Framework renderings stay aligned with owner exports.
- `prefer-schema-inference` (warn, all/source-static, advisory): Trail schemas should be inferred unless overrides add meaning.
- `public-export-example-coverage` (error, source/source-static, repo-local): Public API barrel exports carry leading @example TSDoc coverage.
- `public-internal-deep-imports` (error, project/project-static, internal): Cross-package imports stay on package-owned public exports.
- `public-union-output-discriminants` (error, topo/topo-aware, external): Public output object unions expose branch discriminants.
- `reference-exists` (error, project/project-static, external): Reference declarations resolve to known entities.
- `shape-clone` (warn, project/project-static, repo-local): Published packages should not export the same object shape under different names.
- `unreachable-detour-shadowing` (error, source/source-static, external): Specific detours are not shadowed by earlier broader detours.
- `valid-describe-refs` (warn, all/project-static, advisory): Describe references point at known Trails concepts.
- `warden-export-symmetry` (error, source/source-static, repo-local): The Warden package exports trail wrappers, not raw rules.
- `warden-rules-use-ast` (error, source/source-static, repo-local): Warden source rules use AST helpers instead of ad hoc parsing or raw node-field casts.
- `workspace-lock-ownership` (warn, project/project-static, external): Nested locks outside configured app ownership warn, while workspace-root aggregate locks error.

#### Lifecycle

- `deprecation-without-guidance` (error, topo/topo-aware, external): Deprecated trail version entries carry successor, migration, or note guidance.
- `draft-file-marking` (error, source/source-static, external): Draft-authored state is visibly marked in filenames.
- `draft-visible-debt` (warn, source/source-static, external): Draft-authored IDs remain visible debt.
- `fork-without-preserved-implementation` (error, source/source-static, external): Fork version entries preserve their historical implementation.
- `governed-symbol-residue` (error, source/source-static, external): Governed vocabulary transitions carry committed Regrade provenance and do not leave or reintroduce retired identifiers.
- `governed-vocabulary-permutation-watch` (warn, all/project-static, advisory): Committed Regrade history keeps unknown governed-stem permutations visible until they are classified.
- `marker-schema-unsupported` (error, source/source-static, external): Versioned schemas stay inside the supported marker derivation subset.
- `pending-force` (warn, topo/topo-aware, external): Forced topo break audit events do not remain pending indefinitely.
- `scheduled-destroy-intent` (warn, topo/topo-aware, external): Schedule-activated destroy trails make unattended destructive work visible for review.
- `unmaterialized-activation-source` (warn, topo/topo-aware, external): Activation sources can run on the app's deploy provider before runtime delivery is assumed.
- `version-gap` (error, topo/topo-aware, external): Trail version coverage remains contiguous through the current version.
- `version-without-examples` (warn, topo/topo-aware, external): Live historical version entries include examples.

#### Meta

- `cli-command-route-coherence` (error, topo/topo-aware, external): CLI command routes and aliases resolve to one coherent trail contract.
- `duplicate-public-contract` (warn, topo/topo-aware, external): Public surface trails should not expose duplicate normalized contract facts.
- `library-render-coherence` (error, topo/topo-aware, external): Resolved derived library exports are collision-free and target existing trails.
- `surface-overlay-coherence` (warn, topo/topo-aware, external): Surface overlay bindings resolve to real trails without group overlap or canonical-entry shadowing.
- `surface-trailhead-coherence` (warn, source/source-static, external): Trailhead maps avoid selector overlap, hidden visibility widening, and drift-prone dynamic selectors.
- `trail-fork-coaching` (warn, all/source-static, advisory): Trails avoid hiding distinct capabilities behind branching action or operation inputs.
- `trailhead-override-divergence` (warn, project/project-static, external): Call-site MCP trailhead maps stay aligned with authored surfaces overlay mcp bindings.

#### Permits

- `asserted-permit-beside-network-surface` (warn, source/source-static, external): Asserted permits stay out of files that mount a network surface.
- `no-dev-permit-in-source` (error, source/source-static, external): The `--dev-permit` CLI flag string never appears in committed source.
- `permit-governance` (warn, topo/topo-aware, external): Trails declare permit requirements for destructive intent and reachable composition.

#### Resources

- `dry-run-direct-write` (error, topo/topo-aware, external): Trails whose dry run comes from their resources make no change around those resources.
- `missing-reconcile` (warn, project/project-static, external): Versioned CRUD store tables provide reconcile coverage.
- `resource-declarations` (error, source/source-static, external): Resource usage is declared on the trail contract.
- `resource-exists` (error, project/project-static, external): Declared resources resolve to known resource definitions.
- `resource-id-grammar` (error, source/source-static, external): Resource identifiers stay out of the scope separator grammar.
- `resource-mock-coverage` (warn, source/source-static, external): Resource definitions declare a mock factory or an explicit unmockable reason.
- `static-resource-accessor-preference` (warn, all/source-static, advisory): Trail logic should prefer static resource helpers over dynamic accessors.
- `undeclared-dry-run-read` (error, topo/topo-aware, external): Only trails that support dry run read ctx.dryRun.

#### Results

- `error-mapping-completeness` (error, source/source-static, extension): Registered surface error mappers cover every error category.
- `implementation-returns-result` (error, source/source-static, external): Implementations return Result values.
- `no-native-error-result` (error, source/source-static, external): Result error boundaries carry specific TrailsError subclasses.
- `no-redundant-result-error-wrap` (warn, source/source-static, external): Result error pass-throughs preserve the original Result boundary.
- `no-sync-result-assumption` (error, source/source-static, external): Result accessors are not used before async results are awaited.
- `no-throw-in-detour-recover` (error, source/source-static, external): Detour recovery returns Result instead of throwing.
- `no-throw-in-implementation` (error, source/source-static, external): Implementations return Result.err() instead of throwing.
- `public-output-schema` (error, topo/topo-aware, external): Public MCP/HTTP surface trails declare output schemas.
- `valid-detour-contract` (error, topo/topo-aware, external): Runtime detour contracts use error constructors and recover functions.

#### Signals

- `activation-orphan` (warn, topo/topo-aware, external): Signal activation consumers reference sources with producer declarations.
- `activation-source-id-grammar` (error, topo/topo-aware, external): Activation source ids carry the kind of a delivery mechanism, and signal ids name the event.
- `fires-declarations` (error, source/source-static, external): Declared fires stay aligned with signal firing usage.
- `on-references-exist` (error, project/project-static, external): Trail on: declarations resolve to known signals.
- `orphaned-signal` (warn, project/project-static, external): Derived store signals are consumed by matching trail on: consumers.
- `read-intent-fires` (warn, source/source-static, external): Read trails should not declare signal fires side effects.
- `signal-graph-coaching` (warn, topo/topo-aware, external): Typed signal contracts either declare a producer or participate in reactive consumption.

### Structured Guidance Summaries

- `activation-source-id-grammar`: Start schedule, webhook and queue ids with their kind, and name signals after the event.
- `asserted-permit-beside-network-surface`: Give the host that runs as a fixed permit its own entry file, apart from any network surface.
- `captured-kernel`: Review ownership before an internal re-exported kernel hardens into a public package seam.
- `cli-command-route-coherence`: Keep every CLI command route, default auth shortcut, and alias normalized into one trail contract; opt out of default login/logout shortcuts via `surfaceOverlay({ cliShortcuts: false })` or rename colliding commands.
- `dead-public-trail`: Anchor exported public trails in a topo, composition edge, or activation source.
- `dry-run-direct-write`: Keep every change a trail makes behind its resources when its dry run comes from them.
- `duplicate-exported-symbol`: Keep exported symbol ownership from drifting across first-party packages.
- `duplicate-public-contract`: Keep duplicate public contract facts from drifting into separate capabilities.
- `example-valid`: Keep entity examples synchronized with their authored schemas.
- `governed-symbol-residue`: Require committed Regrade evidence before completing a governed vocabulary migration.
- `governed-vocabulary-permutation-watch`: Classify unknown governed-stem permutations recorded by committed Regrade history.
- `library-render-coherence`: Keep resolved derived library exports collision-free and attached to one trail contract.
- `no-throw-in-implementation`: Convert thrown failures in implementations into explicit Result.err() outcomes.
- `no-top-level-surface`: Keep topo entry modules side-effect-free for survey, guide, compile, and lock generation.
- `permit-governance`: Keep destructive trails protected and composing trails explicit about required scopes.
- `prefer-schema-inference`: Let schemas remain the owner for field metadata unless an override adds new information.
- `public-output-schema`: Make public surface result contracts explicit before MCP/HTTP rendering.
- `resource-declarations`: Keep infrastructure dependencies declared on the trail contract.
- `resource-exists`: Make declared resources resolve to authored resource definitions.
- `resource-mock-coverage`: Make each resource declare a test mock or an explicit unmockable reason.
- `shape-clone`: Keep one owner for each object shape that several published packages export.
- `static-resource-accessor-preference`: Use statically scoped resource helpers when the resource definition is already available.
- `surface-overlay-coherence`: Keep surface overlay bindings pointed at real trails without shadowing canonical surface entries.
- `surface-trailhead-coherence`: Keep trailhead maps reviewable before they reach MCP rendering.
- `trail-fork-coaching`: Keep surface accommodations from hiding several capabilities behind one branching trail input.
- `trailhead-override-divergence`: Keep call-site MCP trailhead overrides aligned with the authored overlay default.
- `undeclared-dry-run-read`: Read ctx.dryRun only in a trail that declares or derives dry-run support.
- `unmaterialized-activation-source`: Declare only activation sources that the app's deploy provider can run.
- `workspace-lock-ownership`: Warn on nested locks outside configured app ownership and reject workspace-root aggregate locks.

<!-- warden-guide:end -->

## Generated Lock Recovery

During a rebase, resolve authored conflicts before generated locks. With a Skillset version that supports it, run `skillset resolve --yes`, then `trails resolve` with the existing `topo:write` permit, review and stage explicit generated paths, and only then run `git rebase --continue`. This checkout's Skillset 0.27 still requires its documented base-lock regeneration workflow. See [Trails Lock Recovery](docs/contributing/trails-lock-recovery.md) for evidence requirements, app selection, verification, abort/restore, and stale rerere. Neither lock uses a `.gitattributes` merge driver or `merge=union` here.

## Draft State

- `_draft.` is the reserved marker for draft IDs.
- Files whose primary purpose is draft-authored state should use the `_draft.` prefix.
- Otherwise-normal files that contain draft-authored state should use a `.draft.` trailing segment before the extension.
- Draft-authored state is visible debt. It must never leak into established surfaces, topo exports, committed lockfiles, or other established outputs.
- Prefer the built-in promotion workflow when moving draft state into the established graph instead of hand-editing large batches of references.

## Shared Conventions

Shared TSDoc and code-shape guidance for packages and apps lives in [Code Standards](docs/contributing/code-standards.md). `apps/AGENTS.md` and `packages/AGENTS.md` should remain thin pointers there plus any small local overrides. `.claude/rules/coding-conventions.md` is a compatibility pointer for Claude rule loaders and older prompts.

## Distribution-Ready Done

Feature work is not complete until the surrounding developer experience is complete or explicitly marked not applicable. Treat this as part of the implementation, not a separate cleanup wish.

Before calling an issue done or moving a PR out of draft, check the affected distribution surfaces:

- **Docs and examples:** update the nearest fieldguide, API docs, examples, ADRs, or runbooks that teach the behavior.
- **Agent guidance:** update `AGENTS.md`, repo skills, plugin metadata, or tool-specific guidance when agents need new rules or vocabulary.
- **Governance:** add or update Warden rules, generated Warden guide output, and drift checks when the behavior creates governable contract boundaries.
- **Release path:** satisfy release rules on the owning branch. Add a branch-local changeset for publishable package changes, including public trail additions/removals, visibility transitions, input/output changes, and surface exposure changes, or use the compatibility `release:none` override only when the package-touching change is truly not user-visible and carries a reason.
- **Release-pack coherence:** package version and changelog branches must pack with coherent first-party dependency ranges. The local pre-push guard checks `bun.lock` workspace metadata for generated release branches and package release metadata changes; CI's **Release Pack** check runs the full `bun run publish:check` validation before merge.
- **Wayfinder dogfood:** run `trails release smoke --check wayfinder-dogfood` or the repo wrapper `bun run wayfinder:dogfood` when a branch changes framework surfaces, the Trails operator topo exposure, Topography artifact export, Wayfinder queries, or fresh app loading. This is the repo's semantic graph-navigation smoke: it checks operator and demo topo facts, resources, signals, errors, relation views, invalid grammar, and artifact provenance after rejected compiles. If it is not applicable, say why in the PR or handoff.
- **MCP over HTTP smoke:** run `trails release smoke --check mcp-http` or the repo wrapper `bun run mcp:http-smoke` when a branch changes the MCP package, its fetch-shaped handler, the Streamable HTTP boundary, or the network credential posture. It serves the demo app through `createFetchHandler`, lists and calls tools, reads a resource on both protocol eras, and checks the Host and Origin refusals. CI's Governance job runs it.
- **MCP conformance:** `packages/mcp/src/__tests__/conformance.test.ts` runs the official MCP server suite against a small app for each supported protocol version, as part of the package's tests. The known gaps live beside it in `fixtures/conformance/`, each with its reason. A new failure and a gap that now passes both fail the test, so fix the server or update the list in the same change.
- **Lock round-trip:** every committed `trails.lock` must recompile against a cold store (temp state home) to a byte-identical file with `trails validate` green. `trails release smoke --check lock-roundtrip` (repo wrapper `bun run lock:roundtrip`) enforces this in `bun run check` and CI's Governance job. When it fails, run the `trails compile` command from the failure output and commit the refreshed lock — hand-editing a lock is never the remediation.
- **Migration path:** document commands, compatibility windows, bridge steps, or intentional non-support when existing apps may have committed artifacts or source that need to move.
- **Publication readiness:** run `bun run publish:check` for package-impacting work and record any first-time package, dist-tag, registry, or auth considerations before release.

Small internal refactors do not need ceremonial docs. They do need an explicit "not applicable" callout when a reviewer or future agent could reasonably expect docs, skills, changesets, or migration notes. Done means the framework change is usable, teachable, and releasable, not merely implemented.

## Workflow

- Use GitHub stacked pull requests, driven by the `gh stack` extension, for dependent work. Independent changes stay as ordinary single PRs off `main`. [Stacked Pull Requests](docs/contributing/stacked-pull-requests.md) has the commands, the plain-git equivalent for sessions without the extension, and the rules for worktrees, adopting PRs and merging. Graphite (`gt`) is retired for this repo.
- Put a fix on the branch that owns the problem, then restack upward. Do not fold lower-layer fixes, or missing release intent, into the top layer.
- Restack, sync, restructure, prune and merge a whole stack only from the main workspace, as its owner. Workers push only their own layers.
- Merge a stack only with explicit authority. An agent-produced stack also needs a fresh-context verification pass against written acceptance criteria; green CI is not verification.
- We use Conventional Commits.
- Keep PRs small, isolate mechanical changes when possible, and keep PRs in draft until CI is green.
- When referencing Linear issues or GitHub PRs, use Markdown links whose label is only the short identifier, such as `[TRL-1091](...)` or `[#830](...)`, so handoffs stay easy to scan and jump through.
- Treat a Greptile error comment (`Greptile encountered an error while reviewing this PR`) as a blocker, not as a completed review.
- During local review, missing branch-local release intent for public trail additions/removals, visibility transitions, input/output changes, or surface exposure changes is a P2 release-quality blocker. Identify the owning branch, add the changeset or explicit no-release reason there, restack, and re-run `bun run changeset:check` or `trails release check --json` upward.

## Subagent Rules

The coordinating agent assigns subagent ownership and source-control authority. Agent type alone grants no write authority.

- Subagents may read, edit assigned files, run checks, and report results.
- A subagent may perform Git or `gh stack` writes only when the coordinating agent explicitly delegates the worktree, branch or stack, scope, and permitted operations.
- Without explicit source-control delegation, keep Git and `gh stack` read-only.
- Before mutating source control, verify the active worktree, branch, stack ownership, and preserved changes. Do not cross another agent's assigned scope or undo its work.
- Merge, publish, release, deployment, tracker or PR mutation, and external messaging still require explicit delegation within authority the user granted.
- The coordinating agent owns conflict avoidance and integration unless it delegates those responsibilities explicitly.

Before you dispatch a subagent, read [Subagent Briefs](docs/contributing/subagent-briefs.md). In short: name the exact files, types and lines it must read, accept "unable to verify" as an answer, require verbatim quotes with paths for evidence, and treat an invented path or citation as a hard failure.

## Releasing

All `@ontrails/*` packages are versioned in lockstep with [Changesets](https://github.com/changesets/changesets), which owns versions and changelogs only. Do not run `changeset publish` or `npm publish`: the repo release flow packs each package with Bun and publishes the tarball through npm trusted publishing. Within 0.x, patches preserve compatibility and minors may carry documented breaking changes. A 1.0 release needs an explicit release-owner decision.

Every PR that changes publishable package contents, or a public trail's existence, visibility, input, output or surface exposure, needs release intent on its own branch. Add it with `bunx changeset add`. Use `release:none` only when nothing user-visible ships, and give the reason in the PR, issue or handoff.

- [Release Rules Check](docs/releases/release-rules-check.md): what counts as release intent, how stacked PRs are checked, the generated release PR's labels, and what each `publish:*` command verifies.
- [Stable Cutover Runbook](docs/releases/stable-cutover.md): how to version, publish, verify and recover a release. Run `bun run publish:packages` locally only for first-time package bootstrap or explicit incident recovery.
- [ADR-0047](docs/adr/0047-stable-release-line-discipline.md): the 0.x and eventual 1.x doctrine.

## Testing

- `bun:test` is the test runner.
- Follow TDD when the work is substantial: red, green, refactor.
- While you edit, `bun run test:changed` runs the test files that import what you changed. It misses other workspaces, so run `bun run test` before you push. See [Running Tests](docs/contributing/running-tests.md).
- Make temporary directories with `testTempDir` from `@ontrails/test-support`, not `mkdtemp`. Bun removes them when the test ends, also after a failure or a timeout. See its [README](packages/test-support/README.md).
- Trail examples are the happy-path tests. Add focused tests for edge cases, error paths, and integrations when examples are not enough.

Each package's main `tsconfig.json` excludes test files so build output stays clean. A sibling `tsconfig.tests.json` includes them so editors' LSP can resolve tests (e.g. `Array.prototype.toSorted`). Neither affects the `tsc --noEmit` CI gate, which still uses the main config.

## Reference Docs

- `docs/start/getting-started.md`
- `docs/concepts/architecture.md`
- `docs/lexicon.md`
- `docs/guides/warden.md`
- `docs/start/why-trails.md`
- `docs/guides/testing.md`

## Linear

- Team: `TRL`
- Team ID: `97523b42-84f2-4cea-bd70-22b245cc3f59`
- Branch naming: `trl-NNN-<linear-title>` when working from a Linear issue
