export { checkAdapters } from './check.js';
/**
 * @deprecated Import `isOverlay` from `@ontrails/core` instead.
 */
export { isOverlay } from './overlay.js';
/**
 * @deprecated Import `resolveTrailsOverlays` from `@ontrails/core` instead.
 */
export { resolveTrailsOverlays } from './overlay.js';
/**
 * @deprecated Import `Overlay` from `@ontrails/core` instead.
 */
export type { Overlay } from './overlay.js';
export type {
  AdapterCheckDiagnostic,
  AdapterCheckDiagnosticCode,
  AdapterCheckDiagnosticSeverity,
  AdapterFact,
  AdapterFactKind,
  AdapterFactProvenance,
  AdapterFactProvenanceSource,
  AdapterCheckReport,
  AdapterCheckSubject,
} from './check.js';
export {
  adapterSourceExportKind,
  adapterSourceExportKindHasType,
  adapterSourceExportKindHasValue,
  adapterSourceExports,
} from './source.js';
export type {
  AdapterSourceExportExpectation,
  AdapterSourceExportKind,
} from './source.js';
export {
  adapterTargetPlacements,
  deriveAdapterTargetCatalog,
  parseAdapterTargetsFromManifest,
} from './catalog.js';
export type {
  AdapterTargetCatalog,
  AdapterTargetCatalogDiagnostic,
  AdapterTargetCatalogDiagnosticCode,
  AdapterTargetCatalogEntry,
  AdapterTargetConformanceManifest,
  AdapterTargetManifestEntry,
  AdapterTargetPackageManifest,
  AdapterTargetParseContext,
  AdapterTargetPlacement,
  AdapterTargetPlacementValue,
} from './catalog.js';
