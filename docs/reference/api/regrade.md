<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/regrade` exports

Migration reports and safe rewrites for apps that move to a newer Trails.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/regrade) for full types.

## `@ontrails/regrade`

### `@ontrails/regrade` functions

| Name | Call | Description |
| --- | --- | --- |
| [`applyPreparedRegradeRun`](../../../packages/regrade/src/downstream/report.ts) | `applyPreparedRegradeRun(prepared, identity): Result<RegradeReport, InternalError \| ValidationError>` | Apply an in-memory class/symbol evaluation after identity and source checks. |
| [`applyPreparedVocabularyRegradeRun`](../../../packages/regrade/src/downstream/vocabulary.ts) | `applyPreparedVocabularyRegradeRun(prepared, identity): Result<RegradeReport, InternalError \| ValidationError>` | Apply an in-memory vocabulary evaluation after identity and source checks. |
| [`buildRegradeReport`](../../../packages/regrade/src/downstream/report.ts) | `buildRegradeReport(params): RegradeReport` | Build a regrade report from sources already in memory, without writing files. |
| [`buildVocabularyTransitionRecord`](../../../packages/regrade/src/downstream/vocabulary.ts) | `buildVocabularyTransitionRecord(params): Result<VocabularyTransitionRecord, ValidationError>` | Build a legacy transition record from a report, kept for compatibility. |
| [`canonicalRegradeJson`](../../../packages/regrade/src/history-receipt.ts) | `canonicalRegradeJson(value): string` | Recursively sort object keys while preserving authored array order. |
| [`createAstIdentifierRenameClass`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | `createAstIdentifierRenameClass(options): RegradeClass` | Create a regrade class that renames an identifier across parsed source files. |
| [`createAstRewriteClass`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | `createAstRewriteClass(options): RegradeClass` | Create a regrade class from a visitor that inspects each AST node. |
| [`createGovernedAstIdentifierRenameClasses`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | `createGovernedAstIdentifierRenameClasses(transition, options?): readonly RegradeClass[]` | Create the regrade classes for a governed transition's symbol and string renames. |
| [`createTermRewriteClass`](../../../packages/regrade/src/downstream/report.ts) | `createTermRewriteClass(options): RegradeClass` | Build a whole-word term-rewrite class. |
| [`createWardenExportRestructureClass`](../../../packages/regrade/src/downstream/export-restructure.ts) | `createWardenExportRestructureClass(rule): RegradeClass \| null` | Convert a Warden rule that advertises the `export-restructure` fix class into its registered Regrade class. |
| [`createWardenTermRewriteClass`](../../../packages/regrade/src/downstream/report.ts) | `createWardenTermRewriteClass(rule): RegradeClass \| null` | Create a regrade class that applies a Warden rule's term rewrites. |
| [`deriveFileRenameCandidates`](../../../packages/regrade/src/downstream/file-renames.ts) | `deriveFileRenameCandidates(params): readonly FileRenameCandidate[]` | Derive review-only filename candidates without mutating source. |
| [`deriveVocabularyFormProposals`](../../../packages/regrade/src/downstream/vocabulary.ts) | `deriveVocabularyFormProposals(plan): readonly VocabularyFormProposal[]` | Synthesize the deterministic form proposal carried by a minimal plan seed. |
| [`listVocabularyRegradeAuditPlansFromRegistry`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `listVocabularyRegradeAuditPlansFromRegistry(): readonly VocabularyRegradePlan[]` | Derive conservative current-tree audit plans for every single-target governed transition. |
| [`listVocabularyRegradePlansFromRegistry`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `listVocabularyRegradePlansFromRegistry(): readonly VocabularyRegradePlan[]` | List the runnable plans for governed vocabulary transitions, whatever their status. |
| [`loadWardenRegradeClasses`](../../../packages/regrade/src/downstream/export-restructure.ts) | `loadWardenRegradeClasses(root?): Promise<RegradeWardenClassSet>` | Load every Warden-routed Regrade class: built-in and project-local term-rewrite classes plus the export-restructure family. |
| [`loadWardenTermRewriteClasses`](../../../packages/regrade/src/downstream/report.ts) | `loadWardenTermRewriteClasses(root?): Promise<RegradeWardenClassSet>` | Load built-in and project-local Warden term-rewrite rules as Regrade classes. |
| [`prepareRegradeRun`](../../../packages/regrade/src/downstream/report.ts) | `prepareRegradeRun(params): Result<PreparedRegradeRun \| null, ValidationError>` | Classify a class/symbol Regrade run once and retain it for checked apply. |
| [`prepareVocabularyRegradeRun`](../../../packages/regrade/src/downstream/vocabulary.ts) | `prepareVocabularyRegradeRun(params): Result<PreparedVocabularyRegradeRun \| null, ValidationError>` | Classify a vocabulary Regrade run once and retain it for checked apply. |
| [`readVocabularyTransitionRecord`](../../../packages/regrade/src/downstream/vocabulary.ts) | `readVocabularyTransitionRecord(path): Result<VocabularyTransitionRecord, InternalError \| ValidationError>` | Read a legacy transition record, kept for compatibility. |
| [`regradeClassifiedStateHash`](../../../packages/regrade/src/history-receipt.ts) | `regradeClassifiedStateHash(state): string` | Hash a set of form judgments, regardless of the order they are listed in. |
| [`regradeReceiptContentHash`](../../../packages/regrade/src/history-receipt.ts) | `regradeReceiptContentHash(value): string` | SHA-256 content address over canonical Regrade JSON. |
| [`regradeReceiptPlanContentHash`](../../../packages/regrade/src/history-receipt.ts) | `regradeReceiptPlanContentHash(intent): string` | Hash a receipt plan together with its field provenance. |
| [`resolveRegradeHistoryReceipt`](../../../packages/regrade/src/history-receipt.ts) | `resolveRegradeHistoryReceipt(value): TrailsResult<ResolvedRegradeHistoryReceipt, ValidationError>` | Resolve all hash-referenced authored intent and classified form state. |
| [`runFileRenameRegrade`](../../../packages/regrade/src/downstream/file-renames.ts) | `runFileRenameRegrade(params): TrailsResult<FileRenameRegradeRun, Error>` | Preview or apply governed file moves and one derived reference-closure pass. |
| [`runRegrade`](../../../packages/regrade/src/downstream/report.ts) | `runRegrade(params): Result<RegradeReport \| null, InternalError>` | Run a regrade over an explicit downstream root. |
| [`runVocabularyRegrade`](../../../packages/regrade/src/downstream/vocabulary.ts) | `runVocabularyRegrade(params): Result<RegradeReport \| null, InternalError \| ValidationError>` | Preview a vocabulary regrade plan, or apply it when `apply` is set. |
| [`selectRegradeClasses`](../../../packages/regrade/src/downstream/report.ts) | `selectRegradeClasses(classes, selection?)` | Resolve the selected classes, preserving the order of `classIds` when given. |
| [`serializeRegradeHistoryReceipt`](../../../packages/regrade/src/history-receipt.ts) | `serializeRegradeHistoryReceipt(value): TrailsResult<string, ValidationError>` | Parse, validate, resolve, and emit canonical generator-owned receipt bytes. |
| [`transitionRecordReportWithSummary`](../../../packages/regrade/src/downstream/vocabulary.ts) | `transitionRecordReportWithSummary(report, summary): RegradeReport` | Attach a legacy transition record summary to a report, kept for compatibility. |
| [`validatePreparedRegradeRun`](../../../packages/regrade/src/downstream/report.ts) | `validatePreparedRegradeRun(prepared, identity): Result<void, ValidationError>` | Validate that an in-memory class/symbol evaluation still matches its authored identity and source bytes without applying it. |
| [`verifyDownstreamPackageSource`](../../../packages/regrade/src/downstream/package-source.ts) | `verifyDownstreamPackageSource(params)` | Prove that one installed downstream package matches an explicitly selected published or local tarball artifact, without changing the target project. |
| [`vocabularyRegradePlanForInput`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `vocabularyRegradePlanForInput(from, to): VocabularyRegradePlan \| null` | Find the governed vocabulary plan that renames one term to another. |
| [`vocabularyRegradePlanFromTransition`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `vocabularyRegradePlanFromTransition(transition, classifiedTarget?): VocabularyRegradePlan \| null` | Build a vocabulary plan from a governed transition. |
| [`vocabularyRegradeTransitionForInput`](../../../packages/regrade/src/downstream/vocabulary-registry.ts) | `vocabularyRegradeTransitionForInput(from, to): GovernedVocabularyTransition \| undefined` | Find the governed vocabulary transition from one term to another. |
| [`vocabularyTransitionRecordPath`](../../../packages/regrade/src/downstream/vocabulary.ts) | `vocabularyTransitionRecordPath(params): string` | Return where a legacy transition record belongs, kept for compatibility. |
| [`writeVocabularyTransitionRecord`](../../../packages/regrade/src/downstream/vocabulary.ts) | `writeVocabularyTransitionRecord(params)` | Write a legacy transition record, kept for compatibility. |

### `@ontrails/regrade` values

| Name | Kind | Description |
| --- | --- | --- |
| [`REGRADE_HISTORY_RECEIPT_SCHEMA_VERSION`](../../../packages/regrade/src/history-receipt.ts) | `3` | Canonical compact Regrade history schema. |
| [`VOCABULARY_TRANSITION_RECORD_SCHEMA_VERSION`](../../../packages/regrade/src/downstream/vocabulary.ts) | `1` | Schema version written to legacy vocabulary transition records. |
| [`cliAliasesExportRestructureClass`](../../../packages/regrade/src/downstream/export-restructure.ts) | constant | Invert legacy `cliAliases` / `trailsCliAliases` alias-map exports into `surfaceOverlay({ cli: { ... } })` bindings inside the module's `trailsOverlays` array export, adding the `surfaceOverlay` import from `@ontrails/core` and deleting the legacy export. |
| [`exportRestructureClasses`](../../../packages/regrade/src/downstream/export-restructure.ts) | constant | The export-restructure Regrade class family (TRL-1210), in deterministic id order. |
| [`literalRegradeTopo`](../../../packages/regrade/src/literal-transform.ts) | constant | Topo that holds the example regrade trail and the trail it composes. |
| [`literalRegradeTrail`](../../../packages/regrade/src/literal-transform.ts) | trail | Example regrade trail that rewrites `export const` to `export let` through a composed trail. |
| [`mcpTrailheadsExportRestructureClass`](../../../packages/regrade/src/downstream/export-restructure.ts) | constant | Convert call-site MCP trailhead maps into `surfaceOverlay({ mcp: { name: [selectors] } })` group bindings. |
| [`regradeFormJudgmentSchema`](../../../packages/regrade/src/history-receipt.ts) | Zod schema | Schema for the recorded decision about one source form. |
| [`regradeHistoryReceiptSchema`](../../../packages/regrade/src/history-receipt.ts) | Zod schema | Schema for a regrade history receipt, including consistency checks on its runs. |
| [`regradePackageSourceExpectationSchema`](../../../packages/regrade/src/downstream/package-source-manifest.ts) | Zod schema | Schema for the published version or tarball an installed package must match. |
| [`regradeReceiptPlanSchema`](../../../packages/regrade/src/history-receipt.ts) | Zod schema | Authored plan content retained by a compact receipt. |
| [`regradeReportOutput`](../../../packages/regrade/src/downstream/report.ts) | Zod schema | Output schema for a regrade report, including plan, history and run evidence. |
| [`vocabularyDispositionValues`](../../../packages/regrade/src/downstream/vocabulary.ts) | constant | All supported dispositions for a vocabulary occurrence. |
| [`vocabularyRegradePlanSchema`](../../../packages/regrade/src/downstream/vocabulary.ts) | Zod schema | Schema for an authored vocabulary regrade plan. |
| [`vocabularyRegradeRunOutput`](../../../packages/regrade/src/downstream/vocabulary.ts) | Zod schema | Output schema for a vocabulary run's plan, ledger and report. |
| [`vocabularyTransitionRecordSchema`](../../../packages/regrade/src/downstream/vocabulary.ts) | Zod schema | Schema for legacy vocabulary transition records read from or written to disk. |
| [`wardenTermRewriteClasses`](../../../packages/regrade/src/downstream/report.ts) | constant | Built-in regrade classes available to the report trail. |

### `@ontrails/regrade` types

| Name | Description |
| --- | --- |
| [`AstIdentifierRenameClassOptions`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | Options for `createAstIdentifierRenameClass`: the rename and its review rules. |
| [`AstRewriteClassOptions`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | Options for `createAstRewriteClass`, including the visitor that finds matches. |
| [`AstRewriteContext`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | Source text, scope and file details passed to an AST rewrite visitor. |
| [`AstRewriteMatch`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | Outcome for one matched AST node: a concrete edit or a request for review. |
| [`AstRewriteVisitResult`](../../../packages/regrade/src/downstream/ast-rewrite.ts) | What an AST rewrite visitor may return for a node: any number of matches. |
| [`FileRenameCandidate`](../../../packages/regrade/src/downstream/file-renames.ts) | A review-only file move proposed from a minimal vocabulary seed. |
| [`FileRenameRegradeRun`](../../../packages/regrade/src/downstream/file-renames.ts) | Report and per-move evidence produced by a governed file rename pass. |
| [`PreparedRegradeRun`](../../../packages/regrade/src/downstream/report.ts) | In-memory class/symbol Regrade evaluation ready for freshness-checked apply. |
| [`PreparedRegradeRunIdentity`](../../../packages/regrade/src/downstream/report.ts) | Caller-authored identity for one prepared Regrade evaluation. |
| [`PreparedVocabularyRegradeRun`](../../../packages/regrade/src/downstream/vocabulary.ts) | In-memory vocabulary evaluation ready for freshness-checked apply. |
| [`RegradeApplySummary`](../../../packages/regrade/src/downstream/report.ts) | Optional write summary for an apply-mode regrade run. |
| [`RegradeClass`](../../../packages/regrade/src/downstream/report.ts) | One named, contract-aware transform. |
| [`RegradeClassContext`](../../../packages/regrade/src/downstream/report.ts) | Source-file context passed to Regrade classes. |
| [`RegradeClassResult`](../../../packages/regrade/src/downstream/report.ts) | Result of applying one regrade class to one source string. |
| [`RegradeFormJudgment`](../../../packages/regrade/src/history-receipt.ts) | Recorded decision for one source form, such as mapped or preserved. |
| [`RegradeHistoryReceipt`](../../../packages/regrade/src/history-receipt.ts) | Compact history of every recorded run for one regrade transition. |
| [`RegradePackageSourceError`](../../../packages/regrade/src/downstream/package-source.ts) | Errors that package source verification can return. |
| [`RegradePackageSourceEvidence`](../../../packages/regrade/src/downstream/package-source.ts) | Proof that an installed package matches the selected artifact, with hashes. |
| [`RegradePackageSourceExpectation`](../../../packages/regrade/src/downstream/package-source.ts) | Published version or local tarball that an installed package must match. |
| [`RegradeReceiptPlan`](../../../packages/regrade/src/history-receipt.ts) | Class or vocabulary plan saved in a regrade history receipt. |
| [`RegradeReceiptPlanProvenance`](../../../packages/regrade/src/history-receipt.ts) | Record of which plan fields were authored and which were derived. |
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
| [`RegradeWardenClassSet`](../../../packages/regrade/src/downstream/report.ts) | Regrade classes loaded from Warden rules, plus any loading problems. |
| [`ResolvedRegradeHistoryReceipt`](../../../packages/regrade/src/history-receipt.ts) | History receipt whose runs each carry their full plan and form judgments. |
| [`ResolvedRegradeHistoryReceiptRun`](../../../packages/regrade/src/history-receipt.ts) | One receipt run with its referenced plan and form judgments filled in. |
| [`VocabularyDisposition`](../../../packages/regrade/src/downstream/vocabulary.ts) | Why a vocabulary occurrence was changed, kept or left for review. |
| [`VocabularyFileRename`](../../../packages/regrade/src/downstream/vocabulary.ts) | One authored root-relative file move in a vocabulary plan. |
| [`VocabularyFileRenameEvidence`](../../../packages/regrade/src/downstream/vocabulary.ts) | Derived reference-closure totals for one governed file move. |
| [`VocabularyFormProposal`](../../../packages/regrade/src/downstream/vocabulary.ts) | One deterministic form proposal synthesized from a vocabulary seed. |
| [`VocabularyOccurrence`](../../../packages/regrade/src/downstream/vocabulary.ts) | One place a vocabulary form was found, with its verdict and reason. |
| [`VocabularyOccurrenceSourceKind`](../../../packages/regrade/src/downstream/vocabulary.ts) | Kind of source comment that contains a vocabulary occurrence. |
| [`VocabularyPreserveInventoryEntry`](../../../packages/regrade/src/downstream/vocabulary.ts) | Preserve rule derived from the live API, with the facts that justify it. |
| [`VocabularyPreserveRule`](../../../packages/regrade/src/downstream/vocabulary.ts) | Rule that keeps matching vocabulary occurrences unchanged. |
| [`VocabularyRegradePlan`](../../../packages/regrade/src/downstream/vocabulary.ts) | Authored plan for renaming one vocabulary term to another across a codebase. |
| [`VocabularyRegradeRun`](../../../packages/regrade/src/downstream/vocabulary.ts) | Plan, occurrence ledger and summary for one vocabulary regrade run. |
| [`VocabularyRegradeScope`](../../../packages/regrade/src/downstream/vocabulary.ts) | Paths and file types a vocabulary plan scans, protects or expects matches in. |
| [`VocabularyRunGate`](../../../packages/regrade/src/downstream/vocabulary.ts) | Completion status of a vocabulary run, with the reasons it is still open. |
| [`VocabularyRunLedger`](../../../packages/regrade/src/downstream/vocabulary.ts) | Every occurrence found in a vocabulary run. |
| [`VocabularyRunReport`](../../../packages/regrade/src/downstream/vocabulary.ts) | Counts and completion status for a vocabulary run. |
| [`VocabularyScopePolicy`](../../../packages/regrade/src/downstream/vocabulary.ts) | Protected paths whose vocabulary matches are counted but not rewritten. |
| [`VocabularyScopeTier`](../../../packages/regrade/src/downstream/vocabulary.ts) | Whether an occurrence is in normal scope or under a protected-path policy. |
| [`VocabularyTransitionRecord`](../../../packages/regrade/src/downstream/vocabulary.ts) | Saved record of a vocabulary run, kept for compatibility. |
| [`VocabularyTransitionRecordEnvironment`](../../../packages/regrade/src/downstream/vocabulary.ts) | Root, commit and engine details saved in a legacy transition record. |
| [`VocabularyTransitionRecordSummary`](../../../packages/regrade/src/downstream/vocabulary.ts) | Location and status of a legacy transition record, attached to a report. |
| [`VocabularyVerdict`](../../../packages/regrade/src/downstream/vocabulary.ts) | What a run decided for an occurrence: applied, deferred, modified or skipped. |
