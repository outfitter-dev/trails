/**
 * Build-time Trails workspace identity inspection.
 *
 * This entrypoint intentionally owns source parsing dependencies so the
 * runtime `@ontrails/config` entrypoint remains AST-free.
 */
export { readTrailsProjectIdentity } from './workspace-config.js';
export type {
  ReadTrailsProjectIdentityOptions,
  ReadTrailsProjectIdentityResult,
  ResolvedTrailsWorkspaceApp,
  TrailsWorkspaceAppConfig,
  TrailsWorkspaceConfig,
} from './workspace-types.js';
export { workspaceIgnoredDirectoryNames } from './trails-conventions.js';
