export {
  appConfig,
  type AppConfig,
  type AppConfigDeriveProvenanceOptions,
  type AppConfigOptions,
  type ConfigFormat,
  type ResolveOptions,
} from './app-config.js';
export { collectConfigMeta } from './collect.js';
export { collectResourceConfigs, type ResourceConfigEntry } from './compose.js';
export { defineConfig, type DefineConfigOptions } from './define-config.js';
export {
  findTrailsConfigPaths,
  findTrailsLocalConfigPaths,
  trailsConfigDataCandidates,
  trailsConfigFileCandidates,
  findTrailsConfigModulePath,
  findTrailsLocalConfigModulePath,
  findTrailsProjectRoot,
  resolveTrailsProjectRoot,
  trailsConfigModuleCandidates,
  trailsAppEntryRelativePath,
  trailsLockFileName,
  trailsLocalConfigDataCandidates,
  trailsLocalConfigFileCandidates,
  trailsLocalConfigModuleCandidates,
  trailsSourceRootCandidates,
  workspaceIgnoredDirectoryNames,
  type TrailsProjectRootMarker,
  type TrailsProjectRootResolution,
} from './trails-conventions.js';
export type {
  ReadTrailsProjectIdentityOptions,
  ReadTrailsProjectIdentityResult,
  ResolvedTrailsWorkspaceApp,
  TrailsWorkspaceAppConfig,
  TrailsWorkspaceConfig,
} from './workspace-config.js';
export {
  loadTrailsConfigFileValue,
  loadTrailsConfigValue,
  loadTrailsLocalConfigValue,
  type LoadedTrailsConfigValue,
} from './trails-config-file.js';
export { deriveConfigFields, type FieldDescription } from './derive-fields.js';
/**
 * Derive declared secret metadata from trusted, application-owned Zod schemas
 * and ordinary inputs with no Proxies in the inspected graph. This helper is
 * not a sandbox or a Proxy detector and does not guarantee typed
 * incompleteness for inputs outside that contract.
 *
 * @example
 * ```ts
 * const derivation = deriveConfigSecretFields(resourceConfigSchema, {
 *   discriminants: { adapter: 'jwt' },
 * });
 * ```
 */
export {
  deriveConfigSecretFields,
  type ConfigSecretAncestor,
  type ConfigSecretField,
  type ConfigSecretFieldDerivation,
  type DeriveConfigSecretFieldsOptions,
} from './secret-fields.js';
export {
  checkConfig,
  type ConfigReport,
  type ConfigFieldReport,
} from './doctor.js';
export { env, secret, deprecated, type ConfigFieldMeta } from './extensions.js';
export {
  deriveConfigProvenance,
  type DeriveConfigProvenanceOptions,
  type ProvenanceEntry,
} from './derive-provenance.js';
export {
  deriveConfigEnvExample,
  deriveConfigExample,
  deriveConfigJsonSchema,
} from './derive/index.js';
export { configResource } from './config-resource.js';
export {
  clearConfigState,
  type ConfigState,
  getConfigState,
  registerConfigState,
} from './registry.js';
export { deepMerge } from './merge.js';
export { configRef, isConfigRef, type ConfigRef } from './ref.js';
export { deriveConfig, type DeriveConfigOptions } from './resolve.js';
export {
  resolveUserConfig,
  userConfigPath,
  writeUserConfig,
  type ResolveUserConfigOptions,
  type UserConfigPathOptions,
} from './user-config.js';
export { configCheck } from './trails/config-check.js';
export { configDescribe } from './trails/config-describe.js';
export { configInit } from './trails/config-init.js';
