<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/config` exports

Config resolution for Trails apps: profiles, resource config schemas and diagnostics.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/config) for full types.

## `@ontrails/config`

### `@ontrails/config` functions

| Name | Call | Description |
| --- | --- | --- |
| [`appConfig`](../../../packages/config/src/app-config.ts) | `appConfig(name, options): AppConfig<T>` | Declare a config contract for an app, without the Trails config conventions. |
| [`checkConfig`](../../../packages/config/src/doctor.ts) | `checkConfig(schema, values, options?): ConfigReport` | Check a config object against a schema and return structured field reports. |
| [`clearConfigState`](../../../packages/config/src/registry.ts) | `clearConfigState(): void` | Clear registered state. |
| [`collectConfigMeta`](../../../packages/config/src/collect.ts) | `collectConfigMeta(schema, prefix?): Map<string, ConfigFieldMeta>` | Walk a Zod object schema and collect `ConfigFieldMeta` for each field. |
| [`collectResourceConfigs`](../../../packages/config/src/compose.ts) | `collectResourceConfigs(resources): ResourceConfigEntry[]` | Collect config schemas from resources that declare them. |
| [`configRef`](../../../packages/config/src/ref.ts) | `configRef(path): ConfigRef` | Create a lazy reference to a config field for use as a trail input default. |
| [`deepMerge`](../../../packages/config/src/merge.ts) | `deepMerge(target, source): Record<string, unknown>` | Deep-merge `source` into `target`, returning a new object. |
| [`defineConfig`](../../../packages/config/src/define-config.ts) | `defineConfig(options)` | Define Trails app config. |
| [`deprecated`](../../../packages/config/src/extensions.ts) | `deprecated(schema, message): T` | Mark a schema field as deprecated with migration guidance. |
| [`deriveConfig`](../../../packages/config/src/resolve.ts) | `deriveConfig(options): Result<z.infer<T>, Error>` | Derive config through the full stack: defaults → base → profile → local → env → flags. |
| [`deriveConfigEnvExample`](../../../packages/config/src/derive/env.ts) | `deriveConfigEnvExample(schema): string` | Generate a `.env.example` file from `env()` bindings in the schema. |
| [`deriveConfigExample`](../../../packages/config/src/derive/example.ts) | `deriveConfigExample(schema, format): string` | Generate an example config file in the specified format. |
| [`deriveConfigFields`](../../../packages/config/src/derive-fields.ts) | `deriveConfigFields(schema): readonly FieldDescription[]` | Describe all fields in a schema without needing a config file. |
| [`deriveConfigJsonSchema`](../../../packages/config/src/derive/json-schema.ts) | `deriveConfigJsonSchema(schema, options?): Record<string, unknown>` | Generate a JSON Schema from a Zod object schema. |
| [`deriveConfigProvenance`](../../../packages/config/src/derive-provenance.ts) | `deriveConfigProvenance(options): readonly ProvenanceEntry[]` | Show which source won for each config field. |
| [`deriveConfigSecretFields`](../../../packages/config/src/secret-fields.ts) | `deriveConfigSecretFields(schema, options?): ConfigSecretFieldDerivation` | Derive declared secret fields without reading values or evaluating schemas. |
| [`env`](../../../packages/config/src/extensions.ts) | `env(schema, varName): T` | Bind a schema field to an environment variable. |
| [`findTrailsConfigModulePath`](../../../packages/config/src/trails-conventions.ts) | `findTrailsConfigModulePath(options): string \| undefined` | Find the root `trails.config.*` module, or resolve an explicit config path. |
| [`findTrailsConfigPaths`](../../../packages/config/src/trails-conventions.ts) | `findTrailsConfigPaths(rootDir): readonly string[]` | Return the path of every Trails config file directly inside a directory. |
| [`findTrailsLocalConfigModulePath`](../../../packages/config/src/trails-conventions.ts) | `findTrailsLocalConfigModulePath(rootDir): string \| undefined` | Find the root `trails.config.local.*` module. |
| [`findTrailsLocalConfigPaths`](../../../packages/config/src/trails-conventions.ts) | `findTrailsLocalConfigPaths(rootDir): readonly string[]` | Return the path of every local override config file directly inside a directory. |
| [`findTrailsProjectRoot`](../../../packages/config/src/trails-conventions.ts) | `findTrailsProjectRoot(options?): TrailsProjectRootResolution \| undefined` | Walk up from a directory to the nearest Trails config or lock file, falling back to a directory that only has Trails source. |
| [`getConfigState`](../../../packages/config/src/registry.ts) | `getConfigState(): ConfigState \| undefined` | Read the registered config state. |
| [`isConfigRef`](../../../packages/config/src/ref.ts) | `isConfigRef(value?): value is ConfigRef` | Type guard: detect whether an unknown value is a `ConfigRef` marker. |
| [`loadTrailsConfigFileValue`](../../../packages/config/src/trails-config-file.ts) | `loadTrailsConfigFileValue(filePath): Promise<unknown>` | Load the value from one Trails config file without validating its contents. |
| [`loadTrailsConfigValue`](../../../packages/config/src/trails-config-file.ts) | `loadTrailsConfigValue(options): Promise<LoadedTrailsConfigValue>` | Find and load the Trails config file for an app root. |
| [`loadTrailsLocalConfigValue`](../../../packages/config/src/trails-config-file.ts) | `loadTrailsLocalConfigValue(rootDir): Promise<LoadedTrailsConfigValue>` | Find and load the local override config file for an app root. |
| [`registerConfigState`](../../../packages/config/src/registry.ts) | `registerConfigState(state): void` | Register resolved config state at bootstrap. |
| [`resolveTrailsProjectRoot`](../../../packages/config/src/trails-conventions.ts) | `resolveTrailsProjectRoot(options?): TrailsProjectRootResolution` | Resolve the Trails root: an explicit directory, else a discovered one, else the start directory. |
| [`resolveUserConfig`](../../../packages/config/src/user-config.ts) | `resolveUserConfig(appName, schema, options?): Promise<Result<z.infer<T>, TrailsError>>` | Resolve schema defaults, user JSON, environment bindings, and flags. |
| [`secret`](../../../packages/config/src/extensions.ts) | `secret(schema): T` | Mark a schema field as sensitive. |
| [`userConfigPath`](../../../packages/config/src/user-config.ts) | `userConfigPath(appName, options?): string` | Resolve `$XDG_CONFIG_HOME/<app>/config.json`, falling back to `~/.config`. |
| [`writeUserConfig`](../../../packages/config/src/user-config.ts) | `writeUserConfig(appName, value, options?): Promise<Result<string, TrailsError>>` | Atomically persist JSON user config with owner-only file permissions. |

### `@ontrails/config` values

| Name | Kind | Description |
| --- | --- | --- |
| [`configCheck`](../../../packages/config/src/trails/config-check.ts) | trail | Trail that validates config values against the registered schema. |
| [`configDescribe`](../../../packages/config/src/trails/config-describe.ts) | trail | Trail that describes every field in the registered config schema. |
| [`configInit`](../../../packages/config/src/trails/config-init.ts) | trail | Trail that generates example config from the schema. |
| [`configResource`](../../../packages/config/src/config-resource.ts) | resource | Resource that reads the resolved config state registered at bootstrap. |
| [`trailsAppEntryRelativePath`](../../../packages/config/src/trails-conventions.ts) | `'src/app.ts'` | Conventional app entry relative to a configured app root. |
| [`trailsConfigDataCandidates`](../../../packages/config/src/trails-conventions.ts) | constant | Accepted filenames for a Trails config in JSON, JSONC, YAML or TOML. |
| [`trailsConfigFileCandidates`](../../../packages/config/src/trails-conventions.ts) | constant | Accepted Trails config filenames, in lookup order. |
| [`trailsConfigModuleCandidates`](../../../packages/config/src/trails-conventions.ts) | constant | Accepted filenames for a Trails config in TypeScript or JavaScript. |
| [`trailsLocalConfigDataCandidates`](../../../packages/config/src/trails-conventions.ts) | constant | Accepted filenames for a local override config in JSON, JSONC, YAML or TOML. |
| [`trailsLocalConfigFileCandidates`](../../../packages/config/src/trails-conventions.ts) | constant | Accepted filenames for a local override config, in lookup order. |
| [`trailsLocalConfigModuleCandidates`](../../../packages/config/src/trails-conventions.ts) | constant | Accepted filenames for a local override config in TypeScript or JavaScript. |
| [`trailsLockFileName`](../../../packages/config/src/trails-conventions.ts) | `'trails.lock'` | Filename of the lock at an app root. |
| [`trailsSourceRootCandidates`](../../../packages/config/src/trails-conventions.ts) | constant | Trail source folders that mark an app root when it has no config or lock. |
| [`workspaceIgnoredDirectoryNames`](../../../packages/config/src/trails-conventions.ts) | constant | Directory names pruned during workspace config and lock discovery. |

### `@ontrails/config` types

| Name | Description |
| --- | --- |
| [`AppConfig`](../../../packages/config/src/app-config.ts) | The resolved config contract returned by `appConfig()`. |
| [`AppConfigDeriveProvenanceOptions`](../../../packages/config/src/app-config.ts) | Options for the `explain()` method on AppConfig, excluding schema. |
| [`AppConfigOptions`](../../../packages/config/src/app-config.ts) | Options for creating an app config. |
| [`ConfigFieldMeta`](../../../packages/config/src/extensions.ts) | Metadata shape stored on Zod schemas via `.meta()`. |
| [`ConfigFieldReport`](../../../packages/config/src/doctor.ts) | Validation status for a single config field. |
| [`ConfigFormat`](../../../packages/config/src/app-config.ts) | Supported config file formats. |
| [`ConfigRef`](../../../packages/config/src/ref.ts) | Marker object representing a lazy reference to a config field. |
| [`ConfigReport`](../../../packages/config/src/doctor.ts) | Aggregated result from checking config against a schema. |
| [`ConfigSecretAncestor`](../../../packages/config/src/secret-fields.ts) | Ancestor wrapper facts, not an executable formula for runtime presence. |
| [`ConfigSecretField`](../../../packages/config/src/secret-fields.ts) | Declared sensitive field metadata, without values or schema objects. |
| [`ConfigSecretFieldDerivation`](../../../packages/config/src/secret-fields.ts) | Completeness covers declared metadata of the supported selected schema only. |
| [`ConfigState`](../../../packages/config/src/registry.ts) | Resolved config state carrying the schema and all layer values. |
| [`DefineConfigOptions`](../../../packages/config/src/define-config.ts) | Options for defining a Trails app config. |
| [`DeriveConfigOptions`](../../../packages/config/src/resolve.ts) | Options for resolving config through the full stack. |
| [`DeriveConfigProvenanceOptions`](../../../packages/config/src/derive-provenance.ts) | Options for explaining config provenance. |
| [`DeriveConfigSecretFieldsOptions`](../../../packages/config/src/secret-fields.ts) | Options that tell `deriveConfigSecretFields` which union branches to inspect. |
| [`FieldDescription`](../../../packages/config/src/derive-fields.ts) | Description of a single config field. |
| [`LoadedTrailsConfigValue`](../../../packages/config/src/trails-config-file.ts) | A loaded Trails config value and the path of the file it came from. |
| [`ProvenanceEntry`](../../../packages/config/src/derive-provenance.ts) | Provenance entry describing the source of a resolved config value. |
| [`ReadTrailsProjectIdentityOptions`](../../../packages/config/src/workspace-types.ts) | Inputs for bounded, non-executing workspace identity inspection. |
| [`ReadTrailsProjectIdentityResult`](../../../packages/config/src/workspace-types.ts) | Non-executing static identity read from the nearest authored config. |
| [`ResolveOptions`](../../../packages/config/src/app-config.ts) | Options for resolving (discovering + parsing) a config file. |
| [`ResolveUserConfigOptions`](../../../packages/config/src/user-config.ts) | Inputs for resolving a validated user-scoped config. |
| [`ResolvedTrailsWorkspaceApp`](../../../packages/config/src/workspace-types.ts) | A normalized workspace app ready for downstream project consumers. |
| [`ResourceConfigEntry`](../../../packages/config/src/compose.ts) | A resource config schema entry extracted from a resource declaration. |
| [`TrailsProjectRootMarker`](../../../packages/config/src/trails-conventions.ts) | What identified a Trails root: a config, lock, source folder or fallback. |
| [`TrailsProjectRootResolution`](../../../packages/config/src/trails-conventions.ts) | A resolved Trails root directory and the evidence that identified it. |
| [`TrailsWorkspaceAppConfig`](../../../packages/config/src/workspace-types.ts) | One authored lock-owning app in a Trails workspace. |
| [`TrailsWorkspaceConfig`](../../../packages/config/src/workspace-types.ts) | Static workspace identity authored outside runtime config resolution. |
| [`UserConfigPathOptions`](../../../packages/config/src/user-config.ts) | Filesystem inputs used to locate an app's XDG user config. |

## `@ontrails/config/secret-fields`

### `@ontrails/config/secret-fields` functions

| Name | Call | Description |
| --- | --- | --- |
| [`deriveConfigSecretFields`](../../../packages/config/src/secret-fields.ts) | `deriveConfigSecretFields(schema, options?): ConfigSecretFieldDerivation` | Derive declared secret fields without reading values or evaluating schemas. |

### `@ontrails/config/secret-fields` types

| Name | Description |
| --- | --- |
| [`ConfigSecretAncestor`](../../../packages/config/src/secret-fields.ts) | Ancestor wrapper facts, not an executable formula for runtime presence. |
| [`ConfigSecretField`](../../../packages/config/src/secret-fields.ts) | Declared sensitive field metadata, without values or schema objects. |
| [`ConfigSecretFieldDerivation`](../../../packages/config/src/secret-fields.ts) | Completeness covers declared metadata of the supported selected schema only. |
| [`DeriveConfigSecretFieldsOptions`](../../../packages/config/src/secret-fields.ts) | Options that tell `deriveConfigSecretFields` which union branches to inspect. |

## `@ontrails/config/workspace`

### `@ontrails/config/workspace` functions

| Name | Call | Description |
| --- | --- | --- |
| [`findNestedTrailsProjectRoot`](../../../packages/config/src/nested-project.ts) | `findNestedTrailsProjectRoot(options): string \| undefined` | Find the nearest standalone Trails project between a directory and the configured app that contains it. |
| [`readTrailsProjectIdentity`](../../../packages/config/src/workspace-config.ts) | `readTrailsProjectIdentity(options): Promise<ReadTrailsProjectIdentityResult>` | Read source-static workspace identity without importing a config module. |

### `@ontrails/config/workspace` values

| Name | Kind | Description |
| --- | --- | --- |
| [`workspaceIgnoredDirectoryNames`](../../../packages/config/src/trails-conventions.ts) | constant | Directory names pruned during workspace config and lock discovery. |

### `@ontrails/config/workspace` types

| Name | Description |
| --- | --- |
| [`FindNestedTrailsProjectRootOptions`](../../../packages/config/src/nested-project.ts) | Where to look for a project nested in a configured app. |
| [`ReadTrailsProjectIdentityOptions`](../../../packages/config/src/workspace-types.ts) | Inputs for bounded, non-executing workspace identity inspection. |
| [`ReadTrailsProjectIdentityResult`](../../../packages/config/src/workspace-types.ts) | Non-executing static identity read from the nearest authored config. |
| [`ResolvedTrailsWorkspaceApp`](../../../packages/config/src/workspace-types.ts) | A normalized workspace app ready for downstream project consumers. |
| [`TrailsWorkspaceAppConfig`](../../../packages/config/src/workspace-types.ts) | One authored lock-owning app in a Trails workspace. |
| [`TrailsWorkspaceConfig`](../../../packages/config/src/workspace-types.ts) | Static workspace identity authored outside runtime config resolution. |
