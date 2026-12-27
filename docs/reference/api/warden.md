<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/warden` exports

Convention rules, drift detection and CI output for Trails apps.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/warden) for full types.

## `@ontrails/warden`

### `@ontrails/warden` functions

| Name | Call | Description |
| --- | --- | --- |
| [`assertAppModuleOpensNoCli`](../../../packages/warden/src/app-module.ts) | `assertAppModuleOpensNoCli(modulePath): void` | Refuse an app module that opens a command line surface when it is imported. |
| [`buildWardenAgentGuide`](../../../packages/warden/src/guide.ts) | `buildWardenAgentGuide(manifest): WardenAgentGuide` | Build a shorter rule guide for agents, with instructions on how to use it. |
| [`buildWardenGuideManifest`](../../../packages/warden/src/guide.ts) | `buildWardenGuideManifest(): WardenGuideManifest` | Build the guide manifest for the built-in Warden rules, sorted by rule id. |
| [`checkDrift`](../../../packages/warden/src/drift.ts) | `checkDrift(rootDir, topo?, options?): Promise<DriftResult>` | Check whether the committed trails.lock is stale compared to the current topology. |
| [`clearImplementationReturnsResultCache`](../../../packages/warden/src/rules/implementation-returns-result.ts) | `clearImplementationReturnsResultCache(): void` | Clear the module-level cache used by the `implementation-returns-result` rule to remember which exported names on a target file carry a `Result<...>` return annotation. |
| [`collectImportResolutionsForFile`](../../../packages/warden/src/resolve.ts) | `collectImportResolutionsForFile(options): readonly WardenImportResolution[]` | Return the resolution of every import found in one source file. |
| [`collectImportSpecifiers`](../../../packages/warden/src/resolve.ts) | `collectImportSpecifiers(filePath, sourceCode): readonly WardenImportSpecifier[]` | Return every module specifier a source file imports, re-exports, or requires. |
| [`createWardenResolver`](../../../packages/warden/src/resolve.ts) | `createWardenResolver(options?): WardenProjectResolver` | Create an import resolver for the files under one root directory. |
| [`formatGitHubAnnotations`](../../../packages/warden/src/formatters.ts) | `formatGitHubAnnotations(report): string` | Produce GitHub Actions workflow command annotations, one per diagnostic. |
| [`formatGovernedVocabularyTransitionGuide`](../../../packages/warden/src/rules/retired-vocabulary.ts) | `formatGovernedVocabularyTransitionGuide(transitions?): string` | Return vocabulary transitions as a Markdown list. |
| [`formatJson`](../../../packages/warden/src/formatters.ts) | `formatJson(report): string` | Produce a structured JSON string from the report. |
| [`formatSummary`](../../../packages/warden/src/formatters.ts) | `formatSummary(report): string` | Produce a concise markdown summary suitable for a GitHub job summary or PR comment. |
| [`formatWardenCommandOutput`](../../../packages/warden/src/command.ts) | `formatWardenCommandOutput(report): string` | Return a Warden report as text in the format the run's config selected. |
| [`formatWardenGuide`](../../../packages/warden/src/guide.ts) | `formatWardenGuide(manifest, format): string` | Return a guide manifest as Markdown, agent JSON, or manifest JSON. |
| [`formatWardenGuideMarkdown`](../../../packages/warden/src/guide.ts) | `formatWardenGuideMarkdown(manifest): string` | Return a guide manifest as a Markdown document with one section per rule. |
| [`formatWardenReport`](../../../packages/warden/src/cli.ts) | `formatWardenReport(report): string` | Format a warden report as a human-readable string. |
| [`getGovernedVocabularyTransition`](../../../packages/warden/src/rules/retired-vocabulary.ts) | `getGovernedVocabularyTransition(id): GovernedVocabularyTransition \| undefined` | Return the built-in vocabulary transition with an id, or undefined. |
| [`getWardenRuleMetadata`](../../../packages/warden/src/rules/metadata.ts) | `getWardenRuleMetadata(rule): WardenRuleMetadata \| null` | Return a Warden rule's metadata, given the rule or its name. |
| [`isDraftMarkedFile`](../../../packages/warden/src/draft.ts) | `isDraftMarkedFile(filePath): boolean` | Check whether a file name carries a draft marker. |
| [`isWardenDevPermitTestScanTarget`](../../../packages/warden/src/rules/scan.ts) | `isWardenDevPermitTestScanTarget(filePath): boolean` | Check whether a path is a test file that Warden scans for the development permit flag. |
| [`isWardenInfrastructureScanTarget`](../../../packages/warden/src/rules/scan.ts) | `isWardenInfrastructureScanTarget(filePath): boolean` | Check whether a path is a declaration file, dependency, build output, or Git data that Warden skips. |
| [`isWardenSourceScanTarget`](../../../packages/warden/src/rules/scan.ts) | `isWardenSourceScanTarget(filePath): boolean` | Whether a root-relative path should receive Warden committed-source checks. |
| [`isWardenTestScanTarget`](../../../packages/warden/src/rules/scan.ts) | `isWardenTestScanTarget(filePath): boolean` | Check whether a root-relative path is a test file. |
| [`listGovernedVocabularyTransitions`](../../../packages/warden/src/rules/retired-vocabulary.ts) | `listGovernedVocabularyTransitions(): readonly GovernedVocabularyTransition[]` | Return the built-in vocabulary transitions. |
| [`listWardenRuleMetadata`](../../../packages/warden/src/rules/metadata.ts) | `listWardenRuleMetadata(): readonly (readonly [ BuiltinWardenRuleName, WardenRuleMetadata, ])[]` | Return each built-in Warden rule name paired with its metadata. |
| [`loadProjectWardenRules`](../../../packages/warden/src/project-rules.ts) | `loadProjectWardenRules(rootDir): Promise<ProjectWardenRules>` | Load the Warden rules an app keeps in `.trails/rules.ts` or `.trails/rules/*.ts`. |
| [`loadWardenConfig`](../../../packages/warden/src/command.ts) | `loadWardenConfig(options): Promise<WardenConfigLoadResult>` | Load the `warden` section of an app's Trails config. |
| [`parseWardenCommandArgs`](../../../packages/warden/src/command.ts) | `parseWardenCommandArgs(args): ParsedWardenCommand` | Parse Warden command line arguments into config overrides and run options. |
| [`requireGovernedVocabularyTransition`](../../../packages/warden/src/rules/retired-vocabulary.ts) | `requireGovernedVocabularyTransition(id): GovernedVocabularyTransition` | Return the built-in vocabulary transition with an id. |
| [`resolveWardenConfig`](../../../packages/warden/src/config.ts) | `resolveWardenConfig(options?): WardenConfigResolution` | Merge defaults, config file, environment, and command line settings for a Warden run. |
| [`resolveWardenTopoTargets`](../../../packages/warden/src/command.ts) | `resolveWardenTopoTargets(options): Promise<ResolvedTopoTargets>` | Load the app topos that topo-aware Warden rules inspect. |
| [`runProjectWardenRules`](../../../packages/warden/src/trails/run.ts) | `runProjectWardenRules(options?): readonly WardenDiagnostic[]` | Run project-wide built-in Warden diagnostics once for one project context. |
| [`runTopoAwareWardenTrails`](../../../packages/warden/src/trails/run.ts) | `runTopoAwareWardenTrails(topo, options?): Promise<readonly WardenDiagnostic[]>` | Run the built-in topo-aware warden rule trails once against a resolved topo. |
| [`runWarden`](../../../packages/warden/src/cli.ts) | `runWarden(options?): Promise<WardenReport>` | Run all warden checks and return a structured report. |
| [`runWardenAdapterChecks`](../../../packages/warden/src/adapter-check.ts) | `runWardenAdapterChecks(rootDir): readonly WardenDiagnostic[]` | Check a workspace's adapter packages and return findings as Warden diagnostics. |
| [`runWardenCommand`](../../../packages/warden/src/command.ts) | `runWardenCommand(options): Promise<WardenCommandResult>` | Run Warden from command line arguments and return the result without printing or exiting. |
| [`runWardenTrails`](../../../packages/warden/src/trails/run.ts) | `runWardenTrails(filePath, sourceCode, options?): Promise<readonly WardenDiagnostic[]>` | Run the built-in source rules against one file. |
| [`stripDraftFileMarkers`](../../../packages/warden/src/draft.ts) | `stripDraftFileMarkers(fileName): string` | Return a file name without its draft marker. |
| [`wrapRule`](../../../packages/warden/src/trails/wrap-rule.ts) | `wrapRule(options): Trail<ProjectAwareRuleInput, RuleOutput>`<br>`wrapRule(options): Trail<RuleInput, RuleOutput>` | Wrap an existing `WardenRule` as a trail with typed input/output. |
| [`wrapTopoRule`](../../../packages/warden/src/trails/wrap-rule.ts) | `wrapTopoRule(options): Trail<TopoAwareRuleInput, RuleOutput>` | Wrap an existing `TopoAwareWardenRule` as a trail. |

### `@ontrails/warden` values

| Name | Kind | Description |
| --- | --- | --- |
| [`DRAFT_FILE_PREFIX`](../../../packages/warden/src/draft.ts) | `'_draft.'` | File name prefix that marks a whole file as draft state. |
| [`DRAFT_FILE_SEGMENT`](../../../packages/warden/src/draft.ts) | `'.draft.'` | File name segment that marks an otherwise normal file as holding draft state. |
| [`activationOrphanTrail`](../../../packages/warden/src/trails/activation-orphan.trail.ts) | trail | Warden rule trail that reports trails activated by a signal that nothing in the topo produces. |
| [`activationSourceIdGrammarTrail`](../../../packages/warden/src/trails/activation-source-id-grammar.trail.ts) | trail | Warden rule trail that checks schedule, webhook, queue and signal ids. |
| [`adapterCheckRuleName`](../../../packages/warden/src/adapter-check.ts) | `'adapter-check'` | Rule name on every diagnostic from `runWardenAdapterChecks`. |
| [`assertedPermitBesideNetworkSurfaceTrail`](../../../packages/warden/src/trails/asserted-permit-beside-network-surface.trail.ts) | trail | Warden rule trail that reports files that set up an asserted permit and also mount a network surface. |
| [`builtinWardenRuleMetadata`](../../../packages/warden/src/rules/metadata.ts) | constant | Metadata for each built-in Warden rule, keyed by rule name. |
| [`capturedKernelTrail`](../../../packages/warden/src/trails/captured-kernel.trail.ts) | trail | Warden rule trail that reports public subpaths that re-export internal code other packages rely on. |
| [`circularRefsTrail`](../../../packages/warden/src/trails/circular-refs.trail.ts) | trail | Warden rule trail that reports entities whose references form a cycle. |
| [`cliCommandRouteCoherenceTrail`](../../../packages/warden/src/trails/cli-command-route-coherence.trail.ts) | trail | Warden rule trail that reports CLI commands and aliases that collide or target the wrong trail. |
| [`composesDeclarationsTrail`](../../../packages/warden/src/trails/composes-declarations.trail.ts) | trail | Warden rule trail that reports mismatches between `ctx.compose()` calls and declared `composes`. |
| [`contextNoSurfaceTypesTrail`](../../../packages/warden/src/trails/context-no-surface-types.trail.ts) | trail | Warden rule trail that reports trail files that import surface-specific modules or types. |
| [`deadInternalTrailTrail`](../../../packages/warden/src/trails/dead-internal-trail.trail.ts) | trail | Warden rule trail that reports internal trails that no topo, composition, or activation reaches. |
| [`deadPublicTrailTrail`](../../../packages/warden/src/trails/dead-public-trail.trail.ts) | trail | Warden rule trail that reports exported public trails that no topo, composition, or activation reaches. |
| [`defaultWardenResolveOptions`](../../../packages/warden/src/resolve.ts) | constant | Module resolution options that `createWardenResolver` starts from. |
| [`deprecationWithoutGuidanceTrail`](../../../packages/warden/src/trails/deprecation-without-guidance.trail.ts) | trail | Warden rule trail that reports deprecated trail versions with no successor, migration, or note. |
| [`diagnosticSchema`](../../../packages/warden/src/trails/schema.ts) | Zod schema | A single diagnostic emitted by a warden rule trail. |
| [`draftFileMarkingTrail`](../../../packages/warden/src/trails/draft-file-marking.trail.ts) | trail | Warden rule trail that reports files whose draft file name marker does not match their contents. |
| [`draftVisibleDebtTrail`](../../../packages/warden/src/trails/draft-visible-debt.trail.ts) | trail | Warden rule trail that reports draft ids that remain in source. |
| [`dryRunDirectWriteTrail`](../../../packages/warden/src/trails/dry-run-direct-write.trail.ts) | trail | Warden rule trail that reports direct writes in trails whose dry run comes from their resources. |
| [`duplicateExportedSymbolTrail`](../../../packages/warden/src/trails/duplicate-exported-symbol.trail.ts) | trail | Warden rule trail that reports symbol names exported by more than one first-party package. |
| [`duplicatePublicContractTrail`](../../../packages/warden/src/trails/duplicate-public-contract.trail.ts) | trail | Warden rule trail that reports public trails that share the same contract under different ids. |
| [`entityExistsTrail`](../../../packages/warden/src/trails/entity-exists.trail.ts) | trail | Warden rule trail that reports trails that declare an entity with no known definition. |
| [`errorMappingCompletenessTrail`](../../../packages/warden/src/trails/error-mapping-completeness.trail.ts) | trail | Warden rule trail that reports surface error mappers that miss an error category. |
| [`exampleValidTrail`](../../../packages/warden/src/trails/example-valid.trail.ts) | trail | Warden rule trail that reports entity examples that do not match the entity schema. |
| [`firesDeclarationsTrail`](../../../packages/warden/src/trails/fires-declarations.trail.ts) | trail | Warden rule trail that reports mismatches between `ctx.fire()` calls and declared `fires`. |
| [`forkWithoutPreservedImplementationTrail`](../../../packages/warden/src/trails/fork-without-preserved-implementation.trail.ts) | trail | Warden rule trail that reports historical trail versions with neither `transpose` nor an `implementation`. |
| [`governedSymbolResidueTrail`](../../../packages/warden/src/trails/governed-symbol-residue.trail.ts) | trail | Warden rule trail that reports retired identifiers still in code and renames missing Regrade history. |
| [`governedVocabularyFileRenameSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for a file rename that belongs to a vocabulary transition. |
| [`governedVocabularyHistoryProvenanceSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for the provenance a Regrade run records for a vocabulary transition. |
| [`governedVocabularyLiteralRenameSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for a string literal rename in a vocabulary transition. |
| [`governedVocabularyPermutationWatchTrail`](../../../packages/warden/src/trails/governed-vocabulary-permutation-watch.trail.ts) | trail | Warden rule trail that reports unclassified forms of a retired term found in Regrade history. |
| [`governedVocabularyPreserveRuleSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for a pattern that a vocabulary transition leaves unchanged. |
| [`governedVocabularyProvenancePolicySchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for a vocabulary transition's provenance requirement. |
| [`governedVocabularyRegistrySchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for a list of vocabulary transitions with unique ids and source terms. |
| [`governedVocabularyScopeSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for the paths a vocabulary transition applies to. |
| [`governedVocabularySymbolRenameSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for a code identifier rename in a vocabulary transition. |
| [`governedVocabularyTargetSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for the replacement that a vocabulary transition moves to. |
| [`governedVocabularyTransitionSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | Schema for one vocabulary transition, from retired term to replacement. |
| [`governedVocabularyTransitionStatuses`](../../../packages/warden/src/rules/retired-vocabulary.ts) | constant | Every status a vocabulary transition can have. |
| [`governedVocabularyTransitions`](../../../packages/warden/src/rules/retired-vocabulary.ts) | constant | Built-in vocabulary transitions that Warden and Regrade work from. |
| [`implementationReturnsResultTrail`](../../../packages/warden/src/trails/implementation-returns-result.trail.ts) | trail | Warden rule trail that reports implementations that return something other than a `Result`. |
| [`incompleteAccessorForStandardOpTrail`](../../../packages/warden/src/trails/incomplete-accessor-for-standard-op.trail.ts) | trail | Warden rule trail that reports CRUD trails whose resource accessor lacks a method they call. |
| [`incompleteCrudTrail`](../../../packages/warden/src/trails/incomplete-crud.trail.ts) | trail | Warden rule trail that reports entities whose CRUD factories cover only some of the standard operations. |
| [`intentPropagationTrail`](../../../packages/warden/src/trails/intent-propagation.trail.ts) | trail | Warden rule trail that reports read trails that compose a write or destroy trail. |
| [`layerFieldNameDriftTrail`](../../../packages/warden/src/trails/layer-field-name-drift.trail.ts) | trail | Warden rule trail that reports surface packages that keep their own list of reserved layer field names. |
| [`libraryRenderCoherenceTrail`](../../../packages/warden/src/trails/library-render-coherence.trail.ts) | trail | Warden rule trail that reports library exports that collide or target a trail that does not exist. |
| [`markerSchemaUnsupportedTrail`](../../../packages/warden/src/trails/marker-schema-unsupported.trail.ts) | trail | Warden rule trail that reports versioned trail schemas that version markers cannot represent. |
| [`missingReconcileTrail`](../../../packages/warden/src/trails/missing-reconcile.trail.ts) | trail | Warden rule trail that reports versioned store tables with CRUD trails but no reconcile trail. |
| [`missingVisibilityTrail`](../../../packages/warden/src/trails/missing-visibility.trail.ts) | trail | Warden rule trail that reports public trails that only work when another trail composes them. |
| [`noDestructuredComposeTrail`](../../../packages/warden/src/trails/no-destructured-compose.trail.ts) | trail | Warden rule trail that reports implementations that destructure `compose` from the context. |
| [`noDevPermitInSourceTrail`](../../../packages/warden/src/trails/no-dev-permit-in-source.trail.ts) | trail | Warden rule trail that reports committed files that contain the development permit CLI flag. |
| [`noDirectImplementationCallTrail`](../../../packages/warden/src/trails/no-direct-implementation-call.trail.ts) | trail | Warden rule trail that reports direct calls to a trail's `.implementation()`. |
| [`noLegacyCliAliasExportTrail`](../../../packages/warden/src/trails/no-legacy-cli-alias-export.trail.ts) | trail | Warden rule trail that reports app modules that still export the removed CLI alias maps. |
| [`noLegacyLayerImportsTrail`](../../../packages/warden/src/trails/no-legacy-layer-imports.trail.ts) | trail | Warden rule trail that reports references to layers that were removed from the framework. |
| [`noNativeErrorResultTrail`](../../../packages/warden/src/trails/no-native-error-result.trail.ts) | trail | Warden rule trail that reports `Result.err()` calls that carry a native `Error`. |
| [`noRedundantResultErrorWrapTrail`](../../../packages/warden/src/trails/no-redundant-result-error-wrap.trail.ts) | trail | Warden rule trail that reports code that wraps a `Result`'s error again instead of returning that `Result`. |
| [`noRetiredCrossVocabularyTrail`](../../../packages/warden/src/trails/no-retired-cross-vocabulary.trail.ts) | trail | Warden rule trail that reports composition terms that were retired in favor of `compose`. |
| [`noSyncResultAssumptionTrail`](../../../packages/warden/src/trails/no-sync-result-assumption.trail.ts) | trail | Warden rule trail that reports uses of an `.implementation()` result before it is awaited. |
| [`noThrowInDetourRecoverTrail`](../../../packages/warden/src/trails/no-throw-in-detour-recover.trail.ts) | trail | Warden rule trail that reports `throw` statements in detour `recover` functions. |
| [`noThrowInImplementationTrail`](../../../packages/warden/src/trails/no-throw-in-implementation.trail.ts) | trail | Warden rule trail that reports `throw` statements in implementations. |
| [`noTopLevelSurfaceTrail`](../../../packages/warden/src/trails/no-top-level-surface.trail.ts) | trail | Warden rule trail that reports modules that export a topo and open a surface on import. |
| [`onReferencesExistTrail`](../../../packages/warden/src/trails/on-references-exist.trail.ts) | trail | Warden rule trail that reports trails whose `on` names a signal with no known definition. |
| [`orphanedSignalTrail`](../../../packages/warden/src/trails/orphaned-signal.trail.ts) | trail | Warden rule trail that reports store tables with a change signal that no trail consumes. |
| [`ownerRenderParityTrail`](../../../packages/warden/src/trails/owner-render-parity.trail.ts) | trail | Warden rule trail that reports HTTP method maps that do not match the trail intents core defines. |
| [`pendingForceTrail`](../../../packages/warden/src/trails/pending-force.trail.ts) | trail | Warden rule trail that reports forced breaking changes still recorded in the topo graph. |
| [`permitGovernanceTrail`](../../../packages/warden/src/trails/permit-governance.trail.ts) | trail | Warden rule trail that reports missing permits, malformed scopes, and scopes that composition needs. |
| [`preferSchemaInferenceTrail`](../../../packages/warden/src/trails/prefer-schema-inference.trail.ts) | trail | Warden rule trail that reports field overrides that only repeat what the input schema already says. |
| [`projectAwareRuleInput`](../../../packages/warden/src/trails/schema.ts) | Zod schema | Input for project-aware rule trails, which need facts from other files. |
| [`publicExportExampleCoverageTrail`](../../../packages/warden/src/trails/public-export-example-coverage.trail.ts) | trail | Warden rule trail that reports framework exports whose doc comment has no `@example`. |
| [`publicInternalDeepImportsTrail`](../../../packages/warden/src/trails/public-internal-deep-imports.trail.ts) | trail | Warden rule trail that reports code and docs that reach past an `@ontrails` package's public exports. |
| [`publicOutputSchemaTrail`](../../../packages/warden/src/trails/public-output-schema.trail.ts) | trail | Warden rule trail that reports surface-eligible trails that declare no output schema. |
| [`publicUnionOutputDiscriminantsTrail`](../../../packages/warden/src/trails/public-union-output-discriminants.trail.ts) | trail | Warden rule trail that reports public output unions with no literal field that tells the branches apart. |
| [`readIntentFiresTrail`](../../../packages/warden/src/trails/read-intent-fires.trail.ts) | trail | Warden rule trail that reports read trails that declare `fires`. |
| [`referenceExistsTrail`](../../../packages/warden/src/trails/reference-exists.trail.ts) | trail | Warden rule trail that reports entity fields that reference an entity with no known definition. |
| [`resolvedImportBoundaryTrail`](../../../packages/warden/src/trails/resolved-import-boundary.trail.ts) | trail | Warden rule trail that reports imports that bypass another package's public exports. |
| [`resourceDeclarationsTrail`](../../../packages/warden/src/trails/resource-declarations.trail.ts) | trail | Warden rule trail that reports mismatches between resource access and declared `resources`. |
| [`resourceExistsTrail`](../../../packages/warden/src/trails/resource-exists.trail.ts) | trail | Warden rule trail that reports trails that declare a resource with no known definition. |
| [`resourceIdGrammarTrail`](../../../packages/warden/src/trails/resource-id-grammar.trail.ts) | trail | Warden rule trail that reports resource ids that contain the reserved `:` scope separator. |
| [`resourceMockCoverageTrail`](../../../packages/warden/src/trails/resource-mock-coverage.trail.ts) | trail | Warden rule trail that reports resources with neither a `mock` nor an `unmockable` reason. |
| [`ruleInput`](../../../packages/warden/src/trails/schema.ts) | Zod schema | Input accepted by every warden rule trail. |
| [`ruleOutput`](../../../packages/warden/src/trails/schema.ts) | Zod schema | Output returned by every warden rule trail. |
| [`scheduledDestroyIntentTrail`](../../../packages/warden/src/trails/scheduled-destroy-intent.trail.ts) | trail | Warden rule trail that reports destroy trails that run on a schedule. |
| [`shapeCloneTrail`](../../../packages/warden/src/trails/shape-clone.trail.ts) | trail | Warden rule trail that reports one object shape exported by several published packages under different names. |
| [`signalGraphCoachingTrail`](../../../packages/warden/src/trails/signal-graph-coaching.trail.ts) | trail | Warden rule trail that reports signals that are unused or that no trail consumes. |
| [`staticResourceAccessorPreferenceTrail`](../../../packages/warden/src/trails/static-resource-accessor-preference.trail.ts) | trail | Warden rule trail that reports `ctx.resource()` lookups that could use `resource.from(ctx)`. |
| [`surfaceOverlayCoherenceTrail`](../../../packages/warden/src/trails/surface-overlay-coherence.trail.ts) | trail | Warden rule trail that reports surface overlay bindings that match no trail, overlap, or shadow an entry. |
| [`surfaceTrailheadCoherenceTrail`](../../../packages/warden/src/trails/surface-trailhead-coherence.trail.ts) | trail | Warden rule trail that reports trailhead maps that overlap, widen visibility, or use dynamic selectors. |
| [`topoAwareRuleInput`](../../../packages/warden/src/trails/schema.ts) | Zod schema | Input for topo-aware warden rule trails. |
| [`trailForkCoachingTrail`](../../../packages/warden/src/trails/trail-fork-coaching.trail.ts) | trail | Warden rule trail that reports trails that branch on an `action` or `operation` input. |
| [`trailheadOverrideDivergenceTrail`](../../../packages/warden/src/trails/trailhead-override-divergence.trail.ts) | trail | Warden rule trail that reports MCP trailhead maps that differ from the authored surface overlay. |
| [`undeclaredDryRunReadTrail`](../../../packages/warden/src/trails/undeclared-dry-run-read.trail.ts) | trail | Warden rule trail that reports `ctx.dryRun` reads in trails that do not support dry run. |
| [`unmaterializedActivationSourceTrail`](../../../packages/warden/src/trails/unmaterialized-activation-source.trail.ts) | trail | Warden rule trail that reports activation sources that cannot be delivered. |
| [`unreachableDetourShadowingTrail`](../../../packages/warden/src/trails/unreachable-detour-shadowing.trail.ts) | trail | Warden rule trail that reports detours that can never run because an earlier one matches first. |
| [`validDescribeRefsTrail`](../../../packages/warden/src/trails/valid-describe-refs.trail.ts) | trail | Warden rule trail that reports `@see` references in schema descriptions that name no known trail. |
| [`validDetourContractTrail`](../../../packages/warden/src/trails/valid-detour-contract.trail.ts) | trail | Warden rule trail that reports detours without an error class in `on` or a callable `recover`. |
| [`versionGapTrail`](../../../packages/warden/src/trails/version-gap.trail.ts) | trail | Warden rule trail that reports trails with a missing or duplicated version number. |
| [`versionPinnedComposeTrail`](../../../packages/warden/src/trails/version-pinned-compose.trail.ts) | trail | Warden rule trail that reports `ctx.compose()` calls that pin a trail version. |
| [`versionWithoutExamplesTrail`](../../../packages/warden/src/trails/version-without-examples.trail.ts) | trail | Warden rule trail that reports live historical trail versions that have no examples. |
| [`wardenConfigSchema`](../../../packages/warden/src/config.ts) | Zod schema | Schema for the `warden` section of a Trails config. |
| [`wardenDepthValues`](../../../packages/warden/src/config.ts) | constant | Accepted values for the Warden `depth` setting. |
| [`wardenDraftsValues`](../../../packages/warden/src/config.ts) | constant | Accepted values for the Warden `drafts` setting. |
| [`wardenExportSymmetryTrail`](../../../packages/warden/src/trails/warden-export-symmetry.trail.ts) | trail | Warden rule trail that reports Warden rules and exported rule trails that do not match up. |
| [`wardenFailOnValues`](../../../packages/warden/src/config.ts) | constant | Accepted values for the Warden `failOn` setting. |
| [`wardenFixClasses`](../../../packages/warden/src/rules/metadata.ts) | constant | Every kind of change a Warden fix can make. |
| [`wardenFixSafeties`](../../../packages/warden/src/rules/metadata.ts) | constant | Every safety level a Warden fix can declare. |
| [`wardenFormatValues`](../../../packages/warden/src/config.ts) | constant | Accepted values for the Warden `format` setting. |
| [`wardenGuideFormatValues`](../../../packages/warden/src/guide.ts) | constant | Accepted output formats for the Warden rule guide. |
| [`wardenLockValues`](../../../packages/warden/src/config.ts) | constant | Accepted values for the Warden `lock` setting. |
| [`wardenRuleConcerns`](../../../packages/warden/src/rules/metadata.ts) | constant | Every concern a Warden rule can be grouped under. |
| [`wardenRuleLifecycleStates`](../../../packages/warden/src/rules/metadata.ts) | constant | Every lifecycle state a Warden rule can declare. |
| [`wardenRuleScopes`](../../../packages/warden/src/rules/metadata.ts) | constant | Every scope a Warden rule can declare for where it applies. |
| [`wardenRuleTiers`](../../../packages/warden/src/rules/metadata.ts) | constant | Every execution tier a Warden rule can declare. |
| [`wardenRules`](../../../packages/warden/src/rules/index.ts) | constant | All built-in warden rules, keyed by rule name. |
| [`wardenRulesUseAstTrail`](../../../packages/warden/src/trails/warden-rules-use-ast.trail.ts) | trail | Warden rule trail that reports Warden rules that scan source text instead of the parsed syntax tree. |
| [`wardenTopo`](../../../packages/warden/src/trails/topo.ts) | constant | Topo collecting all warden rule trails. |
| [`wardenTopoRules`](../../../packages/warden/src/rules/index.ts) | constant | Built-in topo-aware warden rules, keyed by rule name. |
| [`webhookRouteCollisionTrail`](../../../packages/warden/src/trails/webhook-route-collision.trail.ts) | trail | Warden rule trail that reports webhook routes that collide with each other or with a trail route. |
| [`workspaceLockOwnershipTrail`](../../../packages/warden/src/trails/workspace-lock-ownership.trail.ts) | trail | Warden rule trail that reports `trails.lock` files that no configured app owns. |

### `@ontrails/warden` types

| Name | Description |
| --- | --- |
| [`BuiltinWardenRuleName`](../../../packages/warden/src/rules/metadata.ts) | Name of a rule that ships with Warden. |
| [`CheckDriftOptions`](../../../packages/warden/src/drift.ts) | Derive options `checkDrift` accepts so the fresh comparison graph carries the same app-module overlays the committed lock embeds. |
| [`DriftResult`](../../../packages/warden/src/drift.ts) | Result of a drift check comparing committed trails.lock against the current state. |
| [`EffectiveWardenConfig`](../../../packages/warden/src/config.ts) | Warden settings a run uses after every config layer is merged. |
| [`GovernedVocabularyHistoryEvidence`](../../../packages/warden/src/rules/types.ts) | Validated Regrade history for one vocabulary transition. |
| [`GovernedVocabularyHistoryFormJudgment`](../../../packages/warden/src/rules/types.ts) | One compact vocabulary-form judgment preserved in committed Regrade history. |
| [`GovernedVocabularyHistoryIssue`](../../../packages/warden/src/rules/types.ts) | Problem found in a committed Regrade history file. |
| [`GovernedVocabularyHistoryProvenance`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Record of what a Regrade run changed for a vocabulary transition. |
| [`GovernedVocabularyLiteralRename`](../../../packages/warden/src/rules/retired-vocabulary.ts) | String literal that a vocabulary transition replaces, and its replacement. |
| [`GovernedVocabularyPreserveRule`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Text pattern that a vocabulary transition leaves unchanged, with the reason. |
| [`GovernedVocabularyProvenancePolicy`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Whether a vocabulary transition needs committed Regrade history, or why it is exempt. |
| [`GovernedVocabularyScope`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Paths that a vocabulary transition includes, excludes, or treats specially. |
| [`GovernedVocabularySymbolRename`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Code identifier that a vocabulary transition renames, and its new name. |
| [`GovernedVocabularyTarget`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Replacement for a retired term: one new term, or several with guidance on choosing. |
| [`GovernedVocabularyTransition`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Planned, active, or complete move from a retired term to its replacement. |
| [`GovernedVocabularyTransitionInput`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Vocabulary transition as authored, before defaults are filled in. |
| [`ParsedWardenCommand`](../../../packages/warden/src/command.ts) | Config overrides, run options, and problems read from Warden command line arguments. |
| [`ProjectAwareRuleInput`](../../../packages/warden/src/trails/schema.ts) | Source file to check, with facts from the rest of the workspace. |
| [`ProjectAwareWardenRule`](../../../packages/warden/src/rules/types.ts) | A project-aware rule that requires knowledge of all trail IDs. |
| [`ProjectContext`](../../../packages/warden/src/rules/types.ts) | Options for compose-file rules that need knowledge of all trail IDs in a project. |
| [`ProjectWardenRules`](../../../packages/warden/src/project-rules.ts) | Warden rules loaded from an app's own rule files, with any load diagnostics. |
| [`ResolveWardenConfigOptions`](../../../packages/warden/src/config.ts) | Config layers that `resolveWardenConfig` merges. |
| [`RuleInput`](../../../packages/warden/src/trails/schema.ts) | Path and content of the source file a rule trail checks. |
| [`RuleOutput`](../../../packages/warden/src/trails/schema.ts) | Diagnostics that a rule trail found. |
| [`RunWardenCommandOptions`](../../../packages/warden/src/command.ts) | Options for `runWardenCommand`. |
| [`TopoAwareRuleInput`](../../../packages/warden/src/trails/schema.ts) | Resolved topo a rule trail checks, with an optional topo graph. |
| [`TopoAwareWardenRule`](../../../packages/warden/src/rules/types.ts) | A topo-aware warden rule inspects the compiled runtime trail graph — actual `Trail` objects with resolved types, accessor shapes, detour declarations, `pattern` field values, and other runtime-only data that is unavailable to AST-based rules. |
| [`WardenCommandResult`](../../../packages/warden/src/command.ts) | Exit code, formatted output, and full report from one Warden command run. |
| [`WardenConfig`](../../../packages/warden/src/config.ts) | Warden settings with every default filled in. |
| [`WardenConfigInput`](../../../packages/warden/src/config.ts) | Warden settings as written in the `warden` section of a Trails config. |
| [`WardenConfigLayer`](../../../packages/warden/src/config.ts) | Partial Warden settings that override lower layers, such as command line flags. |
| [`WardenConfigResolution`](../../../packages/warden/src/config.ts) | Merged Warden settings, with a diagnostic for each invalid layer. |
| [`WardenDepth`](../../../packages/warden/src/config.ts) | How far a Warden run looks, from single source files to the resolved topo. |
| [`WardenDiagnostic`](../../../packages/warden/src/rules/types.ts) | A single diagnostic reported by a warden rule. |
| [`WardenDraftsMode`](../../../packages/warden/src/config.ts) | Whether a Warden run includes, excludes, or only checks draft-marked files. |
| [`WardenExpectedAppBinding`](../../../packages/warden/src/command.ts) | App to check, paired with the topo id that app must declare. |
| [`WardenExportedShapeDefinition`](../../../packages/warden/src/rules/types.ts) | An object type or Zod object schema that a published package exports. |
| [`WardenExportedSymbolDefinition`](../../../packages/warden/src/rules/types.ts) | Public exported symbol observed from a first-party package export target. |
| [`WardenFailOn`](../../../packages/warden/src/config.ts) | Lowest diagnostic severity that makes a Warden run fail. |
| [`WardenFix`](../../../packages/warden/src/rules/types.ts) | Per-finding fix metadata attached to a diagnostic. |
| [`WardenFixCapability`](../../../packages/warden/src/rules/types.ts) | Per-rule fix capability, rendered into the guide/manifest. |
| [`WardenFixClass`](../../../packages/warden/src/rules/types.ts) | Transform class a fix belongs to. |
| [`WardenFixEdit`](../../../packages/warden/src/rules/types.ts) | A concrete, half-open source edit `[start, end)` replaced by `replacement`. |
| [`WardenFixSafety`](../../../packages/warden/src/rules/types.ts) | How safe a fix is to apply without human review. |
| [`WardenFixScanTargets`](../../../packages/warden/src/rules/types.ts) | Source targets a fix class can inspect when rendered into downstream tools. |
| [`WardenFormat`](../../../packages/warden/src/config.ts) | Output format for a Warden report. |
| [`WardenGuidance`](../../../packages/warden/src/rules/types.ts) | Structured remediation guidance that can be rendered for humans or rendered into agent-facing manifests without scraping diagnostic prose. |
| [`WardenGuidanceLink`](../../../packages/warden/src/rules/types.ts) | Documentation or reference target for Warden remediation guidance. |
| [`WardenGuideFormat`](../../../packages/warden/src/guide.ts) | Output format for the Warden rule guide. |
| [`WardenGuideManifest`](../../../packages/warden/src/guide.ts) | Machine-readable list of the built-in Warden rules and their guidance. |
| [`WardenImportResolution`](../../../packages/warden/src/resolve.ts) | Where an import leads and whether it leaves the importing package. |
| [`WardenImportResolutionErrorKind`](../../../packages/warden/src/resolve.ts) | Reason an import did not resolve to a file, including runtime built-ins. |
| [`WardenImportSpecifier`](../../../packages/warden/src/resolve.ts) | Module specifier found in a source file, with its line number. |
| [`WardenLockMode`](../../../packages/warden/src/config.ts) | How a Warden run treats the committed `trails.lock`. |
| [`WardenOptions`](../../../packages/warden/src/cli.ts) | Backwards-compatible name for older consumers. |
| [`WardenProjectResolver`](../../../packages/warden/src/resolve.ts) | Import resolver that caches its results for one root directory. |
| [`WardenReport`](../../../packages/warden/src/cli.ts) | Result of a warden run. |
| [`WardenResolverOptions`](../../../packages/warden/src/resolve.ts) | Options for `createWardenResolver`. |
| [`WardenRule`](../../../packages/warden/src/rules/types.ts) | A warden rule analyzes one source file and returns diagnostics. |
| [`WardenRuleConcern`](../../../packages/warden/src/rules/types.ts) | Queryable concern dimension for Warden rule metadata. |
| [`WardenRuleGuideEntry`](../../../packages/warden/src/guide.ts) | What the Warden guide says about one rule. |
| [`WardenRuleLifecycle`](../../../packages/warden/src/rules/types.ts) | Lifecycle metadata for a Warden rule. |
| [`WardenRuleLifecycleState`](../../../packages/warden/src/rules/types.ts) | Lifecycle state for a Warden rule. |
| [`WardenRuleMetadata`](../../../packages/warden/src/rules/types.ts) | Stable metadata used to classify Warden rules before dispatch filtering. |
| [`WardenRuleScope`](../../../packages/warden/src/rules/types.ts) | Context where a Warden rule applies. |
| [`WardenRuleTier`](../../../packages/warden/src/rules/types.ts) | Execution tier for a Warden rule. |
| [`WardenRunOptions`](../../../packages/warden/src/cli.ts) | Options for the shared Warden runner. |
| [`WardenScope`](../../../packages/warden/src/config.ts) | Root-relative path globs that Warden leaves out of a run. |
| [`WardenSeverity`](../../../packages/warden/src/rules/types.ts) | Severity level for warden diagnostics. |
| [`WardenSourceWriter`](../../../packages/warden/src/cli.ts) | Takes a file Warden patched, by absolute path, with its new source and the source the patch started from. |
| [`WardenTopoDriftResult`](../../../packages/warden/src/cli.ts) | Drift evidence for one named topo target before workspace aggregation. |
| [`WardenTopoTarget`](../../../packages/warden/src/cli.ts) | Resolved topo input for Warden runs that govern multiple apps. |

## `@ontrails/warden/resolve`

### `@ontrails/warden/resolve` functions

| Name | Call | Description |
| --- | --- | --- |
| [`collectImportResolutionsForFile`](../../../packages/warden/src/resolve.ts) | `collectImportResolutionsForFile(options): readonly WardenImportResolution[]` | Return the resolution of every import found in one source file. |
| [`collectImportSpecifiers`](../../../packages/warden/src/resolve.ts) | `collectImportSpecifiers(filePath, sourceCode): readonly WardenImportSpecifier[]` | Return every module specifier a source file imports, re-exports, or requires. |
| [`createWardenResolver`](../../../packages/warden/src/resolve.ts) | `createWardenResolver(options?): WardenProjectResolver` | Create an import resolver for the files under one root directory. |
| [`normalizePath`](../../../packages/warden/src/resolve.ts) | `normalizePath(path): string` | Return a path with backslashes replaced by forward slashes. |

### `@ontrails/warden/resolve` values

| Name | Kind | Description |
| --- | --- | --- |
| [`defaultWardenResolveOptions`](../../../packages/warden/src/resolve.ts) | constant | Module resolution options that `createWardenResolver` starts from. |
| [`packagePathNotExportedErrorFragment`](../../../packages/warden/src/resolve.ts) | `'is not exported under the conditions'` | Resolver error text that identifies an import blocked by a package's `exports` map. |
| [`wardenImportResolutionErrorKinds`](../../../packages/warden/src/resolve.ts) | constant | Every reason an import resolution can give for not resolving to a file. |

### `@ontrails/warden/resolve` types

| Name | Description |
| --- | --- |
| [`WardenImportResolution`](../../../packages/warden/src/resolve.ts) | Where an import leads and whether it leaves the importing package. |
| [`WardenImportResolutionErrorKind`](../../../packages/warden/src/resolve.ts) | Reason an import did not resolve to a file, including runtime built-ins. |
| [`WardenImportSpecifier`](../../../packages/warden/src/resolve.ts) | Module specifier found in a source file, with its line number. |
| [`WardenProjectResolver`](../../../packages/warden/src/resolve.ts) | Import resolver that caches its results for one root directory. |
| [`WardenResolverOptions`](../../../packages/warden/src/resolve.ts) | Options for `createWardenResolver`. |
