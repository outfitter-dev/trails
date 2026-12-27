/**
 * Warden CLI command runner.
 *
 * Scans TypeScript files, runs all warden rules, optionally checks drift,
 * and returns a structured report.
 */

import { isAbsolute, relative, resolve } from 'node:path';

import { resolveTrailsProjectRoot } from '@ontrails/config';
import { readTrailsProjectIdentity } from '@ontrails/config/workspace';
import {
  deriveDryRunSupport,
  describeDryRunBlockers,
  getEntityReferences,
  matchesAnyPathGlob,
  resolveSurfaceOverlayBindings,
  surfaceBindingsFromLockOverlays,
  TrailsError,
} from '@ontrails/core';
import type { AnyTrail, SurfaceBindings, Topo } from '@ontrails/core';
import {
  carryForwardTopoGraphForces,
  deriveTopoGraph,
  deriveWorkspaceView,
} from '@ontrails/topography';
import type {
  TopoGraph,
  TopoGraphOverlayRegistration,
  UnownedWorkspaceLockObservation,
} from '@ontrails/topography';

import type {
  EffectiveWardenConfig,
  WardenConfigInput,
  WardenConfigLayer,
  WardenDepth,
  WardenFailOn,
  WardenFormat,
  WardenScope,
  WardenLockMode,
} from './config.js';
import { runWardenAdapterChecks } from './adapter-check.js';
import { resolveWardenConfig } from './config.js';
import { isDraftMarkedFile } from './draft.js';
import { applySafeFixesToSource, hasSafeFixEdits } from './fix.js';
import type { CheckDriftOptions, DriftResult } from './drift.js';
import {
  checkDrift,
  invalidAppLockReason,
  readVerifiedAppGraph,
  staleDriftMessage,
} from './drift.js';
import { loadProjectWardenRules } from './project-rules.js';
import type { ProjectWardenRules } from './project-rules.js';
import { loadGovernedVocabularyHistory } from './regrade-history.js';
import {
  collectProjectDocumentationImportResolutions,
  collectProjectExportedSymbolDefinitions,
  collectProjectImportResolutions,
  collectPublicWorkspaces,
} from './project-context.js';
import {
  collectComposeTargetTrailIds,
  collectTrailIntentsById,
} from './rules/source/composition.js';
import {
  collectEntityDefinitionIds,
  collectEntityReferenceTargetsByName,
} from './rules/source/entities.js';
import { collectResourceDefinitionIds } from './rules/source/resources.js';
import { mayDefineTrailWith } from './rules/source/dry-run-support.js';
import { createScannedSource } from './rules/source/scanned-source.js';
import {
  collectOnTargetSignalIds as collectOnTargetSignalIdsFromAst,
  collectSignalDefinitionIds,
} from './rules/source/signals.js';
import {
  collectCrudTableIds as collectCrudTableIdsFromAst,
  collectReconcileTableIds as collectReconcileTableIdsFromAst,
} from './rules/source/stores.js';
import {
  collectSourceTree,
  findTrailDefinitions,
  offsetToLine,
  parse,
  parseWithDiagnostics,
} from '@ontrails/source';
import type { SourceTreeCollection } from '@ontrails/source';
import { collectFileCrudCoverage } from './rules/incomplete-crud.js';
import { wardenRules, wardenTopoRules } from './rules/index.js';
import { getWardenRuleMetadata } from './rules/metadata.js';
import {
  isWardenDevPermitTestScanTarget,
  isWardenSourceScanTarget,
} from './rules/scan.js';
import type {
  AuthoredMcpSurfaceBindingSet,
  ProjectAwareWardenRule,
  ProjectContext,
  TopoAwareWardenRule,
  TrailDryRunSupport,
  WardenDiagnostic,
  WardenExportedSymbolDefinition,
  WardenGuidance,
  WardenGuidanceLink,
  WardenRule,
  WardenRuleTier,
} from './rules/types.js';
import type { WardenImportResolution } from './resolve.js';

/**
 * Resolved topo input for Warden runs that govern multiple apps.
 */
export interface WardenTopoTarget {
  /** Config-owned app identity enforced when checking committed lock metadata. */
  readonly expectedAppId?: string | undefined;
  /** Optional precomputed topo graph, including graph-only audit annotations. */
  readonly graph?: TopoGraph | undefined;
  /** Stable app/topo label used to tag topo-aware diagnostics. */
  readonly name?: string | undefined;
  /**
   * App-module overlay registrations collected through the shared
   * `resolveTrailsOverlays` channel, so fresh drift and topo-aware rule
   * derivations carry the same overlays the committed lock embeds.
   */
  readonly overlays?: readonly TopoGraphOverlayRegistration[] | undefined;
  /** Whether this app must have committed lock evidence. */
  readonly requireCommittedLock?: boolean | undefined;
  /** App-local root used only when reading that target's committed lock. */
  readonly rootDir?: string | undefined;
  /** Resolved topo module to inspect. */
  readonly topo: Topo;
}

/**
 * Takes a file Warden patched, by absolute path, with its new source and the
 * source the patch started from.
 */
export type WardenSourceWriter = (
  filePath: string,
  source: string,
  original: string
) => Promise<void> | void;

/**
 * Options for the shared Warden runner.
 */
export interface WardenRunOptions {
  /** Root directory to scan for TypeScript files. Defaults to cwd. */
  readonly rootDir?: string | undefined;
  /** Warden config section from `trails.config.ts`, if already loaded. */
  readonly config?: WardenConfigInput | undefined;
  /** Resolved selected Config path, when already known by the caller. */
  readonly configPath?: string | undefined;
  /** CLI/config-layer app names carried through shared resolution. */
  readonly apps?: readonly string[] | undefined;
  /** Include shared adapter authoring checks as Warden diagnostics. */
  readonly adapterCheck?: boolean | undefined;
  /** Cumulative analysis depth for the final M1 surfaces. */
  readonly depth?: WardenDepth | undefined;
  /** Draft-state handling mode for final M1 surfaces. */
  readonly drafts?: EffectiveWardenConfig['drafts'] | undefined;
  /** Failure threshold used to compute `report.passed`. */
  readonly failOn?: WardenFailOn | undefined;
  /**
   * Apply safe source fixes among the run's diagnostics, writing changed files.
   *
   * Only `safety: 'safe'` fixes with concrete edits are applied; review-required,
   * edit-less, and topo diagnostics stay reported but unapplied.
   *
   * When the run reads saved locks and a configured app's lock is invalid or
   * belongs to another app, no fix is applied and the report fails.
   */
  readonly fix?: boolean | undefined;
  /**
   * With `fix`, report the fixes without writing them. The report lists each
   * one under `fixes.proposed`, and drift is checked against the unchanged
   * source.
   */
  readonly previewFixes?: boolean | undefined;
  /**
   * Receives each patched file instead of Warden writing it, so a caller can
   * stage the edits. By default Warden writes the file itself.
   */
  readonly writeSource?: WardenSourceWriter | undefined;
  /** Output format requested by the caller. */
  readonly format?: WardenFormat | undefined;
  /** Root-relative source paths that Warden should not govern. */
  readonly scope?: WardenScope | undefined;
  /** Lockfile mode requested by the caller. */
  readonly lock?: WardenLockMode | undefined;
  /** Suppress lockfile mutation for CI/pre-push callers. */
  readonly noLockMutation?: boolean | undefined;
  /** Environment layer for config resolution. Pass `process.env` at process boundaries. */
  readonly env?: Record<string, string | undefined> | undefined;
  /** Only run lint rules, skip drift detection */
  readonly lintOnly?: boolean | undefined;
  /** Only run drift detection, skip lint rules */
  readonly driftOnly?: boolean | undefined;
  /**
   * Run a single Warden tier. Defaults to all lint tiers plus drift.
   *
   * Selecting a non-drift tier skips drift detection; selecting `drift` skips
   * lint rule dispatch. `lintOnly` and `driftOnly` remain compatibility shims.
   */
  readonly tier?: WardenRuleTier | undefined;
  /**
   * Load project-local Warden rules from `.trails/rules.ts` or `.trails/rules/`.
   *
   * Enabled by default for normal runs so a Trails app can carry migration or
   * repo-local governance with the project instead of shipping it from
   * `@ontrails/warden`. Set to `false` for narrow tests or embedders that need
   * only built-in and explicitly provided rules.
   */
  readonly projectRules?: boolean | undefined;
  /**
   * App topology for drift detection. When provided, enables real topology
   * drift comparison and unlocks the topo-aware rule dispatch path.
   *
   * @remarks
   * Topo-aware rules (both built-in `wardenTopoRules` and `extraTopoRules`)
   * only fire when a `Topo` is supplied. Runs without a topo silently skip
   * topo-aware dispatch — callers that depend on a topo-aware rule firing
   * must pass `topo` explicitly.
   */
  readonly topo?: Topo | undefined;
  /**
   * Multiple resolved topos to govern in one invocation.
   *
   * Source/project rules run once; topo-aware rules run once per target.
   */
  readonly topos?: readonly WardenTopoTarget[] | undefined;
  /**
   * Extra topo-aware rules to run in addition to the built-in registry.
   *
   * Primarily a test hook — production callers should register rules via
   * `wardenTopoRules` in `rules/index.ts`. These rules are only invoked
   * when `topo` is also supplied (see `topo` remarks).
   */
  readonly extraTopoRules?: readonly TopoAwareWardenRule[] | undefined;
  /**
   * Extra source rules to run in addition to the built-in registry.
   *
   * Primarily a test hook — production callers should register durable rules
   * via `wardenRules` in `rules/index.ts`.
   */
  readonly extraSourceRules?: readonly WardenRule[] | undefined;
}

/** Backwards-compatible name for older consumers. */
export type WardenOptions = WardenRunOptions;

/**
 * Aggregate outcome of a `--fix` pass over a run's diagnostics.
 */
export interface WardenFixSummary {
  /** Diagnostics whose safe fix was applied to source. */
  readonly applied: number;
  /** Source files rewritten with patched content. */
  readonly filesChanged: number;
  /** Diagnostics carrying fix metadata left unapplied (review or edit-less). */
  readonly skipped: number;
  /**
   * The diagnostics whose fixes were previewed, present only on a preview.
   * There, `applied` and `filesChanged` count what a real run would do.
   */
  readonly proposed?: readonly WardenDiagnostic[] | undefined;
  /**
   * Why no fix was applied, present only when the run held them all back
   * because a configured app's saved lock cannot be trusted.
   */
  readonly withheldReason?: string | undefined;
}

export interface WardenFixApplication extends WardenFixSummary {
  /** Diagnostics removed from the final report because their safe fix applied. */
  readonly appliedDiagnostics: readonly WardenDiagnostic[];
}

/** Drift evidence for one named topo target before workspace aggregation. */
export interface WardenTopoDriftResult {
  readonly drift: DriftResult;
  readonly name: string;
  readonly rootDir: string;
}

/**
 * Result of a warden run.
 */
export interface WardenReport {
  /** All diagnostics from lint rules */
  readonly diagnostics: readonly WardenDiagnostic[];
  /** Count of error-severity diagnostics */
  readonly errorCount: number;
  /** Count of warn-severity diagnostics */
  readonly warnCount: number;
  /** Drift detection result, or null if skipped */
  readonly drift: DriftResult | null;
  /** Whether the warden run passed (no errors, no drift) */
  readonly passed: boolean;
  /** Effective shared config consumed by this run. */
  readonly effectiveConfig?: EffectiveWardenConfig | undefined;
  /** Resolved topo/app labels governed by this run. */
  readonly topoNames?: readonly string[] | undefined;
  /** Per-target drift evidence retained before workspace aggregation. */
  readonly topoDrift?: readonly WardenTopoDriftResult[] | undefined;
  /** Safe-fix application summary, present only when a `--fix` pass ran. */
  readonly fixes?: WardenFixSummary | undefined;
}

const matchesGlob = (glob: Bun.Glob, path: string): boolean => glob.match(path);

/**
 * Collect Warden scan targets under a directory, excluding generated and test
 * surfaces that should not contribute most committed-source diagnostics.
 */
const collectFilesMatching = (
  collection: NonNullable<ReturnType<typeof collectSourceTree>>,
  pattern: string,
  dot = false
): readonly string[] => {
  const glob = new Bun.Glob(pattern);
  const files: string[] = [];
  for (const file of collection.files) {
    if (
      (dot ||
        !file.path.split('/').some((segment) => segment.startsWith('.'))) &&
      matchesGlob(glob, file.path) &&
      isWardenSourceScanTarget(file.path)
    ) {
      files.push(file.absolutePath);
    }
  }
  return files;
};

const TYPESCRIPT_FILES = '**/*.{ts,tsx,mts,cts}';

const collectTsFiles = (
  collection: NonNullable<ReturnType<typeof collectSourceTree>>
): readonly string[] => collectFilesMatching(collection, TYPESCRIPT_FILES);

const draftModeIncludesFile = (
  filePath: string,
  drafts: EffectiveWardenConfig['drafts']
): boolean => {
  const isDraftFile = isDraftMarkedFile(filePath);
  if (drafts === 'exclude') {
    return !isDraftFile;
  }
  if (drafts === 'only') {
    return isDraftFile;
  }
  return true;
};

const filterSourceFilesByDraftMode = <T extends { readonly filePath: string }>(
  sourceFiles: readonly T[],
  drafts: EffectiveWardenConfig['drafts']
): readonly T[] =>
  drafts === 'include'
    ? sourceFiles
    : sourceFiles.filter((sourceFile) =>
        draftModeIncludesFile(sourceFile.filePath, drafts)
      );

const rootRelativeScopePath = (rootDir: string, filePath: string): string =>
  relative(rootDir, filePath).replaceAll('\\', '/');

const filterSourceFilesByScope = <T extends { readonly filePath: string }>(
  sourceFiles: readonly T[],
  rootDir: string,
  scope: WardenScope
): readonly T[] => {
  if (scope.exclude.length === 0) {
    return sourceFiles;
  }

  return sourceFiles.filter(
    (sourceFile) =>
      !matchesAnyPathGlob(
        rootRelativeScopePath(rootDir, sourceFile.filePath),
        scope.exclude
      )
  );
};

const EMPTY_WARDEN_SCOPE: WardenScope = { exclude: [] };

const collectDevPermitTestFiles = (
  collection: NonNullable<ReturnType<typeof collectSourceTree>>
): readonly string[] => {
  const glob = new Bun.Glob(TYPESCRIPT_FILES);
  const files: string[] = [];
  for (const file of collection.files) {
    if (
      !file.path.split('/').some((segment) => segment.startsWith('.')) &&
      matchesGlob(glob, file.path) &&
      isWardenDevPermitTestScanTarget(file.path)
    ) {
      files.push(file.absolutePath);
    }
  }
  return files;
};

const collectTextScanFiles = (
  collection: NonNullable<ReturnType<typeof collectSourceTree>>
): readonly string[] => [
  ...collectFilesMatching(collection, '**/*.sh', true),
  ...collectFilesMatching(collection, '**/*.bash', true),
  ...collectFilesMatching(collection, '**/*.zsh', true),
  ...collectFilesMatching(collection, '**/*.yml', true),
  ...collectFilesMatching(collection, '**/*.yaml', true),
  ...collectFilesMatching(collection, 'plugin/**/*.json', true),
  ...collectFilesMatching(collection, 'plugin/**/*.jsonc', true),
  ...collectFilesMatching(collection, 'plugin/**/*.toml', true),
  ...collectFilesMatching(collection, 'plugin/**/*.cjs', true),
  ...collectFilesMatching(collection, 'plugin/**/*.mjs', true),
  ...collectFilesMatching(collection, 'scripts/**/*.json', true),
  ...collectFilesMatching(collection, 'scripts/**/*.jsonc', true),
  ...collectFilesMatching(collection, 'scripts/**/*.toml', true),
  ...collectFilesMatching(collection, 'scripts/**/*.cjs', true),
  ...collectFilesMatching(collection, 'scripts/**/*.mjs', true),
  ...collectFilesMatching(collection, '**/package.json', true),
];

const isDocumentationScanTarget = (match: string): boolean => {
  if (
    match === 'AGENTS.md' ||
    match === 'README.md' ||
    /^(?:packages|adapters|apps)(?:\/[^/]+)*\/AGENTS\.md$/.test(match)
  ) {
    return true;
  }
  if (/^(?:packages|adapters|apps)\/[^/]+\/README\.md$/.test(match)) {
    return true;
  }
  return (
    (match.startsWith('plugin/') ||
      (match.startsWith('docs/') &&
        !match.startsWith('docs/adr/') &&
        !match.startsWith('docs/migration/') &&
        !match.startsWith('docs/releases/'))) &&
    match.endsWith('.md')
  );
};

const collectDocumentationFiles = (
  collection: NonNullable<ReturnType<typeof collectSourceTree>>
): readonly string[] => {
  const glob = new Bun.Glob('**/*.md');
  const files: string[] = [];
  for (const file of collection.files) {
    if (
      !file.path.split('/').some((segment) => segment.startsWith('.')) &&
      matchesGlob(glob, file.path) &&
      isWardenSourceScanTarget(file.path) &&
      isDocumentationScanTarget(file.path)
    ) {
      files.push(file.absolutePath);
    }
  }
  return files;
};

interface SourceFile {
  readonly filePath: string;
  readonly kind: 'documentation' | 'text' | 'typescript';
  readonly sourceCode: string;
}

interface UnreadableSourceFile {
  readonly filePath: string;
  readonly message: string;
}

interface MutableProjectContext {
  authoredMcpSurfaceBindingSets:
    | readonly AuthoredMcpSurfaceBindingSet[]
    | undefined;
  dryRunSupportByAppRoot: ReadonlyMap<
    string,
    ReadonlyMap<string, TrailDryRunSupport>
  >;
  dryRunSupportByTrailId: ReadonlyMap<string, TrailDryRunSupport>;
  entityReferencesByName: Map<string, Set<string>>;
  crudTableIds: Set<string>;
  composeTargetTrailIds: Set<string>;
  crudCoverageByEntity: Map<string, Set<string>>;
  knownEntityIds: Set<string>;
  knownResourceIds: Set<string>;
  knownSignalIds: Set<string>;
  knownTrailIds: Set<string>;
  topoTrailIds: Set<string>;
  importResolutionsByFile: Map<string, readonly WardenImportResolution[]>;
  exportedSymbolDefinitionsByName: Map<
    string,
    readonly WardenExportedSymbolDefinition[]
  >;
  governedVocabularyHistoryByTransitionId: ProjectContext['governedVocabularyHistoryByTransitionId'];
  governedVocabularyHistoryIssues: ProjectContext['governedVocabularyHistoryIssues'];
  governedVocabularyHistoryRequired: ProjectContext['governedVocabularyHistoryRequired'];
  documentedImportResolutionsByFile: Map<
    string,
    readonly WardenImportResolution[]
  >;
  onTargetSignalIds: Set<string>;
  publicWorkspaces: ReturnType<typeof collectPublicWorkspaces>;
  reconcileTableIds: Set<string>;
  trailIntentsById: Map<string, 'destroy' | 'read' | 'write'>;
  unownedWorkspaceLocks: readonly UnownedWorkspaceLockObservation[] | undefined;
}

const createMutableProjectContext = (): MutableProjectContext => ({
  authoredMcpSurfaceBindingSets: undefined,
  composeTargetTrailIds: new Set<string>(),
  crudCoverageByEntity: new Map<string, Set<string>>(),
  crudTableIds: new Set<string>(),
  documentedImportResolutionsByFile: new Map<
    string,
    readonly WardenImportResolution[]
  >(),
  dryRunSupportByAppRoot: new Map(),
  dryRunSupportByTrailId: new Map<string, TrailDryRunSupport>(),
  entityReferencesByName: new Map<string, Set<string>>(),
  exportedSymbolDefinitionsByName: new Map(),
  governedVocabularyHistoryByTransitionId: undefined,
  governedVocabularyHistoryIssues: undefined,
  governedVocabularyHistoryRequired: undefined,
  importResolutionsByFile: new Map<string, readonly WardenImportResolution[]>(),
  knownEntityIds: new Set<string>(),
  knownResourceIds: new Set<string>(),
  knownSignalIds: new Set<string>(),
  knownTrailIds: new Set<string>(),
  onTargetSignalIds: new Set<string>(),
  publicWorkspaces: new Map(),
  reconcileTableIds: new Set<string>(),
  topoTrailIds: new Set<string>(),
  trailIntentsById: new Map<string, 'destroy' | 'read' | 'write'>(),
  unownedWorkspaceLocks: undefined,
});

const addEntityReferenceTargets = (
  context: MutableProjectContext,
  entityName: string,
  targets: readonly string[]
): void => {
  const existing = context.entityReferencesByName.get(entityName);
  if (existing) {
    for (const target of targets) {
      existing.add(target);
    }
    return;
  }

  context.entityReferencesByName.set(entityName, new Set(targets));
};

const toProjectContext = (context: MutableProjectContext): ProjectContext => ({
  ...(context.unownedWorkspaceLocks === undefined
    ? {}
    : { unownedWorkspaceLocks: context.unownedWorkspaceLocks }),
  ...(context.authoredMcpSurfaceBindingSets === undefined
    ? {}
    : { authoredMcpSurfaceBindingSets: context.authoredMcpSurfaceBindingSets }),
  ...(context.dryRunSupportByAppRoot.size > 0
    ? { dryRunSupportByAppRoot: context.dryRunSupportByAppRoot }
    : {}),
  ...(context.dryRunSupportByTrailId.size > 0
    ? { dryRunSupportByTrailId: context.dryRunSupportByTrailId }
    : {}),
  ...(context.entityReferencesByName.size > 0
    ? {
        entityReferencesByName: new Map(
          [...context.entityReferencesByName.entries()].map(
            ([name, targets]) => [name, [...targets]]
          )
        ),
      }
    : {}),
  ...(context.crudTableIds.size > 0
    ? { crudTableIds: context.crudTableIds }
    : {}),
  ...(context.crudCoverageByEntity.size > 0
    ? {
        crudCoverageByEntity: new Map(
          [...context.crudCoverageByEntity.entries()].map(
            ([entityId, operations]) => [
              entityId,
              new Set(operations) as ReadonlySet<string>,
            ]
          )
        ),
      }
    : {}),
  composeTargetTrailIds: context.composeTargetTrailIds,
  ...(context.governedVocabularyHistoryByTransitionId === undefined
    ? {}
    : {
        governedVocabularyHistoryByTransitionId:
          context.governedVocabularyHistoryByTransitionId,
      }),
  ...(context.governedVocabularyHistoryIssues === undefined
    ? {}
    : {
        governedVocabularyHistoryIssues:
          context.governedVocabularyHistoryIssues,
      }),
  ...(context.governedVocabularyHistoryRequired === undefined
    ? {}
    : {
        governedVocabularyHistoryRequired:
          context.governedVocabularyHistoryRequired,
      }),
  knownEntityIds: context.knownEntityIds,
  knownResourceIds: context.knownResourceIds,
  knownSignalIds: context.knownSignalIds,
  knownTrailIds: context.knownTrailIds,
  ...(context.topoTrailIds.size > 0
    ? { topoTrailIds: context.topoTrailIds }
    : {}),
  ...(context.importResolutionsByFile.size > 0
    ? { importResolutionsByFile: context.importResolutionsByFile }
    : {}),
  ...(context.documentedImportResolutionsByFile.size > 0
    ? {
        documentedImportResolutionsByFile:
          context.documentedImportResolutionsByFile,
      }
    : {}),
  ...(context.exportedSymbolDefinitionsByName.size > 0
    ? {
        exportedSymbolDefinitionsByName:
          context.exportedSymbolDefinitionsByName,
      }
    : {}),
  ...(context.onTargetSignalIds.size > 0
    ? { onTargetSignalIds: context.onTargetSignalIds }
    : {}),
  ...(context.publicWorkspaces.size > 0
    ? { publicWorkspaces: context.publicWorkspaces }
    : {}),
  ...(context.reconcileTableIds.size > 0
    ? { reconcileTableIds: context.reconcileTableIds }
    : {}),
  trailIntentsById: context.trailIntentsById,
});

const collectKnownEntityIds = (
  sourceCode: string,
  filePath: string,
  knownEntityIds: Set<string>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const id of collectEntityDefinitionIds(ast)) {
    knownEntityIds.add(id);
  }
};

const collectKnownTrailIds = (
  sourceCode: string,
  filePath: string,
  knownTrailIds: Set<string>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const def of findTrailDefinitions(ast)) {
    knownTrailIds.add(def.id);
  }
};

const collectComposedTrailIds = (
  sourceCode: string,
  filePath: string,
  composeTargetTrailIds: Set<string>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const id of collectComposeTargetTrailIds(ast, sourceCode)) {
    composeTargetTrailIds.add(id);
  }
};

const collectKnownResourceIds = (
  sourceCode: string,
  filePath: string,
  knownResourceIds: Set<string>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const id of collectResourceDefinitionIds(ast)) {
    knownResourceIds.add(id);
  }
};

const collectKnownSignalIds = (
  sourceCode: string,
  filePath: string,
  knownSignalIds: Set<string>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const id of collectSignalDefinitionIds(ast)) {
    knownSignalIds.add(id);
  }
};

const collectTrailIntents = (
  sourceCode: string,
  filePath: string,
  trailIntentsById: Map<string, 'destroy' | 'read' | 'write'>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const [id, intent] of collectTrailIntentsById(ast)) {
    trailIntentsById.set(id, intent);
  }
};

const collectCrudTableIds = (
  sourceCode: string,
  filePath: string,
  crudTableIds: Set<string>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const id of collectCrudTableIdsFromAst(ast)) {
    crudTableIds.add(id);
  }
};

const collectOnTargetSignalIds = (
  sourceCode: string,
  filePath: string,
  onTargetSignalIds: Set<string>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const id of collectOnTargetSignalIdsFromAst(ast, sourceCode)) {
    onTargetSignalIds.add(id);
  }
};

const collectCrudCoverageByEntity = (
  sourceCode: string,
  filePath: string,
  coverageByEntity: Map<string, Set<string>>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const [entityId, operations] of collectFileCrudCoverage(
    ast,
    sourceCode
  )) {
    const bucket = coverageByEntity.get(entityId) ?? new Set<string>();
    for (const operation of operations) {
      bucket.add(operation);
    }
    coverageByEntity.set(entityId, bucket);
  }
};

const collectReconcileTableIds = (
  sourceCode: string,
  filePath: string,
  reconcileTableIds: Set<string>
): void => {
  const ast = parse(filePath, sourceCode);
  if (!ast) {
    return;
  }
  for (const id of collectReconcileTableIdsFromAst(ast)) {
    reconcileTableIds.add(id);
  }
};

interface LoadedSourceFiles {
  readonly collection: SourceTreeCollection | null;
  readonly sourceFiles: readonly SourceFile[];
  readonly unreadableFiles: readonly UnreadableSourceFile[];
}

const loadSourceFiles = async (rootDir: string): Promise<LoadedSourceFiles> => {
  const sourceFiles: SourceFile[] = [];
  const unreadableFiles: UnreadableSourceFile[] = [];
  const collection = collectSourceTree(rootDir, {
    classify: (entry) => {
      if (
        entry.kind === 'directory' &&
        ['.git', 'dist', 'node_modules'].includes(entry.name)
      ) {
        return { action: 'skip', reason: 'ignored-directory' };
      }
      if (entry.kind === 'directory') {
        return { action: 'recurse' };
      }
      return entry.kind === 'file'
        ? { action: 'collect' }
        : { action: 'skip', reason: 'unsupported-entry' };
    },
  });
  if (!collection) {
    return { collection, sourceFiles, unreadableFiles };
  }

  const targets: readonly (readonly [
    kind: SourceFile['kind'],
    filePaths: readonly string[],
  ])[] = [
    ['typescript', collectTsFiles(collection)],
    ['text', collectTextScanFiles(collection)],
    ['documentation', collectDocumentationFiles(collection)],
    ['text', collectDevPermitTestFiles(collection)],
  ];
  for (const [kind, filePaths] of targets) {
    for (const filePath of filePaths) {
      try {
        const sourceCode = await Bun.file(filePath).text();
        sourceFiles.push({ filePath, kind, sourceCode });
      } catch (error) {
        unreadableFiles.push({
          filePath,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return { collection, sourceFiles, unreadableFiles };
};

const toTrailDryRunSupport = (
  appTrail: AnyTrail,
  appTopo: Topo
): TrailDryRunSupport => {
  const support = deriveDryRunSupport(appTrail, appTopo);
  return support.supported
    ? { source: support.source }
    : {
        reason: describeDryRunBlockers(support.blockers),
        source: 'unsupported',
      };
};

/**
 * Record how each write and destroy trail answers a dry run.
 *
 * One trail in several topos keeps the answer that supports dry run. Different
 * trails that share an ID and disagree are left out, because a definition found
 * in source does not say which of them it is.
 */
const collectDryRunSupport = (
  topoTargets: readonly WardenTopoTarget[]
): ReadonlyMap<string, TrailDryRunSupport> => {
  const answersById = new Map<string, Map<AnyTrail, TrailDryRunSupport>>();
  for (const { topo: appTopo } of topoTargets) {
    for (const [id, appTrail] of appTopo.trails) {
      if (appTrail.intent === 'read') {
        continue;
      }
      const answers = answersById.get(id) ?? new Map();
      answersById.set(id, answers);
      const known = answers.get(appTrail);
      if (known === undefined || known.source === 'unsupported') {
        answers.set(appTrail, toTrailDryRunSupport(appTrail, appTopo));
      }
    }
  }
  return new Map(
    [...answersById].flatMap(([id, answers]) => {
      const [first, ...others] = answers.values();
      return first && others.every(({ source }) => source === first.source)
        ? [[id, first] as const]
        : [];
    })
  );
};

/**
 * Give each app root its own answers.
 *
 * A configured app that is not loaded gets an empty map, so its files are
 * skipped. That needs every loaded topo to say where it lives; otherwise the
 * app might be one of them.
 */
const collectDryRunSupportByAppRoot = (
  topoTargets: readonly WardenTopoTarget[],
  rootDir: string,
  configuredAppRoots: readonly string[]
): ReadonlyMap<string, ReadonlyMap<string, TrailDryRunSupport>> => {
  const loadedRoots = topoTargets.map((target) =>
    target.rootDir === undefined ? undefined : resolve(rootDir, target.rootDir)
  );
  const appRoots = new Set([
    ...loadedRoots.filter((root) => root !== undefined),
    ...(loadedRoots.includes(undefined) ? [] : configuredAppRoots),
  ]);
  return new Map(
    [...appRoots].map((appRoot) => [
      appRoot,
      collectDryRunSupport(
        topoTargets.filter((_target, index) => loadedRoots[index] === appRoot)
      ),
    ])
  );
};

const collectTopoKnownIds = (
  appTopo: Topo,
  context: MutableProjectContext
): void => {
  for (const name of appTopo.entities.keys()) {
    context.knownEntityIds.add(name);
  }

  for (const id of appTopo.trails.keys()) {
    context.knownTrailIds.add(id);
    context.topoTrailIds.add(id);
  }

  for (const id of appTopo.resources.keys()) {
    context.knownResourceIds.add(id);
  }

  for (const id of appTopo.signals.keys()) {
    context.knownSignalIds.add(id);
  }
};

const collectTopoComposesAndIntents = (
  appTopo: Topo,
  context: MutableProjectContext
): void => {
  for (const trail of appTopo.trails.values()) {
    context.trailIntentsById.set(trail.id, trail.intent);
    for (const composedTrailId of trail.composes) {
      context.composeTargetTrailIds.add(composedTrailId);
    }
  }
};

const collectTopoEntityReferences = (
  appTopo: Topo,
  context: MutableProjectContext
): void => {
  for (const entity of appTopo.listEntities()) {
    addEntityReferenceTargets(
      context,
      entity.name,
      getEntityReferences(entity).map((reference) => reference.entity)
    );
  }
};

const collectTopoTrailContext = (
  appTopo: Topo,
  context: MutableProjectContext
): void => {
  collectTopoKnownIds(appTopo, context);
  collectTopoComposesAndIntents(appTopo, context);
  collectTopoEntityReferences(appTopo, context);
};

const collectFileKnownIds = (
  sourceFile: SourceFile,
  context: MutableProjectContext
): void => {
  collectKnownEntityIds(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.knownEntityIds
  );
  collectKnownTrailIds(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.knownTrailIds
  );
  collectKnownResourceIds(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.knownResourceIds
  );
  collectKnownSignalIds(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.knownSignalIds
  );
};

const collectFileTrailRelationships = (
  sourceFile: SourceFile,
  context: MutableProjectContext
): void => {
  collectComposedTrailIds(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.composeTargetTrailIds
  );
  collectTrailIntents(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.trailIntentsById
  );
};

const collectFileSupplementalProjectContext = (
  sourceFile: SourceFile,
  context: MutableProjectContext
): void => {
  collectCrudTableIds(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.crudTableIds
  );
  collectOnTargetSignalIds(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.onTargetSignalIds
  );
  collectReconcileTableIds(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.reconcileTableIds
  );
  collectCrudCoverageByEntity(
    sourceFile.sourceCode,
    sourceFile.filePath,
    context.crudCoverageByEntity
  );
};

const collectFileProjectContext = (
  sourceFile: SourceFile,
  context: MutableProjectContext
): void => {
  collectFileKnownIds(sourceFile, context);
  collectFileTrailRelationships(sourceFile, context);
  collectFileSupplementalProjectContext(sourceFile, context);
};

const collectFileEntityReferences = (
  sourceFile: SourceFile,
  context: MutableProjectContext
): void => {
  const ast = parse(sourceFile.filePath, sourceFile.sourceCode);
  if (!ast) {
    return;
  }

  const referencesByName = collectEntityReferenceTargetsByName(
    ast,
    context.knownEntityIds
  );
  for (const [entityName, targets] of referencesByName) {
    addEntityReferenceTargets(context, entityName, targets);
  }
};

const collectFileImportResolutions = (
  rootDir: string,
  sourceFiles: readonly SourceFile[],
  context: MutableProjectContext
): void => {
  const resolutionsByFile = collectProjectImportResolutions({
    publicWorkspaces: context.publicWorkspaces,
    rootDir,
    sourceFiles,
  });
  for (const [filePath, resolutions] of resolutionsByFile) {
    context.importResolutionsByFile.set(filePath, resolutions);
  }
};

const collectFileDocumentedImportResolutions = (
  rootDir: string,
  sourceFiles: readonly SourceFile[],
  context: MutableProjectContext
): void => {
  const resolutionsByFile = collectProjectDocumentationImportResolutions({
    publicWorkspaces: context.publicWorkspaces,
    rootDir,
    sourceFiles,
  });
  for (const [filePath, resolutions] of resolutionsByFile) {
    context.documentedImportResolutionsByFile.set(filePath, resolutions);
  }
};

const collectFileExportedSymbolDefinitions = (
  rootDir: string,
  sourceFiles: readonly SourceFile[],
  context: MutableProjectContext
): void => {
  const definitionsByName = collectProjectExportedSymbolDefinitions({
    publicWorkspaces: context.publicWorkspaces,
    rootDir,
    sourceFiles,
  });
  for (const [name, definitions] of definitionsByName) {
    context.exportedSymbolDefinitionsByName.set(name, definitions);
  }
};

/**
 * Resolve per-app authored `mcp` surface bindings across the run's topo
 * targets, so project-aware source rules can compare call-site surface
 * options against the authored default of the app they belong to.
 *
 * Prefers the serialized graph overlays when a target carries a precomputed
 * graph; otherwise reads the app-module overlay registrations. Invalid
 * overlays are skipped here — `surface-overlay-coherence` reports them on
 * the topo-aware path.
 */
const collectAuthoredMcpSurfaceBindingSets = (
  topoTargets: readonly WardenTopoTarget[]
): readonly AuthoredMcpSurfaceBindingSet[] | undefined => {
  const sets: AuthoredMcpSurfaceBindingSet[] = [];
  for (const target of topoTargets) {
    let bindings: SurfaceBindings | undefined;
    try {
      const graphOverlays = target.graph?.overlays;
      bindings =
        graphOverlays === undefined
          ? resolveSurfaceOverlayBindings(target.overlays)?.mcp
          : surfaceBindingsFromLockOverlays(graphOverlays)?.mcp;
    } catch {
      continue;
    }
    if (bindings === undefined) {
      continue;
    }
    sets.push({
      appName: target.name ?? target.topo.name,
      bindings,
      trailIds: [...target.topo.trails.keys()],
    });
  }
  return sets.length > 0 ? sets : undefined;
};

const isFileUnderRoot = (filePath: string, rootDir: string): boolean => {
  const relativePath = relative(rootDir, filePath);
  return (
    relativePath !== '' &&
    !relativePath.startsWith('..') &&
    !isAbsolute(relativePath)
  );
};

/**
 * Resolve the app-local roots that loaded topo targets govern.
 *
 * Returns `null` when any target lacks an app-local root: a root-less target
 * (single-app runs, embedder fixtures) keeps the historical behavior of
 * governing the entire scan, so no file-authored known-id supplement applies.
 */
const governedTargetRoots = (
  topoTargets: readonly WardenTopoTarget[],
  rootDir: string
): readonly string[] | null => {
  const targetRoots = topoTargets.flatMap((target) =>
    target.rootDir === undefined ? [] : [resolve(rootDir, target.rootDir)]
  );
  return targetRoots.length === topoTargets.length ? targetRoots : null;
};

const collectScannedWorkspaces = (
  collection: SourceTreeCollection | null,
  rootDir: string,
  scope: WardenScope
): MutableProjectContext['publicWorkspaces'] =>
  collectPublicWorkspaces(rootDir, {
    collectedPackageJsonPaths: new Set(
      collection?.files
        .filter((file) => file.path.endsWith('package.json'))
        .map((file) => file.path)
    ),
    exclude: scope.exclude,
  });

const buildProjectContext = (
  sourceFiles: readonly SourceFile[],
  collection: SourceTreeCollection | null,
  rootDir: string,
  topoTargets: readonly WardenTopoTarget[] = [],
  scope: WardenScope = EMPTY_WARDEN_SCOPE,
  authoredMcpSurfaceBindingSets?:
    | readonly AuthoredMcpSurfaceBindingSet[]
    | undefined,
  unownedWorkspaceLocks?:
    | readonly UnownedWorkspaceLockObservation[]
    | undefined,
  configuredAppRoots: readonly string[] = []
): ProjectContext => {
  const context = createMutableProjectContext();
  const governedHistory = loadGovernedVocabularyHistory(rootDir);
  context.governedVocabularyHistoryByTransitionId =
    governedHistory.byTransitionId;
  context.governedVocabularyHistoryIssues = governedHistory.issues;
  context.authoredMcpSurfaceBindingSets = authoredMcpSurfaceBindingSets;
  context.unownedWorkspaceLocks = unownedWorkspaceLocks;
  const typeScriptSourceFiles = sourceFiles.filter(
    (sourceFile) => sourceFile.kind === 'typescript'
  );
  const documentationSourceFiles = sourceFiles.filter(
    (sourceFile) => sourceFile.kind === 'documentation'
  );
  context.publicWorkspaces = collectScannedWorkspaces(
    collection,
    rootDir,
    scope
  );
  context.governedVocabularyHistoryRequired =
    context.publicWorkspaces.has('@ontrails/warden');

  if (topoTargets.length > 0) {
    for (const target of topoTargets) {
      collectTopoTrailContext(target.topo, context);
    }
    context.dryRunSupportByTrailId = collectDryRunSupport(topoTargets);
    context.dryRunSupportByAppRoot = collectDryRunSupportByAppRoot(
      topoTargets,
      rootDir,
      configuredAppRoots
    );
    // Loaded topos stay authoritative for the files under their app-local
    // roots, but a workspace scan can cover configured apps outside a
    // narrowed `--app` selection. Supplement the known-id sets with
    // file-authored definitions for files no loaded target governs so
    // existence rules (`on-references-exist`, `resource-exists`,
    // `entity-exists`) do not flag honest references in unselected apps.
    // Strict topo membership stays on `topoTrailIds`, topo-derived only.
    const governedRoots = governedTargetRoots(topoTargets, rootDir);
    for (const sourceFile of typeScriptSourceFiles) {
      if (
        governedRoots !== null &&
        !governedRoots.some((root) =>
          isFileUnderRoot(sourceFile.filePath, root)
        )
      ) {
        collectFileKnownIds(sourceFile, context);
      }
      collectFileSupplementalProjectContext(sourceFile, context);
    }
  } else {
    for (const sourceFile of typeScriptSourceFiles) {
      collectFileProjectContext(sourceFile, context);
    }
  }

  for (const sourceFile of typeScriptSourceFiles) {
    collectFileEntityReferences(sourceFile, context);
  }
  collectFileImportResolutions(rootDir, typeScriptSourceFiles, context);
  collectFileDocumentedImportResolutions(
    rootDir,
    documentationSourceFiles,
    context
  );
  collectFileExportedSymbolDefinitions(rootDir, typeScriptSourceFiles, context);

  return {
    ...toProjectContext(context),
    scannedSource: createScannedSource(
      rootDir,
      typeScriptSourceFiles.map((sourceFile) => sourceFile.filePath)
    ),
  };
};

const isProjectAwareRule = (rule: WardenRule): rule is ProjectAwareWardenRule =>
  'checkWithContext' in rule;

const createOptionsDiagnostic = (message: string): WardenDiagnostic => ({
  filePath: '<warden-options>',
  line: 1,
  message,
  rule: 'warden-options',
  severity: 'error',
});

const emptyProjectWardenRules = (): ProjectWardenRules => ({
  diagnostics: [],
  sourceRules: [],
  topoRules: [],
});

const loadProjectRulesForRun = async (
  rootDir: string,
  options: WardenRunOptions,
  runLint: boolean
): Promise<ProjectWardenRules> => {
  if (!runLint || options.projectRules === false) {
    return emptyProjectWardenRules();
  }
  return loadProjectWardenRules(rootDir);
};

interface WardenRuleSelector {
  readonly depth?: WardenDepth | undefined;
  readonly tier?: WardenRuleTier | undefined;
}

const depthIncludesTier = (
  depth: WardenDepth,
  tier: WardenRuleTier
): boolean => {
  switch (depth) {
    case 'source': {
      return tier === 'source-static';
    }
    case 'project': {
      return tier === 'source-static' || tier === 'project-static';
    }
    case 'topo': {
      return (
        tier === 'source-static' ||
        tier === 'project-static' ||
        tier === 'topo-aware'
      );
    }
    case 'all': {
      return true;
    }
    default: {
      return false;
    }
  }
};

const ruleMatchesTier = (
  metadata: ReturnType<typeof getWardenRuleMetadata>,
  tier: WardenRuleTier | undefined
): boolean => {
  if (!tier) {
    return true;
  }

  if (!metadata) {
    return false;
  }

  return tier === 'advisory'
    ? metadata.scope === 'advisory'
    : metadata.tier === tier;
};

const ruleMatchesDepth = (
  metadata: ReturnType<typeof getWardenRuleMetadata>,
  depth: WardenDepth | undefined
): boolean => {
  if (!depth) {
    return true;
  }

  if (!metadata) {
    return false;
  }

  if (metadata.scope === 'advisory') {
    return depth === 'all';
  }

  return depthIncludesTier(depth, metadata.tier);
};

const isSelectedRule = (
  rule: WardenRule | TopoAwareWardenRule,
  selector: WardenRuleSelector
): boolean => {
  const metadata = getWardenRuleMetadata(rule);
  return selector.tier
    ? ruleMatchesTier(metadata, selector.tier)
    : ruleMatchesDepth(metadata, selector.depth);
};

const selectorIncludesProjectChecks = (
  selector: WardenRuleSelector
): boolean => {
  if (selector.tier !== undefined) {
    return selector.tier !== 'source-static';
  }
  return (
    selector.depth === undefined ||
    depthIncludesTier(selector.depth, 'project-static')
  );
};

const isSelectedProjectRule = (
  rule: WardenRule,
  selector: WardenRuleSelector
): boolean =>
  selectorIncludesProjectChecks(selector) &&
  (selector.tier === 'project-static' || isSelectedRule(rule, selector));

const isSelectedTopoRule = (
  rule: TopoAwareWardenRule,
  selector: WardenRuleSelector
): boolean => {
  const metadata = getWardenRuleMetadata(rule);
  if (selector.tier) {
    return metadata
      ? ruleMatchesTier(metadata, selector.tier)
      : selector.tier === 'topo-aware';
  }

  return metadata ? ruleMatchesDepth(metadata, selector.depth) : true;
};

const TRAILS_REPOSITORY_DOCS =
  'https://github.com/outfitter-dev/trails/blob/main/';

/**
 * Built-in rules name documents by their path in the Trails repository, which
 * the checked app does not contain, so a report also carries their URL.
 */
const withDocumentUrls = (guidance: WardenGuidance): WardenGuidance =>
  guidance.docs === undefined
    ? guidance
    : {
        ...guidance,
        docs: guidance.docs.map((link) =>
          link.path === undefined || link.url !== undefined
            ? link
            : { ...link, url: `${TRAILS_REPOSITORY_DOCS}${link.path}` }
        ),
      };

const withDiagnosticGuidance = (
  diagnostic: WardenDiagnostic
): WardenDiagnostic => {
  if (diagnostic.guidance !== undefined) {
    return diagnostic;
  }

  const guidance = getWardenRuleMetadata(diagnostic.rule)?.guidance;
  return guidance === undefined
    ? diagnostic
    : { ...diagnostic, guidance: withDocumentUrls(guidance) };
};

const topoRuleFailureDiagnostic = (
  rule: TopoAwareWardenRule,
  error: unknown
): WardenDiagnostic => {
  const cause = error instanceof Error ? error : new Error(String(error));
  return {
    filePath: '<topo>',
    line: 1,
    message: `Topo-aware rule "${rule.name}" threw: ${cause.message}`,
    rule: rule.name,
    severity: 'error',
  };
};

const topoIssueText = (issue: unknown): string | undefined => {
  if (typeof issue !== 'object' || issue === null) {
    return undefined;
  }
  const message = 'message' in issue ? issue.message : undefined;
  const trailId = 'trailId' in issue ? issue.trailId : undefined;
  if (typeof message !== 'string') {
    return undefined;
  }
  return typeof trailId === 'string' && trailId !== ''
    ? `${message} (${trailId})`
    : message;
};

/** Describe a topo that no rule could inspect, with each validation issue. */
const invalidTopoDiagnostic = (error: unknown): WardenDiagnostic => {
  const cause = error instanceof Error ? error : new Error(String(error));
  const issues =
    cause instanceof TrailsError && Array.isArray(cause.context?.['issues'])
      ? cause.context['issues'].flatMap((issue) => topoIssueText(issue) ?? [])
      : [];
  const detail = issues.length === 0 ? '' : `: ${issues.join('; ')}`;
  return {
    filePath: '<topo>',
    line: 1,
    message: `${cause.message}${detail}. No topo-aware rule ran.`,
    rule: 'topo-load',
    severity: 'error',
  };
};

/**
 * Run all registered topo-aware rules against the resolved topo.
 *
 * Topo-aware rules fire exactly once per run (not per file) because they
 * inspect the compiled trail graph, not source text.
 */
const lintTopo = async (
  appTopo: Topo,
  graph: TopoGraph | undefined,
  committedGraph: TopoGraph | undefined,
  overlays: readonly TopoGraphOverlayRegistration[] | undefined,
  extraTopoRules: readonly TopoAwareWardenRule[],
  selector: WardenRuleSelector
): Promise<readonly WardenDiagnostic[]> => {
  const diagnostics: WardenDiagnostic[] = [];
  const rules: readonly TopoAwareWardenRule[] = [
    ...wardenTopoRules.values(),
    ...extraTopoRules,
  ].filter((rule) => isSelectedTopoRule(rule, selector));
  if (rules.length === 0) {
    return diagnostics;
  }
  let contextGraph: TopoGraph;
  try {
    const derivedGraph = graph ?? deriveTopoGraph(appTopo, { overlays });
    contextGraph =
      graph === undefined && committedGraph !== undefined
        ? carryForwardTopoGraphForces(committedGraph, derivedGraph)
        : derivedGraph;
  } catch (error) {
    return [invalidTopoDiagnostic(error)];
  }

  for (const rule of rules) {
    try {
      diagnostics.push(
        ...(await rule.checkTopo(appTopo, { graph: contextGraph, overlays }))
      );
    } catch (error) {
      diagnostics.push(topoRuleFailureDiagnostic(rule, error));
    }
  }
  return diagnostics;
};

const SOURCE_PARSE_RULE = 'source-parse';

const sourceParseDiagnostic = (
  filePath: string,
  line: number,
  message: string
): WardenDiagnostic => ({
  filePath,
  line,
  message,
  rule: SOURCE_PARSE_RULE,
  severity: 'error',
});

/**
 * Report each file the source rules cannot judge.
 *
 * The parser recovers what it can from a file with syntax errors, and a rule
 * that finds nothing in the rest would make the file look clean.
 */
const collectSourceParseDiagnostics = (
  sourceFiles: readonly SourceFile[],
  unreadableFiles: readonly UnreadableSourceFile[]
): readonly WardenDiagnostic[] => {
  const diagnostics = unreadableFiles.map(({ filePath, message }) =>
    sourceParseDiagnostic(
      filePath,
      1,
      `Warden could not read this file, so no rule checked it: ${message}`
    )
  );
  for (const { filePath, kind, sourceCode } of sourceFiles) {
    if (kind !== 'typescript') {
      continue;
    }
    const [error] = parseWithDiagnostics(filePath, sourceCode).diagnostics;
    if (error) {
      diagnostics.push(
        sourceParseDiagnostic(
          filePath,
          offsetToLine(sourceCode, error.labels[0]?.start ?? 0),
          `Syntax error: ${error.message.replace(/\.$/u, '')}. Warden cannot check a file that does not parse. Fix the syntax and run it again.`
        )
      );
    }
  }
  return diagnostics;
};

const PROJECT_CHECK_PATH = '<project>';

/** Run one rule, turning a thrown error into a finding against that rule. */
const runSourceRule = (
  rule: WardenRule,
  filePath: string,
  check: () => readonly WardenDiagnostic[]
): readonly WardenDiagnostic[] => {
  try {
    return [...check()];
  } catch (error) {
    const cause = error instanceof Error ? error : new Error(String(error));
    return [
      {
        filePath,
        line: 1,
        message: `Rule "${rule.name}" threw: ${cause.message}`,
        rule: rule.name,
        severity: 'error',
      },
    ];
  }
};

const lintSourceFiles = (
  sourceFiles: readonly SourceFile[],
  context: ProjectContext,
  extraSourceRules: readonly WardenRule[],
  selector: WardenRuleSelector
): readonly WardenDiagnostic[] => {
  const diagnostics: WardenDiagnostic[] = [];
  const rules = [...wardenRules.values(), ...extraSourceRules];
  for (const rule of rules) {
    if (!(isSelectedProjectRule(rule, selector) && isProjectAwareRule(rule))) {
      continue;
    }
    diagnostics.push(
      ...runSourceRule(
        rule,
        PROJECT_CHECK_PATH,
        () => rule.checkProject?.(context) ?? []
      )
    );
  }
  for (const sourceFile of sourceFiles) {
    for (const rule of rules) {
      if (
        sourceFile.kind === 'text' &&
        !rule.sourceKinds?.includes('text') &&
        rule.name !== 'no-dev-permit-in-source' &&
        rule.name !== 'public-internal-deep-imports'
      ) {
        continue;
      }

      if (
        sourceFile.kind === 'documentation' &&
        !rule.sourceKinds?.includes('documentation') &&
        rule.name !== 'public-internal-deep-imports'
      ) {
        continue;
      }

      if (!isSelectedRule(rule, selector)) {
        continue;
      }

      const { filePath, sourceCode } = sourceFile;
      diagnostics.push(
        ...runSourceRule(rule, filePath, () =>
          isProjectAwareRule(rule)
            ? rule.checkWithContext(sourceCode, filePath, context)
            : rule.check(sourceCode, filePath)
        )
      );
    }
  }
  return diagnostics;
};

const tagTopoDiagnostic = (
  diagnostic: WardenDiagnostic,
  topoName: string | undefined
): WardenDiagnostic =>
  topoName === undefined ? diagnostic : { ...diagnostic, topoName };

const lintTopoTargets = async (
  rootDir: string,
  lockMode: EffectiveWardenConfig['lock'],
  topoTargets: readonly WardenTopoTarget[],
  extraTopoRules: readonly TopoAwareWardenRule[],
  selector: WardenRuleSelector,
  tagDiagnostics: boolean
): Promise<readonly WardenDiagnostic[]> => {
  const diagnostics: WardenDiagnostic[] = [];

  for (const target of topoTargets) {
    const expectedAppId = target.expectedAppId ?? target.topo.name;
    const committedGraph =
      target.graph === undefined && lockMode !== 'skip'
        ? await readVerifiedAppGraph(resolve(target.rootDir ?? rootDir), {
            expectedAppId,
            requireAppScope: target.expectedAppId !== undefined,
          })
        : undefined;
    const topoDiagnostics = await lintTopo(
      target.topo,
      target.graph,
      committedGraph,
      target.overlays,
      extraTopoRules,
      selector
    );
    const topoName = target.name ?? target.topo.name;
    diagnostics.push(
      ...(tagDiagnostics
        ? topoDiagnostics.map((diagnostic) =>
            tagTopoDiagnostic(diagnostic, topoName)
          )
        : topoDiagnostics)
    );
  }

  return diagnostics;
};

const selectorIncludesTopoRules = (selector: WardenRuleSelector): boolean => {
  if (selector.tier) {
    return selector.tier === 'advisory' || selector.tier === 'topo-aware';
  }

  return !selector.depth || depthIncludesTier(selector.depth, 'topo-aware');
};

/**
 * Lint all files against all warden rules.
 */
interface WardenLintResult {
  readonly diagnostics: readonly WardenDiagnostic[];
  readonly sourceFiles: readonly SourceFile[];
}

interface WorkspaceLockCollectionResult {
  readonly diagnostics: readonly WardenDiagnostic[];
  readonly observations?:
    | readonly UnownedWorkspaceLockObservation[]
    | undefined;
}

interface ConfiguredApp {
  readonly id: string;
  readonly rootDir: string;
}

/** Find the workspace's apps, including ones this run did not load. */
const readConfiguredApps = async (
  rootDir: string,
  configPath: string | undefined
): Promise<readonly ConfiguredApp[]> => {
  try {
    const identity = await readTrailsProjectIdentity({
      boundaryDir: rootDir,
      configPath,
      startDir: rootDir,
    });
    return identity.apps.map((app) => ({
      id: app.id,
      rootDir: resolve(identity.rootDir, app.root),
    }));
  } catch {
    // The workspace lock check reports a config that cannot be read.
    return [];
  }
};

const collectUnownedWorkspaceLocks = async (
  rootDir: string,
  scope: WardenScope,
  configPath: string | undefined
): Promise<WorkspaceLockCollectionResult> => {
  try {
    const identity = await readTrailsProjectIdentity({
      boundaryDir: rootDir,
      configPath,
      startDir: rootDir,
    });
    if (identity.workspace === undefined) {
      return { diagnostics: [] };
    }
    const workspace = await deriveWorkspaceView({ identity });
    const observations = workspace.evidence.unownedLocks
      .map((observation) => ({
        ...observation,
        path: rootRelativeScopePath(
          rootDir,
          resolve(identity.rootDir, observation.path)
        ),
      }))
      .filter(
        (observation) => !matchesAnyPathGlob(observation.path, scope.exclude)
      );
    return {
      diagnostics: [],
      observations,
    };
  } catch (error) {
    return {
      diagnostics: [
        {
          filePath: configPath ?? rootDir,
          line: 1,
          message: `Failed to inspect Trails project identity for workspace lock ownership: ${error instanceof Error ? error.message : String(error)}`,
          rule: 'warden-config',
          severity: 'error',
        },
      ],
    };
  }
};

/**
 * Build only what the topo-aware source rules read.
 *
 * They look at the trails the loaded topos define, so the facts other rules
 * gather from every file are left out. Imports are resolved only when a file
 * may define one of those trails.
 */
const buildDryRunContext = (
  sourceFiles: readonly SourceFile[],
  collection: SourceTreeCollection | null,
  rootDir: string,
  topoTargets: readonly WardenTopoTarget[],
  scope: WardenScope,
  configuredAppRoots: readonly string[]
): ProjectContext => {
  const context = createMutableProjectContext();
  context.dryRunSupportByTrailId = collectDryRunSupport(topoTargets);
  context.dryRunSupportByAppRoot = collectDryRunSupportByAppRoot(
    topoTargets,
    rootDir,
    configuredAppRoots
  );
  const typeScriptSourceFiles = sourceFiles.filter(
    (sourceFile) => sourceFile.kind === 'typescript'
  );
  const hasFileToCheck = typeScriptSourceFiles.some((sourceFile) =>
    mayDefineTrailWith(context, sourceFile.sourceCode, sourceFile.filePath, [
      'derived',
      'unsupported',
    ])
  );
  if (!hasFileToCheck) {
    return toProjectContext(context);
  }
  context.publicWorkspaces = collectScannedWorkspaces(
    collection,
    rootDir,
    scope
  );
  collectFileImportResolutions(rootDir, typeScriptSourceFiles, context);
  return {
    ...toProjectContext(context),
    scannedSource: createScannedSource(
      rootDir,
      typeScriptSourceFiles.map((sourceFile) => sourceFile.filePath)
    ),
  };
};

const lintFiles = async (
  rootDir: string,
  drafts: EffectiveWardenConfig['drafts'],
  scope: EffectiveWardenConfig['scope'],
  lockMode: EffectiveWardenConfig['lock'],
  topoTargets: readonly WardenTopoTarget[],
  extraTopoRules: readonly TopoAwareWardenRule[],
  extraSourceRules: readonly WardenRule[],
  selector: WardenRuleSelector,
  configPath: string | undefined
): Promise<WardenLintResult> => {
  const loaded = await loadSourceFiles(rootDir);
  const sourceFiles = filterSourceFilesByScope(
    filterSourceFilesByDraftMode(loaded.sourceFiles, drafts),
    rootDir,
    scope
  );
  const onlyTopoAware = selector.tier === 'topo-aware';
  const parseDiagnostics = onlyTopoAware
    ? []
    : collectSourceParseDiagnostics(
        sourceFiles,
        filterSourceFilesByScope(
          filterSourceFilesByDraftMode(loaded.unreadableFiles, drafts),
          rootDir,
          scope
        )
      );
  const workspaceLocks =
    !onlyTopoAware && selectorIncludesProjectChecks(selector)
      ? await collectUnownedWorkspaceLocks(rootDir, scope, configPath)
      : { diagnostics: [] };
  const configuredApps =
    topoTargets.length > 0 ? await readConfiguredApps(rootDir, configPath) : [];
  const configuredAppRoots = configuredApps.map((app) => app.rootDir);
  const needsOnlyDryRunFacts =
    onlyTopoAware &&
    !extraSourceRules.some((rule) => isSelectedRule(rule, selector));
  const context = needsOnlyDryRunFacts
    ? buildDryRunContext(
        sourceFiles,
        loaded.collection,
        rootDir,
        topoTargets,
        scope,
        configuredAppRoots
      )
    : buildProjectContext(
        sourceFiles,
        loaded.collection,
        rootDir,
        topoTargets,
        scope,
        collectAuthoredMcpSurfaceBindingSets(topoTargets),
        workspaceLocks.observations,
        configuredAppRoots
      );
  const allDiagnostics: WardenDiagnostic[] = [
    ...workspaceLocks.diagnostics,
    ...parseDiagnostics,
    ...lintSourceFiles(sourceFiles, context, extraSourceRules, selector),
  ];

  if (topoTargets.length > 0 && selectorIncludesTopoRules(selector)) {
    allDiagnostics.push(
      ...(await lintTopoTargets(
        rootDir,
        lockMode,
        topoTargets,
        extraTopoRules,
        selector,
        onlyTopoAware || topoTargets.length > 1
      ))
    );
  }

  return {
    diagnostics: allDiagnostics,
    sourceFiles: onlyTopoAware ? [] : sourceFiles,
  };
};

const topoTargetsFromOptions = (
  options: WardenRunOptions
): readonly WardenTopoTarget[] => {
  if (options.topos !== undefined && options.topos.length > 0) {
    return options.topos;
  }

  return options.topo ? [{ name: options.topo.name, topo: options.topo }] : [];
};

const aggregateDriftHash = (
  topoTargets: readonly WardenTopoTarget[],
  driftResults: readonly DriftResult[]
): string => {
  const currentHashes = new Set(
    driftResults.map((result) => result.currentHash)
  );
  const [onlyHash] = currentHashes;
  if (currentHashes.size === 1 && onlyHash !== undefined) {
    return onlyHash;
  }

  const payload = driftResults
    .map((result, index) => {
      const target = topoTargets[index];
      return {
        currentHash: result.currentHash,
        topoName: target?.name ?? target?.topo.name ?? `topo-${String(index)}`,
      };
    })
    .toSorted((left, right) => left.topoName.localeCompare(right.topoName));
  const hasher = new Bun.CryptoHasher('sha256');
  hasher.update(JSON.stringify(payload));
  return hasher.digest('hex');
};

const aggregateNamedHashes = (
  topoTargets: readonly WardenTopoTarget[],
  hashes: readonly string[]
): string => {
  const payload = hashes
    .map((hash, index) => {
      const target = topoTargets[index];
      return {
        hash,
        topoName: target?.name ?? target?.topo.name ?? `topo-${String(index)}`,
      };
    })
    .toSorted((left, right) => left.topoName.localeCompare(right.topoName));
  const hasher = new Bun.CryptoHasher('sha256');
  hasher.update(JSON.stringify(payload));
  return hasher.digest('hex');
};

const aggregateCommittedHashes = (
  topoTargets: readonly WardenTopoTarget[],
  driftResults: readonly DriftResult[]
): string | null => {
  const hashes = driftResults.map((result) => result.committedHash);
  return hashes.some((hash) => hash === null)
    ? null
    : aggregateNamedHashes(topoTargets, hashes as string[]);
};

const describeTopoDriftHash = (
  topoTargets: readonly WardenTopoTarget[],
  driftResults: readonly DriftResult[]
): string =>
  driftResults
    .map((result, index) => {
      const target = topoTargets[index];
      const topoName =
        target?.name ?? target?.topo.name ?? `topo-${String(index)}`;
      return `${topoName}=${result.committedHash ?? '<none>'}`;
    })
    .join(', ');

const requireCommittedLockEvidence = (
  rootDir: string,
  target: WardenTopoTarget | undefined,
  drift: DriftResult
): DriftResult => {
  if (
    target?.requireCommittedLock !== true ||
    drift.committedHash !== null ||
    drift.blockedReason !== undefined
  ) {
    return drift;
  }

  const appId = target.name ?? target.topo.name;
  const lockPath = resolve(target.rootDir ?? rootDir, 'trails.lock');
  return {
    blockedReason:
      target.expectedAppId === undefined
        ? `App "${appId}" has no trails.lock at ${lockPath}. Run \`trails compile\` and commit the file.`
        : `Required app "${appId}" has no committed trails.lock at ${lockPath}. Regenerate with \`trails compile --app ${appId}\` from the workspace root.`,
    committedHash: null,
    currentHash: 'blocked',
    stale: true,
  };
};

interface WardenDriftCheck {
  readonly drift: DriftResult;
  readonly topoDrift?: readonly WardenTopoDriftResult[] | undefined;
}

const targetDriftCheckOptions = (
  target: WardenTopoTarget | undefined
): CheckDriftOptions | undefined =>
  target === undefined
    ? undefined
    : {
        ...(target.expectedAppId === undefined
          ? {}
          : { expectedAppId: target.expectedAppId }),
        overlays: target.overlays,
      };

const checkDriftForTopoTargets = async (
  rootDir: string,
  topoTargets: readonly WardenTopoTarget[]
): Promise<WardenDriftCheck> => {
  if (topoTargets.length <= 1) {
    const [target] = topoTargets;
    const drift = requireCommittedLockEvidence(
      rootDir,
      target,
      await checkDrift(
        resolve(target?.rootDir ?? rootDir),
        target?.topo,
        targetDriftCheckOptions(target)
      )
    );
    return {
      drift,
      ...(target === undefined
        ? {}
        : {
            topoDrift: [
              {
                drift,
                name: target.name ?? target.topo.name,
                rootDir: resolve(target.rootDir ?? rootDir),
              },
            ],
          }),
    };
  }

  const targetRoots = topoTargets.map((target) =>
    resolve(target.rootDir ?? rootDir)
  );
  const uncheckedDriftResults = await Promise.all(
    topoTargets.map((target, index) =>
      checkDrift(
        targetRoots[index] as string,
        target.topo,
        targetDriftCheckOptions(target)
      )
    )
  );
  const driftResults = uncheckedDriftResults.map((drift, index) =>
    requireCommittedLockEvidence(rootDir, topoTargets[index], drift)
  );
  const topoDrift = topoTargets.map((target, index) => ({
    drift: driftResults[index] as DriftResult,
    name: target.name ?? target.topo.name,
    rootDir: targetRoots[index] as string,
  }));
  const sharedLockRoot = new Set(targetRoots).size === 1;
  let committedHash: string | null;
  if (sharedLockRoot) {
    const committedHashes = new Set(
      driftResults.map((result) => result.committedHash)
    );
    if (committedHashes.size > 1) {
      return {
        drift: {
          blockedReason: `multi-topo drift expected one committed trails.lock hash but found conflicting hashes: ${describeTopoDriftHash(topoTargets, driftResults)}`,
          committedHash: null,
          currentHash: 'blocked',
          stale: true,
        },
        topoDrift,
      };
    }
    committedHash = driftResults[0]?.committedHash ?? null;
  } else {
    committedHash = aggregateCommittedHashes(topoTargets, driftResults);
  }
  const blockedReasons = driftResults.flatMap((result, index) => {
    if (result.blockedReason === undefined) {
      return [];
    }
    const target = topoTargets[index];
    const topoName =
      target?.name ?? target?.topo.name ?? `topo-${String(index)}`;
    return [`${topoName}: ${result.blockedReason}`];
  });

  if (blockedReasons.length > 0) {
    return {
      drift: {
        blockedReason: blockedReasons.join('; '),
        committedHash,
        currentHash: 'blocked',
        stale: true,
      },
      topoDrift,
    };
  }

  const currentHash = sharedLockRoot
    ? aggregateDriftHash(topoTargets, driftResults)
    : aggregateNamedHashes(
        topoTargets,
        driftResults.map((result) => result.currentHash)
      );
  const driftedOverlayNamespaces = [
    ...new Set(
      driftResults.flatMap((result) => result.driftedOverlayNamespaces ?? [])
    ),
  ].toSorted();
  return {
    drift: {
      committedHash,
      currentHash,
      ...(driftedOverlayNamespaces.length === 0
        ? {}
        : { driftedOverlayNamespaces }),
      stale: sharedLockRoot
        ? committedHash !== null && committedHash !== currentHash
        : driftResults.some((result) => result.stale),
    },
    topoDrift,
  };
};

const shouldRunLint = (options: WardenRunOptions): boolean =>
  options.tier ? options.tier !== 'drift' : !options.driftOnly;

const adapterDiagnosticsForRun = (
  rootDir: string,
  options: WardenRunOptions
): readonly WardenDiagnostic[] =>
  options.adapterCheck ? runWardenAdapterChecks(rootDir) : [];

const shouldRunDrift = (
  options: WardenRunOptions,
  effectiveConfig: EffectiveWardenConfig
): boolean => {
  if (effectiveConfig.lock === 'skip') {
    return false;
  }

  if (options.tier) {
    return options.tier === 'drift';
  }

  if (options.lintOnly) {
    return false;
  }

  return options.driftOnly || effectiveConfig.depth === 'all';
};

const reportPassed = ({
  drift,
  errorCount,
  failOn,
  warnCount,
}: {
  readonly drift: DriftResult | null;
  readonly errorCount: number;
  readonly failOn: WardenFailOn;
  readonly warnCount: number;
}): boolean =>
  errorCount === 0 &&
  (failOn === 'error' || warnCount === 0) &&
  !(drift?.stale ?? false) &&
  drift?.blockedReason === undefined;

const buildCliConfigLayer = (options: WardenRunOptions): WardenConfigLayer => ({
  ...(options.apps ? { apps: [...options.apps] } : {}),
  ...(options.depth ? { depth: options.depth } : {}),
  ...(options.drafts ? { drafts: options.drafts } : {}),
  ...(options.failOn ? { failOn: options.failOn } : {}),
  ...(options.format ? { format: options.format } : {}),
  ...(options.scope ? { scope: options.scope } : {}),
  ...(options.lock ? { lock: options.lock } : {}),
  ...(options.noLockMutation === undefined
    ? {}
    : { noLockMutation: options.noLockMutation }),
});

const fixSummary = (
  application: WardenFixApplication,
  preview: boolean
): WardenFixSummary => ({
  applied: application.applied,
  filesChanged: application.filesChanged,
  ...(preview ? { proposed: application.appliedDiagnostics } : {}),
  skipped: application.skipped,
  ...(application.withheldReason === undefined
    ? {}
    : { withheldReason: application.withheldReason }),
});

const filterAppliedFixDiagnostics = (
  diagnostics: readonly WardenDiagnostic[],
  appliedDiagnostics: readonly WardenDiagnostic[]
): readonly WardenDiagnostic[] => {
  if (appliedDiagnostics.length === 0) {
    return diagnostics;
  }
  const applied = new Set(appliedDiagnostics);
  return diagnostics.filter((diagnostic) => !applied.has(diagnostic));
};

const changedSource = (
  application: WardenFixApplication | undefined
): boolean => application !== undefined && application.filesChanged > 0;

const blockedDriftAfterSourceFixes = (): DriftResult => ({
  blockedReason:
    'Source fixes were applied; rerun Warden to refresh drift evidence.',
  committedHash: null,
  currentHash: 'blocked',
  stale: true,
});

const blockedDriftForWithheldFixes = (blockedReason: string): DriftResult => ({
  blockedReason,
  committedHash: null,
  currentHash: 'blocked',
  stale: true,
});

const runReadsSavedLocks = (
  options: WardenRunOptions,
  effectiveConfig: EffectiveWardenConfig
): boolean => {
  if (effectiveConfig.lock === 'skip') {
    return false;
  }
  return options.tier === undefined
    ? effectiveConfig.depth === 'topo' || effectiveConfig.depth === 'all'
    : options.tier === 'topo-aware' || options.tier === 'drift';
};

/**
 * Find the workspace app a target stands for, or `undefined` for a standalone
 * app.
 *
 * `trails warden` names the app itself. A caller that passes a loaded topo does
 * not, so the app is found by its folder, or by its name when the caller gave
 * no folder.
 */
const configuredAppForTarget = (
  { expectedAppId, rootDir: appRootDir, topo }: WardenTopoTarget,
  rootDir: string,
  configuredApps: readonly ConfiguredApp[]
): ConfiguredApp | undefined => {
  const targetRoot = resolve(appRootDir ?? rootDir);
  if (expectedAppId !== undefined) {
    return { id: expectedAppId, rootDir: targetRoot };
  }
  return (
    configuredApps.find((app) => app.rootDir === targetRoot) ??
    (appRootDir === undefined
      ? configuredApps.find((app) => app.id === topo.name)
      : undefined)
  );
};

/**
 * Say why a run must hold back its fixes, or return `undefined`.
 *
 * `runWarden` asks this before it applies any fix, so no caller has to check
 * the saved locks itself.
 */
const withheldFixReason = async (
  rootDir: string,
  topoTargets: readonly WardenTopoTarget[],
  configPath: string | undefined
): Promise<string | undefined> => {
  const configuredApps = topoTargets.some(
    (target) => target.expectedAppId === undefined
  )
    ? await readConfiguredApps(rootDir, configPath)
    : [];
  const reasons = await Promise.all(
    topoTargets.map(async (target) => {
      const app = configuredAppForTarget(target, rootDir, configuredApps);
      if (app === undefined) {
        return [];
      }
      const reason = await invalidAppLockReason(app.rootDir, app.id);
      return reason === undefined ? [] : [`${app.id}: ${reason}`];
    })
  );
  const found = reasons.flat();
  return found.length === 0 ? undefined : found.join('; ');
};

const withheldFixes = (
  diagnostics: readonly WardenDiagnostic[],
  withheldReason: string
): WardenFixApplication => ({
  applied: 0,
  appliedDiagnostics: [],
  filesChanged: 0,
  skipped: diagnostics.filter((diagnostic) => diagnostic.fix !== undefined)
    .length,
  withheldReason,
});

const writeSourceToDisk: WardenSourceWriter = async (filePath, source) => {
  await Bun.write(filePath, source);
};

/**
 * Apply every safe source fix among a run's diagnostics, writing patched files.
 *
 * Diagnostics with a safe, edit-bearing fix are grouped by file; each file is
 * re-read so the rule's recorded offsets stay valid, patched via
 * {@link applySafeFixesToSource}, and written back only when its source
 * actually changed. Diagnostics that carry fix metadata but are not safe with
 * edits (review-required or edit-less) are counted as skipped and left reported
 * for a human or downstream regrade to resolve. Diagnostics without fix
 * metadata — including topo diagnostics, which carry no source span — are
 * neither applied nor counted in `skipped`.
 */
export const applySafeFixesToFiles = async (
  diagnostics: readonly WardenDiagnostic[],
  options: {
    readonly allowedFilePaths?: ReadonlySet<string> | readonly string[];
    /** Work out the fixes without writing any file. */
    readonly preview?: boolean | undefined;
    readonly rootDir: string;
    /** Receives each patched file. Writes it to disk by default. */
    readonly writeSource?: WardenSourceWriter | undefined;
  }
): Promise<WardenFixApplication> => {
  const writeSource = options.writeSource ?? writeSourceToDisk;
  const rootDir = resolve(options.rootDir);
  const allowedFilePaths =
    options.allowedFilePaths === undefined
      ? undefined
      : new Set(
          [...options.allowedFilePaths].map((filePath) => resolve(filePath))
        );
  const fixableByFile = new Map<string, WardenDiagnostic[]>();
  let skipped = 0;
  for (const diagnostic of diagnostics) {
    if (diagnostic.fix === undefined) {
      continue;
    }
    if (hasSafeFixEdits(diagnostic)) {
      const filePath = resolve(diagnostic.filePath);
      const rootRelativePath = relative(rootDir, filePath);
      const insideRoot =
        rootRelativePath.length === 0 ||
        (!rootRelativePath.startsWith('..') && !isAbsolute(rootRelativePath));
      if (
        !insideRoot ||
        (allowedFilePaths !== undefined && !allowedFilePaths.has(filePath))
      ) {
        skipped += 1;
        continue;
      }
      const bucket = fixableByFile.get(filePath) ?? [];
      bucket.push(diagnostic);
      fixableByFile.set(filePath, bucket);
    } else {
      skipped += 1;
    }
  }

  let applied = 0;
  const appliedDiagnostics: WardenDiagnostic[] = [];
  let filesChanged = 0;
  for (const [filePath, group] of fixableByFile) {
    const source = await Bun.file(filePath).text();
    const result = applySafeFixesToSource(source, group);
    applied += result.applied.length;
    appliedDiagnostics.push(...result.applied);
    if (result.changed) {
      if (options.preview !== true) {
        await writeSource(filePath, result.patched, source);
      }
      filesChanged += 1;
    }
  }

  return { applied, appliedDiagnostics, filesChanged, skipped };
};

interface RunDriftCheck {
  readonly drift: DriftResult | null;
  readonly topoDrift?: readonly WardenTopoDriftResult[] | undefined;
}

const checkRunDrift = async ({
  fixApplication,
  previewFixes,
  rootDir,
  runDrift,
  topoTargets,
}: {
  readonly fixApplication: WardenFixApplication | undefined;
  readonly previewFixes: boolean;
  readonly rootDir: string;
  readonly runDrift: boolean;
  readonly topoTargets: readonly WardenTopoTarget[];
}): Promise<RunDriftCheck> => {
  if (runDrift && !previewFixes && changedSource(fixApplication)) {
    return { drift: blockedDriftAfterSourceFixes() };
  }
  const checked = runDrift
    ? await checkDriftForTopoTargets(rootDir, topoTargets)
    : { drift: null };
  // A run that checks no drift, or checks a folder other than the configured
  // app's, would otherwise pass without the fixes it was asked for.
  const withheldReason = fixApplication?.withheldReason;
  return withheldReason === undefined ||
    checked.drift?.blockedReason !== undefined
    ? checked
    : { ...checked, drift: blockedDriftForWithheldFixes(withheldReason) };
};

const applyRunFixes = async (
  diagnostics: readonly WardenDiagnostic[],
  options: WardenRunOptions,
  run: {
    readonly effectiveConfig: EffectiveWardenConfig;
    readonly rootDir: string;
    readonly sourceFilePaths: readonly string[];
    readonly topoTargets: readonly WardenTopoTarget[];
  }
): Promise<WardenFixApplication> => {
  const withheldReason = runReadsSavedLocks(options, run.effectiveConfig)
    ? await withheldFixReason(run.rootDir, run.topoTargets, options.configPath)
    : undefined;
  return withheldReason === undefined
    ? await applySafeFixesToFiles(diagnostics, {
        allowedFilePaths: run.sourceFilePaths,
        preview: options.previewFixes === true,
        rootDir: run.rootDir,
        writeSource: options.writeSource,
      })
    : withheldFixes(diagnostics, withheldReason);
};

/**
 * Run all warden checks and return a structured report.
 */
export const runWarden = async (
  options: WardenRunOptions = {}
): Promise<WardenReport> => {
  const { rootDir } = resolveTrailsProjectRoot({
    explicitRootDir: options.rootDir,
    startDir: process.cwd(),
  });
  const { diagnostics: configDiagnostics, effectiveConfig } =
    resolveWardenConfig({
      cli: buildCliConfigLayer(options),
      config: options.config,
      env: options.env,
    });
  const optionDiagnostics =
    !options.tier && options.lintOnly && options.driftOnly
      ? [
          createOptionsDiagnostic(
            'lintOnly and driftOnly cannot both be true. Use tier to select a single Warden mode.'
          ),
        ]
      : [];
  const topoTargets = topoTargetsFromOptions(options);
  const selector = {
    depth: options.tier ? undefined : effectiveConfig.depth,
    tier: options.tier,
  } satisfies WardenRuleSelector;
  const runLint = shouldRunLint(options);
  const runDrift = shouldRunDrift(options, effectiveConfig);
  const projectRules = await loadProjectRulesForRun(rootDir, options, runLint);
  const lintResult = runLint
    ? await lintFiles(
        rootDir,
        effectiveConfig.drafts,
        effectiveConfig.scope,
        effectiveConfig.lock,
        topoTargets,
        [...projectRules.topoRules, ...(options.extraTopoRules ?? [])],
        [...projectRules.sourceRules, ...(options.extraSourceRules ?? [])],
        selector,
        options.configPath
      )
    : { diagnostics: [], sourceFiles: [] };
  const adapterDiagnostics = adapterDiagnosticsForRun(rootDir, options);

  const rawDiagnostics = [
    ...configDiagnostics,
    ...projectRules.diagnostics,
    ...optionDiagnostics,
    ...lintResult.diagnostics,
    ...adapterDiagnostics,
  ];
  const allDiagnostics = rawDiagnostics.map(withDiagnosticGuidance);
  const previewFixes = options.previewFixes === true;
  const fixApplication = options.fix
    ? await applyRunFixes(allDiagnostics, options, {
        effectiveConfig,
        rootDir,
        sourceFilePaths: lintResult.sourceFiles.map(
          (sourceFile) => sourceFile.filePath
        ),
        topoTargets,
      })
    : undefined;
  const reportDiagnostics = filterAppliedFixDiagnostics(
    allDiagnostics,
    fixApplication?.appliedDiagnostics ?? []
  );
  const { drift, topoDrift } = await checkRunDrift({
    fixApplication,
    previewFixes,
    rootDir,
    runDrift,
    topoTargets,
  });

  const errorCount = reportDiagnostics.filter(
    (d) => d.severity === 'error'
  ).length;
  const warnCount = reportDiagnostics.filter(
    (d) => d.severity === 'warn'
  ).length;
  const topoNames =
    topoTargets.length > 0
      ? topoTargets.map((target) => target.name ?? target.topo.name)
      : undefined;

  return {
    diagnostics: reportDiagnostics,
    drift,
    effectiveConfig,
    errorCount,
    ...(fixApplication === undefined
      ? {}
      : { fixes: fixSummary(fixApplication, previewFixes) }),
    passed: reportPassed({
      drift,
      errorCount,
      failOn: effectiveConfig.failOn,
      warnCount,
    }),
    ...(topoNames === undefined ? {} : { topoNames }),
    ...(topoDrift === undefined ? {} : { topoDrift }),
    warnCount,
  };
};

const formatPlainGuidanceLink = (link: WardenGuidanceLink): string => {
  const target = link.url ?? link.path;
  if (target === undefined || target === link.label) {
    return link.label;
  }
  return `${link.label} (${target})`;
};

/**
 * Format the lint section of the report.
 */
const formatLintSection = (report: WardenReport): string[] => {
  if (report.diagnostics.length === 0) {
    return ['Lint: clean'];
  }

  const lines = [
    `Lint: ${report.errorCount} errors, ${report.warnCount} warnings`,
  ];

  for (const d of report.diagnostics) {
    const prefix = d.severity === 'error' ? 'ERROR' : 'WARN';
    lines.push(
      `  ${d.filePath}:${String(d.line)}  [${prefix}] ${d.rule}  ${d.message}`
    );
    if (d.guidance !== undefined) {
      lines.push(`    Next: ${d.guidance.summary}`);
      for (const [index, step] of (d.guidance.steps ?? []).entries()) {
        lines.push(`    ${String(index + 1)}. ${step}`);
      }
      if (d.guidance.commands !== undefined) {
        lines.push(
          `    Commands: ${d.guidance.commands.map((cmd) => `\`${cmd}\``).join(', ')}`
        );
      }
      if (d.guidance.docs !== undefined) {
        lines.push(
          `    Docs: ${d.guidance.docs.map(formatPlainGuidanceLink).join(', ')}`
        );
      }
      if (d.guidance.relatedRules !== undefined) {
        lines.push(`    Related: ${d.guidance.relatedRules.join(', ')}`);
      }
    }
  }

  return lines;
};

/**
 * Format the drift section of the report.
 */
const formatDriftSection = (drift: DriftResult | null): string[] => {
  if (drift === null) {
    return [];
  }
  if (drift.blockedReason !== undefined) {
    return [`Drift: blocked (${drift.blockedReason})`, ''];
  }
  const label = drift.stale
    ? `Drift: ${staleDriftMessage(drift)}`
    : 'Drift: clean';
  return [label, ''];
};

/**
 * Format the result line.
 */
const formatResultLine = (report: WardenReport): string => {
  if (report.passed) {
    return 'Result: PASS';
  }
  const parts: string[] = [];
  if (report.errorCount > 0) {
    parts.push(`${report.errorCount} errors`);
  }
  if (report.warnCount > 0 && report.effectiveConfig?.failOn === 'warning') {
    parts.push(`${report.warnCount} warnings`);
  }
  if (report.drift?.blockedReason !== undefined) {
    parts.push('established exports blocked');
  } else if (report.drift?.stale) {
    parts.push('drift detected');
  }
  return `Result: FAIL (${parts.join(', ')})`;
};

/**
 * Format a warden report as a human-readable string.
 */
export const formatWardenReport = (report: WardenReport): string => {
  const lintLines = formatLintSection(report);
  const driftLines = formatDriftSection(report.drift);

  if (lintLines.length === 0 && driftLines.length === 0) {
    return ['Warden Report', '=============', '', 'No checks were run.'].join(
      '\n'
    );
  }

  return [
    'Warden Report',
    '=============',
    '',
    ...lintLines,
    '',
    ...driftLines,
    formatResultLine(report),
  ].join('\n');
};
