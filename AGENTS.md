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

Inside a package or app, use the local scripts:

```bash
bun run build
bun test
bun run typecheck
bun run clean
```

Repository agent source lives in `skillset.yaml` and `.skillset/`. Root `.skillset/skills` and `.skillset/agents` own project-only workflows and agents, `.skillset/plugins/trails-dev` owns portable framework-contributor guidance, and `.skillset/plugins/trails` owns adopter guidance for building with Trails. Skillset 0.27 projects plugin skills into `.agents/skills`; reviewed contributor symlinks under `.claude/skills` preserve Claude Code discovery from the same canonical source. See [Agent Guidance Ownership](docs/contributing/agent-guidance-ownership.md) for the inventory and compatibility policy. Treat regular files in `.claude/skills`, `.agents/skills`, `.claude/agents`, `.codex/agents`, `plugin/`, `plugin-dev/`, `plugins/`, `.claude-plugin/marketplace.json`, and their `skillset.lock` files as generated Skillset output. Run `bun run skillset:sync` to render source and `bun run skillset:check` to detect content or mode drift; do not hand-edit managed output or locks, and do not replace the contributor symlinks with copies. For `skillset.lock` conflicts, take the base lock and regenerate; see [Skillset Lock Recovery](docs/contributing/skillset-lock-recovery.md).

`bun run ropes:check` runs the repo-wide lint, format, type, Markdown and dead-code checks through [Ropes](https://github.com/outfitter-dev/ropes), and `bun run format:fix` applies the lint, format and Markdown fixes. Both build the private Oxlint plugin first, because `oxlint.config.ts` loads it. If you run `bunx rope check`, `bunx rope fix`, or package-local `oxlint ./src` directly on a fresh checkout, run `bun run oxlint-plugin:build` first. `ropes.toml` names the checks. A new package needs its `tsconfig.json` listed there under `projects`, and `ropes:check` stops with a message until it is. `bun run typecheck` still runs `tsc` in each package, and CI runs it too because it also reports a file outside a package's `rootDir`. The formatter is `bun fmt`, so the pinned Bun decides the formatting. Apps that Trails scaffolds still use Ultracite.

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
- Rule count: 79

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
- `fires-declarations` (error, source/source-static, external): Declared fires stay aligned with signal firing usage.
- `on-references-exist` (error, project/project-static, external): Trail on: declarations resolve to known signals.
- `orphaned-signal` (warn, project/project-static, external): Derived store signals are consumed by matching trail on: consumers.
- `read-intent-fires` (warn, source/source-static, external): Read trails should not declare signal fires side effects.
- `signal-graph-coaching` (warn, topo/topo-aware, external): Typed signal contracts either declare a producer or participate in reactive consumption.

### Structured Guidance Summaries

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
- **Lock round-trip:** every committed `trails.lock` must recompile against a cold store (temp state home) to a byte-identical file with `trails validate` green. `trails release smoke --check lock-roundtrip` (repo wrapper `bun run lock:roundtrip`) enforces this in `bun run check` and CI's Governance job. When it fails, run the `trails compile` command from the failure output and commit the refreshed lock — hand-editing a lock is never the remediation.
- **Migration path:** document commands, compatibility windows, bridge steps, or intentional non-support when existing apps may have committed artifacts or source that need to move.
- **Publication readiness:** run `bun run publish:check` for package-impacting work and record any first-time package, dist-tag, registry, or auth considerations before release.

Small internal refactors do not need ceremonial docs. They do need an explicit "not applicable" callout when a reviewer or future agent could reasonably expect docs, skills, changesets, or migration notes. Done means the framework change is usable, teachable, and releasable, not merely implemented.

## Workflow

Use GitHub stacked pull requests for dependent work, driven by the `gh stack` extension for GitHub CLI (`gh extension install github/gh-stack`). Independent changes stay as ordinary single PRs off `main`. See [Stacked pull requests CLI commands](https://docs.github.com/en/pull-requests/reference/stacked-prs-cli-commands).

| Task                                    | Use                                                                 |
| --------------------------------------- | ------------------------------------------------------------------- |
| Start a stack / adopt existing branches | `gh stack init <branch>...`                                         |
| Add the next layer on top               | `gh stack add <branch>` (from the top layer)                        |
| Amend a layer                           | check out the layer, `git commit`, then `gh stack rebase --upstack` |
| Pull trunk and restack                  | `gh stack sync` (or `gh stack rebase`)                              |
| Push the stack                          | `gh stack push`                                                     |
| Open or update the stack's PRs          | `gh stack submit --auto` (drafts by default)                        |
| Link PRs made elsewhere into a stack    | `gh stack link <bottom> ... <top>`                                  |
| Inspect                                 | `gh stack view --short` / `gh stack view --json`                    |
| Merge up to an approved layer           | `gh stack merge <pr>`, only with explicit authority                 |

Where `gh stack` is unavailable (cloud agent sessions, CI), build the same shape with plain git: one branch per layer, each layer's PR based on the branch below it (the bottom layer bases on `main`), restack with `git rebase --update-refs`, and push only your own unmerged layers with `--force-with-lease`. Then register the chain as a stack with `gh stack link` from a machine that has the extension, or from the GitHub website. Graphite (`gt`) is retired for this repo; do not create new Graphite stacks.

- `git status` and `git diff` are the normal read-only exceptions.
- We use Conventional Commits.
- Keep PRs small, isolate mechanical changes when possible, and keep PRs in draft until CI is green.
- When referencing Linear issues or GitHub PRs, use Markdown links whose label is only the short identifier, such as `[TRL-1091](...)` or `[#830](...)`, so handoffs stay easy to scan and jump through.
- Treat a Greptile error comment (`Greptile encountered an error while reviewing this PR`) as a blocker, not as a completed review.
- When performing fixes across stacked branches, prefer the owning branch: check it out, make the focused fix there, commit, then `gh stack rebase --upstack` (or `git rebase --update-refs` without the extension) and verify upward. Do not fold lower-layer fixes into the top layer.
- During local review, missing branch-local release intent for public trail additions/removals, visibility transitions, input/output changes, or surface exposure changes is a P2 release-quality blocker. Identify the owning branch, add the changeset or explicit no-release reason there, restack, and re-run `bun run changeset:check` or `trails release check --json` upward.
- `gh stack` works across linked worktrees in one clone: all worktrees share one stack state, mutations are serialized, and `gh stack rebase` / `gh stack sync` update clean worktrees in place while refusing dirty or busy ones. Git still forbids checking out one branch in two worktrees, so do not leave a lane branch checked out anywhere a fresh agent worktree will need it; a worker that finds its lane captive should branch from `main` at the same commit and say so.
- Worker worktrees build their own layers (`gh stack add`, `git commit`, `gh stack push`, `gh stack view`) and do not run `gh stack sync`, `gh stack rebase` without `--upstack`, `gh stack modify`, `gh stack unstack`, or `gh stack merge`. `gh stack sync` fetches, fast-forwards trunk, rebases every layer, pushes, and can prune, so stack-wide syncing, restructuring, pruning, and merging happen from the main workspace by the stack owner.
- Every PR in a GitHub stack is evaluated against the stack's base (normally `main`): required checks, reviews, and CI run as if each layer targeted `main`. Merging a layer requires every layer below it to pass too, and the stack must have linear history; run `gh stack rebase` (or **Rebase stack** on GitHub) when it does not.
- To adopt a standalone agent-created PR into a stack, verify its GitHub base and head, raw ancestry, and clean worktrees, then `gh stack link <existing-layers...> <pr>` (or `gh stack link <stack-number> <pr>` to append). `gh stack link` corrects mismatched bases. Merge only with explicit authority.
- An agent-produced stack does not merge until a fresh-context verification pass has checked it against written acceptance criteria from the request, plan, issue, ADR, or specification — quoted evidence with file and line, "unable to verify" acceptable, invented citations a hard failure. Green CI plus evidence-shaped output is not verification.

## Subagent Rules

The coordinating agent assigns subagent ownership and source-control authority. Agent type alone grants no write authority.

- Subagents may read, edit assigned files, run checks, and report results.
- A subagent may perform Git or `gh stack` writes only when the coordinating agent explicitly delegates the worktree, branch or stack, scope, and permitted operations.
- Without explicit source-control delegation, keep Git and `gh stack` read-only.
- Before mutating source control, verify the active worktree, branch, stack ownership, and preserved changes. Do not cross another agent's assigned scope or undo its work.
- Merge, publish, release, deployment, tracker or PR mutation, and external messaging still require explicit delegation within authority the user granted.
- The coordinating agent owns conflict avoidance and integration unless it delegates those responsibilities explicitly.

### Brief Discipline

Two principles gate whether a subagent dispatch produces usable findings versus fabricated output. Apply both.

#### Principle 1: Concrete anchors beat semantic descriptions

Briefs should name the artifacts the subagent must read, not just the semantics it should produce. Paraphrasing source code, types, or conventions leaves room for the subagent to invent what those artifacts contain.

##### 1.1 Pin the data shape

When the task involves subtle data structures or framework types, name the canonical declaration and file:line in the brief. Do not rely on prose like "render the trace as a tree" when the exact `TraceRecord` fields matter. Pin the field names, discriminants, and source type before asking for implementation or review.

##### 1.2 Port from a named source and line

When the task ports behavior from existing code, name the source helper and line range. A brief that says "implement partial matching" is weaker than one that says "port the semantics of `assertSubset` and `findObjectMatch` from `packages/testing/src/assertions.ts:<line>`." The named source makes alignment testable instead of aspirational.

##### 1.3 Name the narrowing or type-guard pattern

When the codebase has converged patterns, cite them. Examples include `instanceof TrailsError` for error narrowing, `isPlainObject` from `@ontrails/core` for object guards, or established casts in test fixtures. Without the pattern anchor, subagents tend to produce locally plausible but inconsistent checks.

#### Principle 2: Unknowns demand grounding, not invention

When the subagent cannot verify something, the correct output is an explicit unknown, not a plausible guess.

##### 2.1 Scope-fit

Before dispatching, ask whether the task can be expressed as bounded predicates over known artifacts, where "predicate fails" and "artifact missing" are both legible answers. If the task is "look around and tell me what you find," keep it in the main context or break it into bounded predicates first.

##### 2.2 Anti-fabrication framing

Briefs should say that "unable to verify" is acceptable and invented references are not. A subagent that cannot cite a claim should report that gap and continue or stop, depending on the brief. Inventing file paths, line numbers, branch descriptions, or source content is a hard failure.

##### 2.3 Quote, do not paraphrase

Every claim about file contents should include a verbatim quote with file path and line range when the task is evidentiary. If the subagent cannot quote the exact text, it should report "unable to quote" rather than approximate from memory.

#### How the principles compose

Anchor what you can; ground the rest. Principle 1 reduces the unknown surface area before dispatch. Principle 2 handles the residue when an otherwise bounded task hits missing or ambiguous evidence.

#### Operational constraints

Use these constraints alongside the two principles:

- Do not ask subagents to create their own task lists. The main agent owns task tracking.
- State whether source control is read-only or delegated. When delegated, name the exact worktree, branch or stack, scope, and permitted operations.
- Specify exact write targets when a subagent is allowed to write findings.
- Name known pre-existing noise upfront so subagents do not rediscover unrelated issues.

## Releasing

All `@ontrails/*` packages are versioned in lockstep using [Changesets](https://github.com/changesets/changesets). Normal 0.x releases use `latest`; follow the exact consumer pins and published-release checks in [Getting Started](docs/start/getting-started.md). Within 0.x, patches preserve compatibility and minors may carry documented breaking changes. A future 1.0 release requires an explicit release-owner decision. We use Changesets only for versioning and changelogs, not `changeset publish`. The repo release flow packs and validates each package with Bun, then publishes that resolved tarball through npm. GitHub releases use npm trusted publishing; local credentialed publication remains the bootstrap and recovery path for first-time packages and dist-tag repairs. Do not invoke `npm publish` directly.

```bash
# 1. Add a changeset (or create .changeset/<name>.md manually)
bunx changeset add

# 2. Version
bun run version:packages

# 3. Validate the generated version branch before its PR
bun run publish:check
bun run publish:registry-check
```

Stage only the generated version files, commit and push the version branch as a single (unstacked) draft PR, and merge it after CI and review are clean. After merge, follow the [release policy](docs/releases/release-rules-check.md#generated-release-pr-policy) for automatic or explicitly dispatched manual publication through npm trusted publishing. Run `bun run publish:packages` locally only for first-time package bootstrap or explicit incident recovery.

Every PR that changes publishable `@ontrails/*` package contents must satisfy branch-local release rules. The normal intent source is a `.changeset/*.md` entry for the affected package. The compatibility `release:none` label/flag is allowed only when the branch truly does not ship user-visible package content, and the PR, issue, or handoff explains why. The CI release check reads the GitHub PR file list, so stacked PRs are checked against their immediate PR diff rather than the whole stack. Public trail additions/removals, visibility transitions, input schema changes, output schema changes, or surface exposure changes are release facts and need the same branch-local intent. Fix missing release intent on the owning stack layer; do not paper over lower-branch release gaps with a top-stack cleanup changeset.

The initial `1.0.0` to `0.2.0` source reset is a reviewed, one-time transition; it uses `channel:stable` and `publish:manual`, with no ordinary release-size label. Prerelease mode has already exited, so do not repeat `changeset pre exit` for this cutover. [ADR-0047](docs/adr/0047-stable-release-line-discipline.md) owns the 0.x and eventual 1.x doctrine; the [Stable Cutover Runbook](docs/releases/stable-cutover.md) owns the procedure. Existing consumers need the [temporary manifest bridge](docs/releases/migrate-to-0x.md) because their old 1.0 ranges cannot resolve down to 0.x.

`bun run publish:check` auto-discovers every non-private workspace, topo-sorts by `workspace:` dep edges, runs `bun pm pack --dry-run` per package (required because `npm pack` does not resolve `catalog:`), and asserts the packed `package.json` contains no unresolved `workspace:` or `catalog:` ranges. It also verifies first-party `workspace:` ranges pack to the current lockstep package versions, so generated release PRs cannot merge with stale `bun.lock` workspace metadata. `bun run publish:registry-check` performs read-only registry/dist-tag probes before publication; missing packages are reported as first-time package candidates. After publishing, use `bun run publish:registry-check:published` to require every package and expected dist-tag to be present. `bun run publish:packages` preflights the complete selected package set before mutation, packs each package with Bun, and publishes the resolved tarball through npm using the explicit dist-tag from `.changeset/pre.json` (falling back to `latest` outside prerelease mode). Packages intentionally ship source `.ts` files while their `exports` map points at `src`; test files, `dist`, `.turbo`, and `*.tsbuildinfo` should stay out of the published tarballs.

## Testing

- `bun:test` is the test runner.
- Follow TDD when the work is substantial: red, green, refactor.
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
