<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/regrade` exports

Downstream migration reporting and safe rewrite helpers for Trails.

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/regrade) for full types.

## `@ontrails/regrade`

### `@ontrails/regrade` functions

| Name | Call | Description |
| --- | --- | --- |
| [`applyPreparedRegradeRun`](../../../packages/regrade/src/downstream/report.ts) | `applyPreparedRegradeRun(prepared, identity): Result<RegradeReport, InternalError \| ValidationError>` | Apply an in-memory class/symbol evaluation after identity and source checks. |
| [`applyPreparedVocabularyRegradeRun`](../../../packages/regrade/src/downstream/vocabulary.ts) | `applyPreparedVocabularyRegradeRun(prepared, identity): Result<RegradeReport, InternalError \| ValidationError>` | Apply an in-memory vocabulary evaluation after identity and source checks. |
| [`buildRegradeReport`](../../../packages/regrade/src/downstream/report.ts) | `buildRegradeReport(params): RegradeReport` | |
| [`buildVocabularyTransitionRecord`](../../../packages/regrade/src/downstream/vocabulary.ts) | `buildVocabularyTransitionRecord(params): Result<VocabularyTransitionRecord, ValidationError>` | Build a legacy transition record from a report, kept for compatibility. |
| [`canonicalRegradeJson`](../../../packages/regrade/src/history-receipt.ts) | `canonicalRegradeJson(value): string` | Recursively sort object keys while preserving authored array order. |
| [`createAstIdentifierRenameClass`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | `createAstIdentifierRenameClass(options): RegradeClass` | |
| [`createAstRewriteClass`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | `createAstRewriteClass(options): RegradeClass` | |
| [`createGovernedAstIdentifierRenameClasses`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | `createGovernedAstIdentifierRenameClasses(transition, options?): readonly RegradeClass[]` | |
| [`createTermRewriteClass`](../../../packages/regrade/src/downstream/report.ts) | `createTermRewriteClass(options): RegradeClass` | Build a whole-word term-rewrite class. |
| [`createWardenExportRestructureClass`](../../../packages/regrade/src/downstream/export-restructure.ts) | `createWardenExportRestructureClass(rule): RegradeClass \| null` | Convert a Warden rule that advertises the `export-restructure` fix class into its registered Regrade class. |
| [`createWardenTermRewriteClass`](../../../packages/regrade/src/downstream/report.ts) | `createWardenTermRewriteClass(rule): RegradeClass \| null` | |
| [`deriveFileRenameCandidates`](../../../packages/regrade/src/downstream/file-renames.ts) | `deriveFileRenameCandidates(params): readonly FileRenameCandidate[]` | Derive review-only filename candidates without mutating source. |
| [`deriveVocabularyFormProposals`](../../../packages/regrade/src/downstream/vocabulary.ts) | `deriveVocabularyFormProposals(plan): readonly VocabularyFormProposal[]` | Synthesize the deterministic form proposal carried by a minimal plan seed. |
| [`listVocabularyRegradeAuditPlansFromRegistry`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `listVocabularyRegradeAuditPlansFromRegistry(): readonly VocabularyRegradePlan[]` | Derive conservative current-tree audit plans for every single-target governed transition. |
| [`listVocabularyRegradePlansFromRegistry`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `listVocabularyRegradePlansFromRegistry(): readonly VocabularyRegradePlan[]` | |
| [`loadWardenRegradeClasses`](../../../packages/regrade/src/downstream/export-restructure.ts) | `loadWardenRegradeClasses(root?): Promise<RegradeWardenClassSet>` | Load every Warden-routed Regrade class: built-in and project-local term-rewrite classes plus the export-restructure family. |
| [`loadWardenTermRewriteClasses`](../../../packages/regrade/src/downstream/report.ts) | `loadWardenTermRewriteClasses(root?): Promise<RegradeWardenClassSet>` | Load built-in and project-local Warden term-rewrite rules as Regrade classes. |
| [`prepareRegradeRun`](../../../packages/regrade/src/downstream/report.ts) | `prepareRegradeRun(params): Result<PreparedRegradeRun \| null, ValidationError>` | Classify a class/symbol Regrade run once and retain it for checked apply. |
| [`prepareVocabularyRegradeRun`](../../../packages/regrade/src/downstream/vocabulary.ts) | `prepareVocabularyRegradeRun(params): Result<PreparedVocabularyRegradeRun \| null, ValidationError>` | Classify a vocabulary Regrade run once and retain it for checked apply. |
| [`readVocabularyTransitionRecord`](../../../packages/regrade/src/downstream/vocabulary.ts) | `readVocabularyTransitionRecord(path): Result<VocabularyTransitionRecord, InternalError \| ValidationError>` | Read a legacy transition record, kept for compatibility. |
| [`regradeClassifiedStateHash`](../../../packages/regrade/src/history-receipt.ts) | `regradeClassifiedStateHash(state): string` | |
| [`regradeReceiptContentHash`](../../../packages/regrade/src/history-receipt.ts) | `regradeReceiptContentHash(value): string` | SHA-256 content address over canonical Regrade JSON. |
| [`regradeReceiptPlanContentHash`](../../../packages/regrade/src/history-receipt.ts) | `regradeReceiptPlanContentHash(intent): string` | |
| [`resolveRegradeHistoryReceipt`](../../../packages/regrade/src/history-receipt.ts) | `resolveRegradeHistoryReceipt(value): TrailsResult<ResolvedRegradeHistoryReceipt, ValidationError>` | Resolve all hash-referenced authored intent and classified form state. |
| [`runFileRenameRegrade`](../../../packages/regrade/src/downstream/file-renames.ts) | `runFileRenameRegrade(params): TrailsResult<FileRenameRegradeRun, Error>` | Preview or apply governed file moves and one derived reference-closure pass. |
| [`runRegrade`](../../../packages/regrade/src/downstream/report.ts) | `runRegrade(params): Result<RegradeReport \| null, InternalError>` | Run a regrade over an explicit downstream root. |
| [`runVocabularyRegrade`](../../../packages/regrade/src/downstream/vocabulary.ts) | `runVocabularyRegrade(params): Result<RegradeReport \| null, InternalError \| ValidationError>` | Preview a vocabulary regrade plan, or apply it when `apply` is set. |
| [`selectRegradeClasses`](../../../packages/regrade/src/downstream/report.ts) | `selectRegradeClasses(classes, selection?)` | Resolve the selected classes, preserving the order of `classIds` when given. |
| [`serializeRegradeHistoryReceipt`](../../../packages/regrade/src/history-receipt.ts) | `serializeRegradeHistoryReceipt(value): TrailsResult<string, ValidationError>` | Parse, validate, resolve, and emit canonical generator-owned receipt bytes. |
| [`transitionRecordReportWithSummary`](../../../packages/regrade/src/downstream/vocabulary.ts) | `transitionRecordReportWithSummary(report, summary): RegradeReport` | Attach a legacy transition record summary to a report, kept for compatibility. |
| [`validatePreparedRegradeRun`](../../../packages/regrade/src/downstream/report.ts) | `validatePreparedRegradeRun(prepared, identity): Result<void, ValidationError>` | Validate that an in-memory class/symbol evaluation still matches its authored identity and source bytes without applying it. |
| [`verifyDownstreamPackageSource`](../../../packages/regrade/src/downstream/package-source.ts) | `verifyDownstreamPackageSource(params)` | Prove that one installed downstream package matches an explicitly selected published or local tarball artifact, without changing the target project. |
| [`vocabularyRegradePlanForInput`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `vocabularyRegradePlanForInput(from, to): VocabularyRegradePlan \| null` | |
| [`vocabularyRegradePlanFromTransition`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `vocabularyRegradePlanFromTransition(transition, classifiedTarget?): VocabularyRegradePlan \| null` | |
| [`vocabularyRegradeTransitionForInput`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `vocabularyRegradeTransitionForInput(from, to): GovernedVocabularyTransition \| undefined` | |
| [`vocabularyTransitionRecordPath`](../../../packages/regrade/src/downstream/vocabulary.ts) | `vocabularyTransitionRecordPath(params): string` | Return where a legacy transition record belongs, kept for compatibility. |
| [`writeVocabularyTransitionRecord`](../../../packages/regrade/src/downstream/vocabulary.ts) | `writeVocabularyTransitionRecord(params)` | Write a legacy transition record, kept for compatibility. |

### `@ontrails/regrade` values

| Name | Kind | Description |
| --- | --- | --- |
| [`REGRADE_HISTORY_RECEIPT_SCHEMA_VERSION`](../../../packages/regrade/src/history-receipt.ts) | `3` | Canonical compact Regrade history schema. |
| [`VOCABULARY_TRANSITION_RECORD_SCHEMA_VERSION`](../../../packages/regrade/src/downstream/vocabulary.ts) | `1` | |
| [`cliAliasesExportRestructureClass`](../../../packages/regrade/src/downstream/export-restructure.ts) | constant | Invert legacy `cliAliases` / `trailsCliAliases` alias-map exports into `surfaceOverlay({ cli: { ... } })` bindings inside the module's `trailsOverlays` array export, adding the `surfaceOverlay` import from `@ontrails/core` and deleting the legacy export. |
| [`exportRestructureClasses`](../../../packages/regrade/src/downstream/export-restructure.ts) | constant | The export-restructure Regrade class family (TRL-1210), in deterministic id order. |
| [`literalRegradeTopo`](../../../packages/regrade/src/literal-transform.ts) | constant | |
| [`literalRegradeTrail`](../../../packages/regrade/src/literal-transform.ts) | trail | |
| [`mcpTrailheadsExportRestructureClass`](../../../packages/regrade/src/downstream/export-restructure.ts) | constant | Convert call-site MCP trailhead maps into `surfaceOverlay({ mcp: { name: [selectors] } })` group bindings. |
| [`regradeFormJudgmentSchema`](../../../packages/regrade/src/history-receipt.ts) | Zod schema | |
| [`regradeHistoryReceiptSchema`](../../../packages/regrade/src/history-receipt.ts) | Zod schema | |
| [`regradePackageSourceExpectationSchema`](../../../packages/regrade/src/downstream/package-source-manifest.ts) | Zod schema | |
| [`regradeReceiptPlanSchema`](../../../packages/regrade/src/history-receipt.ts) | Zod schema | Authored plan content retained by a compact receipt. |
| [`regradeReportOutput`](../../../packages/regrade/src/downstream/report.ts) | Zod schema | |
| [`vocabularyDispositionValues`](../../../packages/regrade/src/downstream/vocabulary.ts) | constant | |
| [`vocabularyRegradePlanSchema`](../../../packages/regrade/src/downstream/vocabulary.ts) | Zod schema | |
| [`vocabularyRegradeRunOutput`](../../../packages/regrade/src/downstream/vocabulary.ts) | Zod schema | |
| [`vocabularyTransitionRecordSchema`](../../../packages/regrade/src/downstream/vocabulary.ts) | Zod schema | |
| [`wardenTermRewriteClasses`](../../../packages/regrade/src/downstream/report.ts) | constant | Built-in regrade classes available to the report trail. |

### `@ontrails/regrade` types

| Name | Description |
| --- | --- |
| [`AstIdentifierRenameClassOptions`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | |
| [`AstRewriteClassOptions`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | |
| [`AstRewriteContext`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | |
| [`AstRewriteMatch`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | |
| [`AstRewriteVisitResult`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | |
| [`FileRenameCandidate`](../../../packages/regrade/src/downstream/file-renames.ts) | A review-only file move proposed from a minimal vocabulary seed. |
| [`FileRenameRegradeRun`](../../../packages/regrade/src/downstream/file-renames.ts) | Report and per-move evidence produced by a governed file rename pass. |
| [`PreparedRegradeRun`](../../../packages/regrade/src/downstream/report.ts) | In-memory class/symbol Regrade evaluation ready for freshness-checked apply. |
| [`PreparedRegradeRunIdentity`](../../../packages/regrade/src/downstream/report.ts) | Caller-authored identity for one prepared Regrade evaluation. |
| [`PreparedVocabularyRegradeRun`](../../../packages/regrade/src/downstream/vocabulary.ts) | In-memory vocabulary evaluation ready for freshness-checked apply. |
| [`RegradeApplySummary`](../../../packages/regrade/src/downstream/report.ts) | Optional write summary for an apply-mode regrade run. |
| [`RegradeClass`](../../../packages/regrade/src/downstream/report.ts) | One named, contract-aware transform. |
| [`RegradeClassContext`](../../../packages/regrade/src/downstream/report.ts) | Source-file context passed to Regrade classes. |
| [`RegradeClassResult`](../../../packages/regrade/src/downstream/report.ts) | Result of applying one regrade class to one source string. |
| [`RegradeFormJudgment`](../../../packages/regrade/src/history-receipt.ts) | |
| [`RegradeHistoryReceipt`](../../../packages/regrade/src/history-receipt.ts) | |
| [`RegradePackageSourceError`](../../../packages/regrade/src/downstream/package-source.ts) | |
| [`RegradePackageSourceEvidence`](../../../packages/regrade/src/downstream/package-source.ts) | |
| [`RegradePackageSourceExpectation`](../../../packages/regrade/src/downstream/package-source.ts) | |
| [`RegradeReceiptPlan`](../../../packages/regrade/src/history-receipt.ts) | |
| [`RegradeReceiptPlanProvenance`](../../../packages/regrade/src/history-receipt.ts) | |
| [`RegradeReport`](../../../packages/regrade/src/downstream/report.ts) | Coverage report for a regrade run. |
| [`RegradeReportEntry`](../../../packages/regrade/src/downstream/report.ts) | Per-entry detail describing what happened to one path. |
| [`RegradeReportEntrySelection`](../../../packages/regrade/src/downstream/report.ts) | Which report entries should be returned. |
| [`RegradeReviewDetail`](../../../packages/regrade/src/downstream/report.ts) | Structured detail explaining why a source match needs review. |
| [`RegradeReviewJudgment`](../../../packages/regrade/src/downstream/report.ts) | Verdict state for a review detail. |
| [`RegradeReviewSpan`](../../../packages/regrade/src/downstream/report.ts) | Source location for a review-required match. |
| [`RegradeScanDirectoryBucket`](../../../packages/regrade/src/downstream/scan-summary.ts) | Files grouped by top-level path segment for a Regrade scan. |
| [`RegradeScanExtensionBucket`](../../../packages/regrade/src/downstream/scan-summary.ts) | Files grouped by extension for a Regrade scan. |
| [`RegradeScanSummary`](../../../packages/regrade/src/downstream/scan-summary.ts) | Agent-facing inventory summary for a Regrade scan. |
| [`RegradeScanTargets`](../../../packages/regrade/src/downstream/report.ts) | Files a regrade class knows how to inspect. |
| [`RegradeSelection`](../../../packages/regrade/src/downstream/report.ts) | Which regrade classes a run should execute. |
| [`RegradeWardenClassSet`](../../../packages/regrade/src/downstream/report.ts) | |
| [`ResolvedRegradeHistoryReceipt`](../../../packages/regrade/src/history-receipt.ts) | |
| [`ResolvedRegradeHistoryReceiptRun`](../../../packages/regrade/src/history-receipt.ts) | |
| [`VocabularyDisposition`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyFileRename`](../../../packages/regrade/src/downstream/vocabulary.ts) | One authored root-relative file move in a vocabulary plan. |
| [`VocabularyFileRenameEvidence`](../../../packages/regrade/src/downstream/vocabulary.ts) | Derived reference-closure totals for one governed file move. |
| [`VocabularyFormProposal`](../../../packages/regrade/src/downstream/vocabulary.ts) | One deterministic form proposal synthesized from a vocabulary seed. |
| [`VocabularyOccurrence`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyOccurrenceSourceKind`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyPreserveInventoryEntry`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyPreserveRule`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyRegradePlan`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyRegradeRun`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyRegradeScope`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyRunGate`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyRunLedger`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyRunReport`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyScopePolicy`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyScopeTier`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyTransitionRecord`](../../../packages/regrade/src/downstream/vocabulary.ts) | Saved record of a vocabulary run, kept for compatibility. |
| [`VocabularyTransitionRecordEnvironment`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyTransitionRecordSummary`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
| [`VocabularyVerdict`](../../../packages/regrade/src/downstream/vocabulary.ts) | |
