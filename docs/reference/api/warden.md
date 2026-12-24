<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/warden` exports

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/warden) for full types.

## `@ontrails/warden`

### `@ontrails/warden` functions

| Name | Call | Description |
| --- | --- | --- |
| [`buildWardenAgentGuide`](../../../packages/warden/src/guide.ts) | `buildWardenAgentGuide(manifest): WardenAgentGuide` | |
| [`buildWardenGuideManifest`](../../../packages/warden/src/guide.ts) | `buildWardenGuideManifest(): WardenGuideManifest` | |
| [`checkDrift`](../../../packages/warden/src/drift.ts) | `checkDrift(rootDir, topo?, options?): Promise<DriftResult>` | Check whether the committed trails.lock is stale compared to the current topology. |
| [`clearImplementationReturnsResultCache`](../../../packages/warden/src/rules/implementation-returns-result.ts) | `clearImplementationReturnsResultCache(): void` | Clear the module-level cache used by the `implementation-returns-result` rule to remember which exported names on a target file carry a `Result<...>` return annotation. |
| [`collectImportResolutionsForFile`](../../../packages/warden/src/resolve.ts) | `collectImportResolutionsForFile(options): readonly WardenImportResolution[]` | |
| [`collectImportSpecifiers`](../../../packages/warden/src/resolve.ts) | `collectImportSpecifiers(filePath, sourceCode): readonly WardenImportSpecifier[]` | |
| [`createWardenResolver`](../../../packages/warden/src/resolve.ts) | `createWardenResolver(options?): WardenProjectResolver` | |
| [`formatGitHubAnnotations`](../../../packages/warden/src/formatters.ts) | `formatGitHubAnnotations(report): string` | Produce GitHub Actions workflow command annotations, one per diagnostic. |
| [`formatGovernedVocabularyTransitionGuide`](../../../packages/warden/src/rules/retired-vocabulary.ts) | `formatGovernedVocabularyTransitionGuide(transitions?): string` | |
| [`formatJson`](../../../packages/warden/src/formatters.ts) | `formatJson(report): string` | Produce a structured JSON string from the report. |
| [`formatSummary`](../../../packages/warden/src/formatters.ts) | `formatSummary(report): string` | Produce a concise markdown summary suitable for a GitHub job summary or PR comment. |
| [`formatWardenCommandOutput`](../../../packages/warden/src/command.ts) | `formatWardenCommandOutput(report): string` | |
| [`formatWardenGuide`](../../../packages/warden/src/guide.ts) | `formatWardenGuide(manifest, format): string` | |
| [`formatWardenGuideMarkdown`](../../../packages/warden/src/guide.ts) | `formatWardenGuideMarkdown(manifest): string` | |
| [`formatWardenReport`](../../../packages/warden/src/cli.ts) | `formatWardenReport(report): string` | Format a warden report as a human-readable string. |
| [`getGovernedVocabularyTransition`](../../../packages/warden/src/rules/retired-vocabulary.ts) | `getGovernedVocabularyTransition(id): GovernedVocabularyTransition \| undefined` | |
| [`getWardenRuleMetadata`](../../../packages/warden/src/rules/metadata.ts) | `getWardenRuleMetadata(rule): WardenRuleMetadata \| null` | |
| [`isDraftMarkedFile`](../../../packages/warden/src/draft.ts) | `isDraftMarkedFile(filePath): boolean` | |
| [`isWardenDevPermitTestScanTarget`](../../../packages/warden/src/rules/scan.ts) | `isWardenDevPermitTestScanTarget(filePath): boolean` | |
| [`isWardenInfrastructureScanTarget`](../../../packages/warden/src/rules/scan.ts) | `isWardenInfrastructureScanTarget(filePath): boolean` | |
| [`isWardenSourceScanTarget`](../../../packages/warden/src/rules/scan.ts) | `isWardenSourceScanTarget(filePath): boolean` | Whether a root-relative path should receive Warden committed-source checks. |
| [`isWardenTestScanTarget`](../../../packages/warden/src/rules/scan.ts) | `isWardenTestScanTarget(filePath): boolean` | |
| [`listGovernedVocabularyTransitions`](../../../packages/warden/src/rules/retired-vocabulary.ts) | `listGovernedVocabularyTransitions(): readonly GovernedVocabularyTransition[]` | |
| [`listWardenRuleMetadata`](../../../packages/warden/src/rules/metadata.ts) | `listWardenRuleMetadata(): readonly (readonly [ BuiltinWardenRuleName, WardenRuleMetadata, ])[]` | |
| [`loadProjectWardenRules`](../../../packages/warden/src/project-rules.ts) | `loadProjectWardenRules(rootDir): Promise<ProjectWardenRules>` | Load the Warden rules an app keeps in `.trails/rules.ts` or `.trails/rules/*.ts`. |
| [`loadWardenConfig`](../../../packages/warden/src/command.ts) | `loadWardenConfig(options): Promise<WardenConfigLoadResult>` | |
| [`parseWardenCommandArgs`](../../../packages/warden/src/command.ts) | `parseWardenCommandArgs(args): ParsedWardenCommand` | |
| [`requireGovernedVocabularyTransition`](../../../packages/warden/src/rules/retired-vocabulary.ts) | `requireGovernedVocabularyTransition(id): GovernedVocabularyTransition` | |
| [`resolveWardenConfig`](../../../packages/warden/src/config.ts) | `resolveWardenConfig(options?): WardenConfigResolution` | |
| [`resolveWardenTopoTargets`](../../../packages/warden/src/command.ts) | `resolveWardenTopoTargets(options): Promise<ResolvedTopoTargets>` | |
| [`runProjectWardenRules`](../../../packages/warden/src/trails/run.ts) | `runProjectWardenRules(options?): readonly WardenDiagnostic[]` | Run project-wide built-in Warden diagnostics once for one project context. |
| [`runTopoAwareWardenTrails`](../../../packages/warden/src/trails/run.ts) | `runTopoAwareWardenTrails(topo): Promise<readonly WardenDiagnostic[]>` | Run the built-in topo-aware warden rule trails once against a resolved topo. |
| [`runWarden`](../../../packages/warden/src/cli.ts) | `runWarden(options?): Promise<WardenReport>` | Run all warden checks and return a structured report. |
| [`runWardenAdapterChecks`](../../../packages/warden/src/adapter-check.ts) | `runWardenAdapterChecks(rootDir): readonly WardenDiagnostic[]` | |
| [`runWardenCommand`](../../../packages/warden/src/command.ts) | `runWardenCommand(options): Promise<WardenCommandResult>` | |
| [`runWardenTrails`](../../../packages/warden/src/trails/run.ts) | `runWardenTrails(filePath, sourceCode, options?): Promise<readonly WardenDiagnostic[]>` | Run the built-in source rules against one file. |
| [`stripDraftFileMarkers`](../../../packages/warden/src/draft.ts) | `stripDraftFileMarkers(fileName): string` | |
| [`wrapRule`](../../../packages/warden/src/trails/wrap-rule.ts) | `wrapRule(options): Trail<ProjectAwareRuleInput, RuleOutput>`<br>`wrapRule(options): Trail<RuleInput, RuleOutput>` | Wrap an existing `WardenRule` as a trail with typed input/output. |
| [`wrapTopoRule`](../../../packages/warden/src/trails/wrap-rule.ts) | `wrapTopoRule(options): Trail<TopoAwareRuleInput, RuleOutput>` | Wrap an existing `TopoAwareWardenRule` as a trail. |

### `@ontrails/warden` values

| Name | Kind | Description |
| --- | --- | --- |
| [`DRAFT_FILE_PREFIX`](../../../packages/warden/src/draft.ts) | `'_draft.'` | |
| [`DRAFT_FILE_SEGMENT`](../../../packages/warden/src/draft.ts) | `'.draft.'` | |
| [`activationOrphanTrail`](../../../packages/warden/src/trails/activation-orphan.trail.ts) | trail | |
| [`adapterCheckRuleName`](../../../packages/warden/src/adapter-check.ts) | `'adapter-check'` | |
| [`assertedPermitBesideNetworkSurfaceTrail`](../../../packages/warden/src/trails/asserted-permit-beside-network-surface.trail.ts) | trail | |
| [`builtinWardenRuleMetadata`](../../../packages/warden/src/rules/metadata.ts) | constant | |
| [`capturedKernelTrail`](../../../packages/warden/src/trails/captured-kernel.trail.ts) | trail | |
| [`circularRefsTrail`](../../../packages/warden/src/trails/circular-refs.trail.ts) | trail | |
| [`cliCommandRouteCoherenceTrail`](../../../packages/warden/src/trails/cli-command-route-coherence.trail.ts) | trail | |
| [`composesDeclarationsTrail`](../../../packages/warden/src/trails/composes-declarations.trail.ts) | trail | |
| [`contextNoSurfaceTypesTrail`](../../../packages/warden/src/trails/context-no-surface-types.trail.ts) | trail | |
| [`deadInternalTrailTrail`](../../../packages/warden/src/trails/dead-internal-trail.trail.ts) | trail | |
| [`deadPublicTrailTrail`](../../../packages/warden/src/trails/dead-public-trail.trail.ts) | trail | |
| [`defaultWardenResolveOptions`](../../../packages/warden/src/resolve.ts) | constant | |
| [`deprecationWithoutGuidanceTrail`](../../../packages/warden/src/trails/deprecation-without-guidance.trail.ts) | trail | |
| [`diagnosticSchema`](../../../packages/warden/src/trails/schema.ts) | Zod schema | A single diagnostic emitted by a warden rule trail. |
| [`draftFileMarkingTrail`](../../../packages/warden/src/trails/draft-file-marking.trail.ts) | trail | |
| [`draftVisibleDebtTrail`](../../../packages/warden/src/trails/draft-visible-debt.trail.ts) | trail | |
| [`dryRunDirectWriteTrail`](../../../packages/warden/src/trails/dry-run-direct-write.trail.ts) | trail | |
| [`duplicateExportedSymbolTrail`](../../../packages/warden/src/trails/duplicate-exported-symbol.trail.ts) | trail | |
| [`duplicatePublicContractTrail`](../../../packages/warden/src/trails/duplicate-public-contract.trail.ts) | trail | |
| [`entityExistsTrail`](../../../packages/warden/src/trails/entity-exists.trail.ts) | trail | |
| [`errorMappingCompletenessTrail`](../../../packages/warden/src/trails/error-mapping-completeness.trail.ts) | trail | |
| [`exampleValidTrail`](../../../packages/warden/src/trails/example-valid.trail.ts) | trail | |
| [`firesDeclarationsTrail`](../../../packages/warden/src/trails/fires-declarations.trail.ts) | trail | |
| [`forkWithoutPreservedImplementationTrail`](../../../packages/warden/src/trails/fork-without-preserved-implementation.trail.ts) | trail | |
| [`governedSymbolResidueTrail`](../../../packages/warden/src/trails/governed-symbol-residue.trail.ts) | trail | |
| [`governedVocabularyFileRenameSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyHistoryProvenanceSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyLiteralRenameSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyPermutationWatchTrail`](../../../packages/warden/src/trails/governed-vocabulary-permutation-watch.trail.ts) | trail | |
| [`governedVocabularyPreserveRuleSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyProvenancePolicySchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyRegistrySchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyScopeSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularySymbolRenameSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyTargetSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyTransitionSchema`](../../../packages/warden/src/rules/retired-vocabulary.ts) | Zod schema | |
| [`governedVocabularyTransitionStatuses`](../../../packages/warden/src/rules/retired-vocabulary.ts) | constant | |
| [`governedVocabularyTransitions`](../../../packages/warden/src/rules/retired-vocabulary.ts) | constant | |
| [`implementationReturnsResultTrail`](../../../packages/warden/src/trails/implementation-returns-result.trail.ts) | trail | |
| [`incompleteAccessorForStandardOpTrail`](../../../packages/warden/src/trails/incomplete-accessor-for-standard-op.trail.ts) | trail | |
| [`incompleteCrudTrail`](../../../packages/warden/src/trails/incomplete-crud.trail.ts) | trail | |
| [`intentPropagationTrail`](../../../packages/warden/src/trails/intent-propagation.trail.ts) | trail | |
| [`layerFieldNameDriftTrail`](../../../packages/warden/src/trails/layer-field-name-drift.trail.ts) | trail | |
| [`libraryRenderCoherenceTrail`](../../../packages/warden/src/trails/library-render-coherence.trail.ts) | trail | |
| [`markerSchemaUnsupportedTrail`](../../../packages/warden/src/trails/marker-schema-unsupported.trail.ts) | trail | |
| [`missingReconcileTrail`](../../../packages/warden/src/trails/missing-reconcile.trail.ts) | trail | |
| [`missingVisibilityTrail`](../../../packages/warden/src/trails/missing-visibility.trail.ts) | trail | |
| [`noDestructuredComposeTrail`](../../../packages/warden/src/trails/no-destructured-compose.trail.ts) | trail | |
| [`noDevPermitInSourceTrail`](../../../packages/warden/src/trails/no-dev-permit-in-source.trail.ts) | trail | |
| [`noDirectImplementationCallTrail`](../../../packages/warden/src/trails/no-direct-implementation-call.trail.ts) | trail | |
| [`noLegacyCliAliasExportTrail`](../../../packages/warden/src/trails/no-legacy-cli-alias-export.trail.ts) | trail | |
| [`noLegacyLayerImportsTrail`](../../../packages/warden/src/trails/no-legacy-layer-imports.trail.ts) | trail | |
| [`noNativeErrorResultTrail`](../../../packages/warden/src/trails/no-native-error-result.trail.ts) | trail | |
| [`noRedundantResultErrorWrapTrail`](../../../packages/warden/src/trails/no-redundant-result-error-wrap.trail.ts) | trail | |
| [`noRetiredCrossVocabularyTrail`](../../../packages/warden/src/trails/no-retired-cross-vocabulary.trail.ts) | trail | |
| [`noSyncResultAssumptionTrail`](../../../packages/warden/src/trails/no-sync-result-assumption.trail.ts) | trail | |
| [`noThrowInDetourRecoverTrail`](../../../packages/warden/src/trails/no-throw-in-detour-recover.trail.ts) | trail | |
| [`noThrowInImplementationTrail`](../../../packages/warden/src/trails/no-throw-in-implementation.trail.ts) | trail | |
| [`noTopLevelSurfaceTrail`](../../../packages/warden/src/trails/no-top-level-surface.trail.ts) | trail | |
| [`onReferencesExistTrail`](../../../packages/warden/src/trails/on-references-exist.trail.ts) | trail | |
| [`orphanedSignalTrail`](../../../packages/warden/src/trails/orphaned-signal.trail.ts) | trail | |
| [`ownerRenderParityTrail`](../../../packages/warden/src/trails/owner-render-parity.trail.ts) | trail | |
| [`pendingForceTrail`](../../../packages/warden/src/trails/pending-force.trail.ts) | trail | |
| [`permitGovernanceTrail`](../../../packages/warden/src/trails/permit-governance.trail.ts) | trail | |
| [`preferSchemaInferenceTrail`](../../../packages/warden/src/trails/prefer-schema-inference.trail.ts) | trail | |
| [`projectAwareRuleInput`](../../../packages/warden/src/trails/schema.ts) | Zod schema | |
| [`publicExportExampleCoverageTrail`](../../../packages/warden/src/trails/public-export-example-coverage.trail.ts) | trail | |
| [`publicInternalDeepImportsTrail`](../../../packages/warden/src/trails/public-internal-deep-imports.trail.ts) | trail | |
| [`publicOutputSchemaTrail`](../../../packages/warden/src/trails/public-output-schema.trail.ts) | trail | |
| [`publicUnionOutputDiscriminantsTrail`](../../../packages/warden/src/trails/public-union-output-discriminants.trail.ts) | trail | |
| [`readIntentFiresTrail`](../../../packages/warden/src/trails/read-intent-fires.trail.ts) | trail | |
| [`referenceExistsTrail`](../../../packages/warden/src/trails/reference-exists.trail.ts) | trail | |
| [`resolvedImportBoundaryTrail`](../../../packages/warden/src/trails/resolved-import-boundary.trail.ts) | trail | |
| [`resourceDeclarationsTrail`](../../../packages/warden/src/trails/resource-declarations.trail.ts) | trail | |
| [`resourceExistsTrail`](../../../packages/warden/src/trails/resource-exists.trail.ts) | trail | |
| [`resourceIdGrammarTrail`](../../../packages/warden/src/trails/resource-id-grammar.trail.ts) | trail | |
| [`resourceMockCoverageTrail`](../../../packages/warden/src/trails/resource-mock-coverage.trail.ts) | trail | |
| [`ruleInput`](../../../packages/warden/src/trails/schema.ts) | Zod schema | Input accepted by every warden rule trail. |
| [`ruleOutput`](../../../packages/warden/src/trails/schema.ts) | Zod schema | Output returned by every warden rule trail. |
| [`scheduledDestroyIntentTrail`](../../../packages/warden/src/trails/scheduled-destroy-intent.trail.ts) | trail | |
| [`signalGraphCoachingTrail`](../../../packages/warden/src/trails/signal-graph-coaching.trail.ts) | trail | |
| [`staticResourceAccessorPreferenceTrail`](../../../packages/warden/src/trails/static-resource-accessor-preference.trail.ts) | trail | |
| [`surfaceOverlayCoherenceTrail`](../../../packages/warden/src/trails/surface-overlay-coherence.trail.ts) | trail | |
| [`surfaceTrailheadCoherenceTrail`](../../../packages/warden/src/trails/surface-trailhead-coherence.trail.ts) | trail | |
| [`topoAwareRuleInput`](../../../packages/warden/src/trails/schema.ts) | Zod schema | Input for topo-aware warden rule trails. |
| [`trailForkCoachingTrail`](../../../packages/warden/src/trails/trail-fork-coaching.trail.ts) | trail | |
| [`trailheadOverrideDivergenceTrail`](../../../packages/warden/src/trails/trailhead-override-divergence.trail.ts) | trail | |
| [`undeclaredDryRunReadTrail`](../../../packages/warden/src/trails/undeclared-dry-run-read.trail.ts) | trail | |
| [`unmaterializedActivationSourceTrail`](../../../packages/warden/src/trails/unmaterialized-activation-source.trail.ts) | trail | |
| [`unreachableDetourShadowingTrail`](../../../packages/warden/src/trails/unreachable-detour-shadowing.trail.ts) | trail | |
| [`validDescribeRefsTrail`](../../../packages/warden/src/trails/valid-describe-refs.trail.ts) | trail | |
| [`validDetourContractTrail`](../../../packages/warden/src/trails/valid-detour-contract.trail.ts) | trail | |
| [`versionGapTrail`](../../../packages/warden/src/trails/version-gap.trail.ts) | trail | |
| [`versionPinnedComposeTrail`](../../../packages/warden/src/trails/version-pinned-compose.trail.ts) | trail | |
| [`versionWithoutExamplesTrail`](../../../packages/warden/src/trails/version-without-examples.trail.ts) | trail | |
| [`wardenConfigSchema`](../../../packages/warden/src/config.ts) | Zod schema | |
| [`wardenDepthValues`](../../../packages/warden/src/config.ts) | constant | |
| [`wardenDraftsValues`](../../../packages/warden/src/config.ts) | constant | |
| [`wardenExportSymmetryTrail`](../../../packages/warden/src/trails/warden-export-symmetry.trail.ts) | trail | |
| [`wardenFailOnValues`](../../../packages/warden/src/config.ts) | constant | |
| [`wardenFixClasses`](../../../packages/warden/src/rules/metadata.ts) | constant | |
| [`wardenFixSafeties`](../../../packages/warden/src/rules/metadata.ts) | constant | |
| [`wardenFormatValues`](../../../packages/warden/src/config.ts) | constant | |
| [`wardenGuideFormatValues`](../../../packages/warden/src/guide.ts) | constant | |
| [`wardenLockValues`](../../../packages/warden/src/config.ts) | constant | |
| [`wardenRuleConcerns`](../../../packages/warden/src/rules/metadata.ts) | constant | |
| [`wardenRuleLifecycleStates`](../../../packages/warden/src/rules/metadata.ts) | constant | |
| [`wardenRuleScopes`](../../../packages/warden/src/rules/metadata.ts) | constant | |
| [`wardenRuleTiers`](../../../packages/warden/src/rules/metadata.ts) | constant | |
| [`wardenRules`](../../../packages/warden/src/rules/index.ts) | constant | All built-in warden rules, keyed by rule name. |
| [`wardenRulesUseAstTrail`](../../../packages/warden/src/trails/warden-rules-use-ast.trail.ts) | trail | |
| [`wardenTopo`](../../../packages/warden/src/trails/topo.ts) | constant | Topo collecting all warden rule trails. |
| [`wardenTopoRules`](../../../packages/warden/src/rules/index.ts) | constant | Built-in topo-aware warden rules, keyed by rule name. |
| [`webhookRouteCollisionTrail`](../../../packages/warden/src/trails/webhook-route-collision.trail.ts) | trail | |
| [`workspaceLockOwnershipTrail`](../../../packages/warden/src/trails/workspace-lock-ownership.trail.ts) | trail | |

### `@ontrails/warden` types

| Name | Description |
| --- | --- |
| [`BuiltinWardenRuleName`](../../../packages/warden/src/rules/metadata.ts) | |
| [`CheckDriftOptions`](../../../packages/warden/src/drift.ts) | Derive options `checkDrift` accepts so the fresh comparison graph carries the same app-module overlays the committed lock embeds. |
| [`DriftResult`](../../../packages/warden/src/drift.ts) | Result of a drift check comparing committed trails.lock against the current state. |
| [`EffectiveWardenConfig`](../../../packages/warden/src/config.ts) | |
| [`GovernedVocabularyHistoryEvidence`](../../../packages/warden/src/rules/types.ts) | |
| [`GovernedVocabularyHistoryFormJudgment`](../../../packages/warden/src/rules/types.ts) | One compact vocabulary-form judgment preserved in committed Regrade history. |
| [`GovernedVocabularyHistoryIssue`](../../../packages/warden/src/rules/types.ts) | |
| [`GovernedVocabularyHistoryProvenance`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`GovernedVocabularyLiteralRename`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`GovernedVocabularyPreserveRule`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`GovernedVocabularyProvenancePolicy`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`GovernedVocabularyScope`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`GovernedVocabularySymbolRename`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`GovernedVocabularyTarget`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`GovernedVocabularyTransition`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`GovernedVocabularyTransitionInput`](../../../packages/warden/src/rules/retired-vocabulary.ts) | |
| [`ParsedWardenCommand`](../../../packages/warden/src/command.ts) | |
| [`ProjectAwareRuleInput`](../../../packages/warden/src/trails/schema.ts) | |
| [`ProjectAwareWardenRule`](../../../packages/warden/src/rules/types.ts) | A project-aware rule that requires knowledge of all trail IDs. |
| [`ProjectContext`](../../../packages/warden/src/rules/types.ts) | Options for compose-file rules that need knowledge of all trail IDs in a project. |
| [`ProjectWardenRules`](../../../packages/warden/src/project-rules.ts) | |
| [`ResolveWardenConfigOptions`](../../../packages/warden/src/config.ts) | |
| [`RuleInput`](../../../packages/warden/src/trails/schema.ts) | |
| [`RuleOutput`](../../../packages/warden/src/trails/schema.ts) | |
| [`RunWardenCommandOptions`](../../../packages/warden/src/command.ts) | |
| [`TopoAwareRuleInput`](../../../packages/warden/src/trails/schema.ts) | |
| [`TopoAwareWardenRule`](../../../packages/warden/src/rules/types.ts) | A topo-aware warden rule inspects the compiled runtime trail graph — actual `Trail` objects with resolved types, accessor shapes, detour declarations, `pattern` field values, and other runtime-only data that is unavailable to AST-based rules. |
| [`WardenCommandResult`](../../../packages/warden/src/command.ts) | |
| [`WardenConfig`](../../../packages/warden/src/config.ts) | |
| [`WardenConfigInput`](../../../packages/warden/src/config.ts) | |
| [`WardenConfigLayer`](../../../packages/warden/src/config.ts) | |
| [`WardenConfigResolution`](../../../packages/warden/src/config.ts) | |
| [`WardenDepth`](../../../packages/warden/src/config.ts) | |
| [`WardenDiagnostic`](../../../packages/warden/src/rules/types.ts) | A single diagnostic reported by a warden rule. |
| [`WardenDraftsMode`](../../../packages/warden/src/config.ts) | |
| [`WardenExpectedAppBinding`](../../../packages/warden/src/command.ts) | |
| [`WardenExportedSymbolDefinition`](../../../packages/warden/src/rules/types.ts) | Public exported symbol observed from a first-party package export target. |
| [`WardenFailOn`](../../../packages/warden/src/config.ts) | |
| [`WardenFix`](../../../packages/warden/src/rules/types.ts) | Per-finding fix metadata attached to a diagnostic. |
| [`WardenFixCapability`](../../../packages/warden/src/rules/types.ts) | Per-rule fix capability, rendered into the guide/manifest. |
| [`WardenFixClass`](../../../packages/warden/src/rules/types.ts) | Transform class a fix belongs to. |
| [`WardenFixEdit`](../../../packages/warden/src/rules/types.ts) | A concrete, half-open source edit `[start, end)` replaced by `replacement`. |
| [`WardenFixSafety`](../../../packages/warden/src/rules/types.ts) | How safe a fix is to apply without human review. |
| [`WardenFixScanTargets`](../../../packages/warden/src/rules/types.ts) | Source targets a fix class can inspect when rendered into downstream tools. |
| [`WardenFormat`](../../../packages/warden/src/config.ts) | |
| [`WardenGuidance`](../../../packages/warden/src/rules/types.ts) | Structured remediation guidance that can be rendered for humans or rendered into agent-facing manifests without scraping diagnostic prose. |
| [`WardenGuidanceLink`](../../../packages/warden/src/rules/types.ts) | Documentation or reference target for Warden remediation guidance. |
| [`WardenGuideFormat`](../../../packages/warden/src/guide.ts) | |
| [`WardenGuideManifest`](../../../packages/warden/src/guide.ts) | |
| [`WardenImportResolution`](../../../packages/warden/src/resolve.ts) | |
| [`WardenImportResolutionErrorKind`](../../../packages/warden/src/resolve.ts) | |
| [`WardenImportSpecifier`](../../../packages/warden/src/resolve.ts) | |
| [`WardenLockMode`](../../../packages/warden/src/config.ts) | |
| [`WardenOptions`](../../../packages/warden/src/cli.ts) | Backwards-compatible name for older consumers. |
| [`WardenProjectResolver`](../../../packages/warden/src/resolve.ts) | |
| [`WardenReport`](../../../packages/warden/src/cli.ts) | Result of a warden run. |
| [`WardenResolverOptions`](../../../packages/warden/src/resolve.ts) | |
| [`WardenRule`](../../../packages/warden/src/rules/types.ts) | A warden rule analyzes one source file and returns diagnostics. |
| [`WardenRuleConcern`](../../../packages/warden/src/rules/types.ts) | Queryable concern dimension for Warden rule metadata. |
| [`WardenRuleGuideEntry`](../../../packages/warden/src/guide.ts) | |
| [`WardenRuleLifecycle`](../../../packages/warden/src/rules/types.ts) | Lifecycle metadata for a Warden rule. |
| [`WardenRuleLifecycleState`](../../../packages/warden/src/rules/types.ts) | Lifecycle state for a Warden rule. |
| [`WardenRuleMetadata`](../../../packages/warden/src/rules/types.ts) | Stable metadata used to classify Warden rules before dispatch filtering. |
| [`WardenRuleScope`](../../../packages/warden/src/rules/types.ts) | Context where a Warden rule applies. |
| [`WardenRuleTier`](../../../packages/warden/src/rules/types.ts) | Execution tier for a Warden rule. |
| [`WardenRunOptions`](../../../packages/warden/src/cli.ts) | Options for the shared Warden runner. |
| [`WardenScope`](../../../packages/warden/src/config.ts) | |
| [`WardenSeverity`](../../../packages/warden/src/rules/types.ts) | Severity level for warden diagnostics. |
| [`WardenSourceWriter`](../../../packages/warden/src/cli.ts) | Takes a file Warden patched, by absolute path, with its new source and the source the patch started from. |
| [`WardenTopoDriftResult`](../../../packages/warden/src/cli.ts) | Drift evidence for one named topo target before workspace aggregation. |
| [`WardenTopoTarget`](../../../packages/warden/src/cli.ts) | Resolved topo input for Warden runs that govern multiple apps. |

## `@ontrails/warden/resolve`

### `@ontrails/warden/resolve` functions

| Name | Call | Description |
| --- | --- | --- |
| [`collectImportResolutionsForFile`](../../../packages/warden/src/resolve.ts) | `collectImportResolutionsForFile(options): readonly WardenImportResolution[]` | |
| [`collectImportSpecifiers`](../../../packages/warden/src/resolve.ts) | `collectImportSpecifiers(filePath, sourceCode): readonly WardenImportSpecifier[]` | |
| [`createWardenResolver`](../../../packages/warden/src/resolve.ts) | `createWardenResolver(options?): WardenProjectResolver` | |
| [`normalizePath`](../../../packages/warden/src/resolve.ts) | `normalizePath(path): string` | |

### `@ontrails/warden/resolve` values

| Name | Kind | Description |
| --- | --- | --- |
| [`defaultWardenResolveOptions`](../../../packages/warden/src/resolve.ts) | constant | |
| [`packagePathNotExportedErrorFragment`](../../../packages/warden/src/resolve.ts) | `'is not exported under the conditions'` | |
| [`wardenImportResolutionErrorKinds`](../../../packages/warden/src/resolve.ts) | constant | |

### `@ontrails/warden/resolve` types

| Name | Description |
| --- | --- |
| [`WardenImportResolution`](../../../packages/warden/src/resolve.ts) | |
| [`WardenImportResolutionErrorKind`](../../../packages/warden/src/resolve.ts) | |
| [`WardenImportSpecifier`](../../../packages/warden/src/resolve.ts) | |
| [`WardenProjectResolver`](../../../packages/warden/src/resolve.ts) | |
| [`WardenResolverOptions`](../../../packages/warden/src/resolve.ts) | |
