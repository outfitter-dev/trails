<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/trails` exports

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../apps/trails) for full types.

## `@ontrails/trails/release`

### `@ontrails/trails/release` functions

| Name | Call | Description |
| --- | --- | --- |
| [`buildTrailsCliReleaseArtifact`](../../../apps/trails/src/release/cli-bundle.ts) | `buildTrailsCliReleaseArtifact(options): Promise<TrailsCliReleaseArtifact>` | |
| [`channelIntentForDistTag`](../../../apps/trails/src/release/policy.ts) | `channelIntentForDistTag(distTag): ChannelIntent \| undefined` | |
| [`checkRegistryPosture`](../../../apps/trails/src/release/native-bun-registry.ts) | `checkRegistryPosture(workspaces, view, expectedTag): Promise<RegistryResult[]>`<br>`checkRegistryPosture(workspaces, view, versionView, expectedTag): Promise<RegistryResult[]>` | |
| [`checkReleaseRules`](../../../apps/trails/src/release/check.ts) | `checkReleaseRules(input): ReleaseCheckResult` | |
| [`classifyPackageRegistryState`](../../../apps/trails/src/release/native-bun-registry.ts) | `classifyPackageRegistryState(facts): PackageRegistryState` | Classify a package's registry state from two orthogonal facts — whether the target version is published, and where the dist-tag points relative to it — plus reachability. |
| [`collectReleaseNotesInput`](../../../apps/trails/src/release/notes.ts) | `collectReleaseNotesInput(options): Promise<ReleaseNotesInput>` | |
| [`createContractSourceSnapshots`](../../../apps/trails/src/release/contract-facts.ts) | `createContractSourceSnapshots(input): readonly ContractSourceSnapshot[]` | |
| [`createDeterministicTarGzip`](../../../apps/trails/src/release/cli-bundle.ts) | `createDeterministicTarGzip(rootDir, archiveRoot): Uint8Array` | |
| [`createNpmPublishCommand`](../../../apps/trails/src/release/native-bun-publish.ts) | `createNpmPublishCommand(options): string[]` | |
| [`currentTrailsCliReleasePlatform`](../../../apps/trails/src/release/cli-bundle.ts) | `currentTrailsCliReleasePlatform(platform?, architecture?): TrailsCliReleasePlatform` | |
| [`dedupeReleaseChanges`](../../../apps/trails/src/release/notes.ts) | `dedupeReleaseChanges(changes): ReleaseNotesChange[]` | |
| [`discoverRegistryWorkspaces`](../../../apps/trails/src/release/native-bun-registry.ts) | `discoverRegistryWorkspaces(repoRoot?): Promise<RegistryWorkspace[]>` | |
| [`discoverWorkspaces`](../../../apps/trails/src/release/check.ts) | `discoverWorkspaces(repoRoot): Promise<readonly WorkspaceInfo[]>` | |
| [`evaluateReleasePolicy`](../../../apps/trails/src/release/policy.ts) | `evaluateReleasePolicy(input): ReleasePolicyReport` | |
| [`expectedTrailsCliReleaseAssetNames`](../../../apps/trails/src/release/cli-bundle.ts) | `expectedTrailsCliReleaseAssetNames(version): readonly string[]` | |
| [`extractChangelogEntry`](../../../apps/trails/src/release/notes.ts) | `extractChangelogEntry(changelog, version): string \| undefined` | |
| [`factsFromRegistryResult`](../../../apps/trails/src/release/native-bun-registry.ts) | `factsFromRegistryResult(result, expectedTag?): PackageRegistryFacts` | Map a registry probe result into the classifier's fact shape. |
| [`findLockfileWorkspaceMetadataMismatches`](../../../apps/trails/src/release/pack-coherence.ts) | `findLockfileWorkspaceMetadataMismatches(options): string[]` | |
| [`findPackageRouteReleaseFacts`](../../../apps/trails/src/release/package-route-facts.ts) | `findPackageRouteReleaseFacts(options)` | |
| [`findPackedFirstPartyDependencyMismatches`](../../../apps/trails/src/release/native-bun-publish.ts) | `findPackedFirstPartyDependencyMismatches(options): string[]` | |
| [`findPublicTrailContractChangeFacts`](../../../apps/trails/src/release/contract-facts.ts) | `findPublicTrailContractChangeFacts(input): readonly ContractReleaseFact[]` | |
| [`findPublicTrailContractChangeFactsFromSnapshots`](../../../apps/trails/src/release/contract-facts.ts) | `findPublicTrailContractChangeFactsFromSnapshots(snapshots): readonly ContractReleaseFact[]` | |
| [`formatDistTagSummary`](../../../apps/trails/src/release/native-bun-registry.ts) | `formatDistTagSummary(distTags): string` | |
| [`formatReleaseCheckReport`](../../../apps/trails/src/release/check.ts) | `formatReleaseCheckReport(result): string` | |
| [`isMcpHttpSmokeResult`](../../../apps/trails/src/release/mcp-http-smoke.ts) | `isMcpHttpSmokeResult(value): value is McpHttpSmokeResult` | Exposed for the release surface: the smoke's own shape check. |
| [`isReleasePackCoherenceFile`](../../../apps/trails/src/release/pack-coherence.ts) | `isReleasePackCoherenceFile(path): boolean` | |
| [`labelsForReleasePullRequest`](../../../apps/trails/src/release/policy.ts) | `labelsForReleasePullRequest(options): readonly string[]` | |
| [`loadReleaseConfig`](../../../apps/trails/src/release/check.ts) | `loadReleaseConfig(options): Promise<ReleaseConfigLoadResult>` | |
| [`npmRegistryVersionView`](../../../apps/trails/src/release/native-bun-registry.ts) | `npmRegistryVersionView(name, version): Promise<boolean \| undefined>` | |
| [`npmRegistryView`](../../../apps/trails/src/release/native-bun-registry.ts) | `npmRegistryView(name): Promise<NpmView \| null>` | |
| [`parseReleasePackCoherenceArgs`](../../../apps/trails/src/release/pack-coherence.ts) | `parseReleasePackCoherenceArgs(args): ReleasePackCoherenceParsedArgs` | |
| [`parseTrailsCliChecksums`](../../../apps/trails/src/release/homebrew.ts) | `parseTrailsCliChecksums(contents, version): TrailsCliReleaseChecksums` | |
| [`publicationActionForRegistryState`](../../../apps/trails/src/release/native-bun-publish.ts) | `publicationActionForRegistryState(state, trustedPublishing?): 'block' \| 'publish' \| 'skip'` | |
| [`registryPostureErrors`](../../../apps/trails/src/release/native-bun-registry.ts) | `registryPostureErrors(results, expectedTag, phaseOrRequirePublished): string[]` | |
| [`releaseIntentForVersionDelta`](../../../apps/trails/src/release/policy.ts) | `releaseIntentForVersionDelta(previousVersion, nextVersion): ReleaseIntent \| undefined` | |
| [`renderReleaseNotes`](../../../apps/trails/src/release/notes.ts) | `renderReleaseNotes(options): string` | |
| [`renderTrailsHomebrewFormula`](../../../apps/trails/src/release/homebrew.ts) | `renderTrailsHomebrewFormula(version, checksums): string` | |
| [`runLockRoundtripSmoke`](../../../apps/trails/src/release/lock-roundtrip-smoke.ts) | `runLockRoundtripSmoke(options?): Promise<LockRoundtripSmokeResult>` | |
| [`runMcpHttpSmoke`](../../../apps/trails/src/release/mcp-http-smoke.ts) | `runMcpHttpSmoke(): Promise<McpHttpSmokeResult>` | Run the MCP-over-HTTP smoke against the demo app. |
| [`runNativeBunPublishCli`](../../../apps/trails/src/release/native-bun-publish.ts) | `runNativeBunPublishCli(args?): Promise<number>` | |
| [`runPackedArtifactsSmoke`](../../../apps/trails/src/release/packed-artifacts-smoke.ts) | `runPackedArtifactsSmoke(): Promise<PackedArtifactsSmokeResult>` | |
| [`runRegistryPreflight`](../../../apps/trails/src/release/native-bun-registry-preflight.ts) | `runRegistryPreflight(options, view?, versionView?): Promise<number>` | Run the read-only readiness check or bounded post-publish verification. |
| [`runRegistryPreflightCli`](../../../apps/trails/src/release/native-bun-registry-preflight.ts) | `runRegistryPreflightCli(args?): Promise<number>` | |
| [`runReleaseCheck`](../../../apps/trails/src/release/check.ts) | `runReleaseCheck(options): Promise<ReleaseCheckReport>` | |
| [`runReleaseCheckCli`](../../../apps/trails/src/release/check.ts) | `runReleaseCheckCli(args): Promise<number>` | |
| [`runReleaseNotesCli`](../../../apps/trails/src/release/notes-cli.ts) | `runReleaseNotesCli(args?): Promise<number>` | |
| [`runReleasePackCoherenceCli`](../../../apps/trails/src/release/pack-coherence.ts) | `runReleasePackCoherenceCli(args?): Promise<number>` | |
| [`runReleasePolicyCli`](../../../apps/trails/src/release/policy.ts) | `runReleasePolicyCli(args?): Promise<number>` | |
| [`runReleaseSmoke`](../../../apps/trails/src/release/smoke.ts) | `runReleaseSmoke(check): Promise<ReleaseSmokeResult>` | |
| [`runTrailsCliReleaseCli`](../../../apps/trails/src/release/cli-bundle.ts) | `runTrailsCliReleaseCli(args): Promise<number>` | |
| [`runTrailsHomebrewCli`](../../../apps/trails/src/release/homebrew.ts) | `runTrailsHomebrewCli(args): Promise<number>` | |
| [`runWayfinderDogfoodSmoke`](../../../apps/trails/src/release/wayfinder-dogfood-smoke.ts) | `runWayfinderDogfoodSmoke(): Promise<WayfinderDogfoodSmokeResult>` | |
| [`shouldRunReleasePackCoherenceCheck`](../../../apps/trails/src/release/pack-coherence.ts) | `shouldRunReleasePackCoherenceCheck(options): boolean` | |
| [`syncLockfileWorkspaceMetadataText`](../../../apps/trails/src/release/pack-coherence.ts) | `syncLockfileWorkspaceMetadataText(text, sourceWorkspaces): ReleasePackCoherenceLockfileSyncResult` | |
| [`trailsCliArchiveName`](../../../apps/trails/src/release/cli-bundle.ts) | `trailsCliArchiveName(version, platform): string` | |
| [`trailsCliChecksumName`](../../../apps/trails/src/release/cli-bundle.ts) | `trailsCliChecksumName(version): string` | |
| [`trustedPublishingPreflightErrors`](../../../apps/trails/src/release/native-bun-publish.ts) | `trustedPublishingPreflightErrors(options): string[]` | |
| [`unsupportedPublishLifecycleScripts`](../../../apps/trails/src/release/native-bun-publish.ts) | `unsupportedPublishLifecycleScripts(workspaces): string[]` | |
| [`validateTrailsHomebrewRelease`](../../../apps/trails/src/release/homebrew.ts) | `validateTrailsHomebrewRelease(release, version): void` | |
| [`verifyTrailsCliArchive`](../../../apps/trails/src/release/cli-bundle.ts) | `verifyTrailsCliArchive(artifact): void` | |
| [`verifyTrailsHomebrewAssetDirectory`](../../../apps/trails/src/release/homebrew.ts) | `verifyTrailsHomebrewAssetDirectory(assetsDir, release, version): Promise<TrailsCliReleaseChecksums>` | |

### `@ontrails/trails/release` values

| Name | Kind | Description |
| --- | --- | --- |
| [`defaultReleaseConfig`](../../../apps/trails/src/release/config.ts) | constant | |
| [`defaultReleaseRules`](../../../apps/trails/src/release/config.ts) | constant | |
| [`nativeBunPackBinding`](../../../apps/trails/src/release/bindings.ts) | constant | |
| [`nativeBunReleaseBinding`](../../../apps/trails/src/release/bindings.ts) | constant | Deprecated: Use `nativeBunPackBinding`. |
| [`npmReleaseAdapterBinding`](../../../apps/trails/src/release/bindings.ts) | constant | |
| [`releaseBindingCapabilityValues`](../../../apps/trails/src/release/bindings.ts) | constant | |
| [`releaseBindingKindValues`](../../../apps/trails/src/release/bindings.ts) | constant | |
| [`releaseBindingPlacementValues`](../../../apps/trails/src/release/bindings.ts) | constant | |
| [`releaseConfigSchema`](../../../apps/trails/src/release/config.ts) | Zod schema | |
| [`releaseFactTypeSchema`](../../../apps/trails/src/release/config.ts) | Zod schema | |
| [`releaseFactTypeValues`](../../../apps/trails/src/release/config.ts) | constant | |
| [`releaseIntentSourceSchema`](../../../apps/trails/src/release/config.ts) | Zod schema | |
| [`releaseIntentSourceValues`](../../../apps/trails/src/release/config.ts) | constant | |
| [`releaseRuleSchema`](../../../apps/trails/src/release/config.ts) | Zod schema | |
| [`releaseRuleSeveritySchema`](../../../apps/trails/src/release/config.ts) | Zod schema | |
| [`releaseRuleSeverityValues`](../../../apps/trails/src/release/config.ts) | constant | |
| [`releaseSmokeCheckValues`](../../../apps/trails/src/release/smoke.ts) | constant | |
| [`trailsCliReleasePlatformValues`](../../../apps/trails/src/release/cli-bundle.ts) | constant | |
| [`trailsCliReleasePlatforms`](../../../apps/trails/src/release/cli-bundle.ts) | constant | |

### `@ontrails/trails/release` types

| Name | Description |
| --- | --- |
| [`BuildTrailsCliReleaseOptions`](../../../apps/trails/src/release/cli-bundle.ts) | |
| [`ChannelIntent`](../../../apps/trails/src/release/policy.ts) | |
| [`ContractReleaseFact`](../../../apps/trails/src/release/contract-facts.ts) | |
| [`ContractReleaseFactAspect`](../../../apps/trails/src/release/contract-facts.ts) | |
| [`ContractReleaseFactInput`](../../../apps/trails/src/release/contract-facts.ts) | |
| [`ContractSourceSnapshot`](../../../apps/trails/src/release/contract-facts.ts) | |
| [`GitHubReleaseAsset`](../../../apps/trails/src/release/homebrew.ts) | |
| [`GitHubReleaseMetadata`](../../../apps/trails/src/release/homebrew.ts) | |
| [`LockRoundtripSmokeOptions`](../../../apps/trails/src/release/lock-roundtrip-smoke.ts) | |
| [`LockRoundtripSmokeResult`](../../../apps/trails/src/release/lock-roundtrip-smoke.ts) | |
| [`McpHttpSmokeResult`](../../../apps/trails/src/release/mcp-http-smoke.ts) | |
| [`NativeBunPublishOptions`](../../../apps/trails/src/release/native-bun-publish.ts) | Parsed CLI options. |
| [`NativeBunPublishPackageJson`](../../../apps/trails/src/release/native-bun-publish.ts) | Minimal shape of a workspace `package.json` we care about. |
| [`NativeBunPublishWorkspace`](../../../apps/trails/src/release/native-bun-publish.ts) | A discovered, publishable workspace. |
| [`PackageRegistryFacts`](../../../apps/trails/src/release/native-bun-registry.ts) | Minimal facts the classifier needs, mappable from any registry probe shape. |
| [`PackageRegistryState`](../../../apps/trails/src/release/native-bun-registry.ts) | The single source of truth for what a package's registry state means for a release. |
| [`PackageRouteReleaseDiagnostic`](../../../apps/trails/src/release/package-route-facts.ts) | |
| [`PackageRouteReleaseFact`](../../../apps/trails/src/release/package-route-facts.ts) | |
| [`PackedArtifactsSmokeResult`](../../../apps/trails/src/release/packed-artifacts-smoke.ts) | |
| [`PublishIntent`](../../../apps/trails/src/release/policy.ts) | |
| [`RegistryCheckPhase`](../../../apps/trails/src/release/native-bun-registry.ts) | Phase of a registry check: pre-publish readiness vs post-publish verification. |
| [`RegistryPreflightOptions`](../../../apps/trails/src/release/native-bun-registry.ts) | |
| [`RegistryResult`](../../../apps/trails/src/release/native-bun-registry.ts) | |
| [`RegistryVersionView`](../../../apps/trails/src/release/native-bun-registry.ts) | Probe whether an exact `name@version` is published. |
| [`RegistryView`](../../../apps/trails/src/release/native-bun-registry.ts) | |
| [`RegistryWorkspace`](../../../apps/trails/src/release/native-bun-registry.ts) | |
| [`ReleaseBindingCapability`](../../../apps/trails/src/release/bindings.ts) | |
| [`ReleaseBindingDescriptor`](../../../apps/trails/src/release/bindings.ts) | |
| [`ReleaseBindingKind`](../../../apps/trails/src/release/bindings.ts) | |
| [`ReleaseBindingPlacement`](../../../apps/trails/src/release/bindings.ts) | |
| [`ReleaseCheckInput`](../../../apps/trails/src/release/check.ts) | |
| [`ReleaseCheckReport`](../../../apps/trails/src/release/check.ts) | |
| [`ReleaseCheckResult`](../../../apps/trails/src/release/check.ts) | |
| [`ReleaseConfig`](../../../apps/trails/src/release/config.ts) | |
| [`ReleaseConfigInput`](../../../apps/trails/src/release/config.ts) | |
| [`ReleaseConfigLoadResult`](../../../apps/trails/src/release/check.ts) | |
| [`ReleaseFactType`](../../../apps/trails/src/release/config.ts) | |
| [`ReleaseIntent`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleaseIntentSource`](../../../apps/trails/src/release/config.ts) | |
| [`ReleaseNotesChange`](../../../apps/trails/src/release/notes.ts) | |
| [`ReleaseNotesCollectOptions`](../../../apps/trails/src/release/notes.ts) | |
| [`ReleaseNotesInput`](../../../apps/trails/src/release/notes.ts) | |
| [`ReleaseNotesPackageVersion`](../../../apps/trails/src/release/notes.ts) | |
| [`ReleaseNotesParsedChange`](../../../apps/trails/src/release/notes.ts) | |
| [`ReleasePackCoherenceInput`](../../../apps/trails/src/release/pack-coherence.ts) | |
| [`ReleasePackCoherenceLockfileInput`](../../../apps/trails/src/release/pack-coherence.ts) | |
| [`ReleasePackCoherenceLockfileSyncResult`](../../../apps/trails/src/release/pack-coherence.ts) | |
| [`ReleasePackCoherenceLockfileWorkspace`](../../../apps/trails/src/release/pack-coherence.ts) | |
| [`ReleasePackCoherenceParsedArgs`](../../../apps/trails/src/release/pack-coherence.ts) | |
| [`ReleasePackCoherenceWorkspace`](../../../apps/trails/src/release/pack-coherence.ts) | |
| [`ReleasePolicyChangedFile`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleasePolicyCommit`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleasePolicyDecision`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleasePolicyInput`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleasePolicyPullRequest`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleasePolicyRegistryPackage`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleasePolicyReport`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleasePolicySourcePullRequest`](../../../apps/trails/src/release/policy.ts) | |
| [`ReleaseRule`](../../../apps/trails/src/release/config.ts) | |
| [`ReleaseRuleInput`](../../../apps/trails/src/release/config.ts) | |
| [`ReleaseSmokeCheck`](../../../apps/trails/src/release/smoke.ts) | |
| [`ReleaseSmokeCheckResult`](../../../apps/trails/src/release/smoke.ts) | |
| [`ReleaseSmokeResult`](../../../apps/trails/src/release/smoke.ts) | |
| [`RunReleaseCheckOptions`](../../../apps/trails/src/release/check.ts) | |
| [`StackIntent`](../../../apps/trails/src/release/policy.ts) | |
| [`TrailsCliReleaseArtifact`](../../../apps/trails/src/release/cli-bundle.ts) | |
| [`TrailsCliReleaseChecksums`](../../../apps/trails/src/release/homebrew.ts) | |
| [`TrailsCliReleasePlatform`](../../../apps/trails/src/release/cli-bundle.ts) | |
| [`TrailsCliReleasePlatformDescriptor`](../../../apps/trails/src/release/cli-bundle.ts) | |
| [`WayfinderDogfoodSmokeResult`](../../../apps/trails/src/release/wayfinder-dogfood-smoke.ts) | |
| [`WorkspaceInfo`](../../../apps/trails/src/release/check.ts) | |
