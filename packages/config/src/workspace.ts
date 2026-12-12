/**
 * Build-time Trails workspace identity inspection.
 *
 * This entrypoint intentionally owns source parsing dependencies so the
 * runtime `@ontrails/config` entrypoint remains AST-free.
 */
export {
  readTrailsProjectIdentity,
  type ReadTrailsProjectIdentityOptions,
  type ReadTrailsProjectIdentityResult,
  type ResolvedTrailsWorkspaceApp,
  type TrailsWorkspaceAppConfig,
  type TrailsWorkspaceConfig,
} from './workspace-config.js';
export { workspaceIgnoredDirectoryNames } from './trails-conventions.js';
