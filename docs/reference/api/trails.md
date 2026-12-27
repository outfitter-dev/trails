<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/trails` exports

The `trails` command: create, compile, validate, explore, check and deploy Trails apps.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../apps/trails) for full types.

## `@ontrails/trails/release`

### `@ontrails/trails/release` functions

| Name | Call | Description |
| --- | --- | --- |
| [`buildTrailsCliReleaseArtifact`](../../../apps/trails/src/release/cli-bundle.ts) | `buildTrailsCliReleaseArtifact(options): Promise<TrailsCliReleaseArtifact>` | Build the Trails CLI archive for the host platform and verify that it runs. |
| [`channelIntentForDistTag`](../../../apps/trails/src/release/policy.ts) | `channelIntentForDistTag(distTag): ChannelIntent \| undefined` | Return the channel label for an npm dist-tag. |
| [`checkRegistryPosture`](../../../apps/trails/src/release/native-bun-registry.ts) | `checkRegistryPosture(workspaces, view, expectedTag): Promise<RegistryResult[]>`<br>`checkRegistryPosture(workspaces, view, versionView, expectedTag): Promise<RegistryResult[]>` | Look up each workspace package on the npm registry and report its versions and dist-tags. |
| [`checkReleaseRules`](../../../apps/trails/src/release/check.ts) | `checkReleaseRules(input): ReleaseCheckResult` | Check that changed packages and public trail contracts carry the release intent the rules require. |
| [`classifyPackageRegistryState`](../../../apps/trails/src/release/native-bun-registry.ts) | `classifyPackageRegistryState(facts): PackageRegistryState` | Classify a package's registry state from two orthogonal facts — whether the target version is published, and where the dist-tag points relative to it — plus reachability. |
| [`collectReleaseNotesInput`](../../../apps/trails/src/release/notes.ts) | `collectReleaseNotesInput(options): Promise<ReleaseNotesInput>` | Read workspace versions and changelogs into the data that release notes are rendered from. |
| [`createContractSourceSnapshots`](../../../apps/trails/src/release/contract-facts.ts) | `createContractSourceSnapshots(input): readonly ContractSourceSnapshot[]` | Read the base and current source of each changed file that ships in a public package. |
| [`createDeterministicTarGzip`](../../../apps/trails/src/release/cli-bundle.ts) | `createDeterministicTarGzip(rootDir, archiveRoot): Uint8Array` | Pack a directory into a gzipped tar with fixed timestamps, owners, and file order. |
| [`createNpmPublishCommand`](../../../apps/trails/src/release/native-bun-publish.ts) | `createNpmPublishCommand(options): string[]` | Build the `npm publish` command for a packed tarball and dist-tag. |
| [`currentTrailsCliReleasePlatform`](../../../apps/trails/src/release/cli-bundle.ts) | `currentTrailsCliReleasePlatform(platform?, architecture?): TrailsCliReleasePlatform` | Return the release platform of the current host. |
| [`dedupeReleaseChanges`](../../../apps/trails/src/release/notes.ts) | `dedupeReleaseChanges(changes): ReleaseNotesChange[]` | Merge changelog entries with the same commit and summary, combining their package names. |
| [`discoverRegistryWorkspaces`](../../../apps/trails/src/release/native-bun-registry.ts) | `discoverRegistryWorkspaces(repoRoot?): Promise<RegistryWorkspace[]>` | List the public `@ontrails/*` packages in a repository, sorted by name. |
| [`discoverWorkspaces`](../../../apps/trails/src/release/check.ts) | `discoverWorkspaces(repoRoot): Promise<readonly WorkspaceInfo[]>` | List the named packages in a repository's workspaces, sorted by path. |
| [`evaluateReleasePolicy`](../../../apps/trails/src/release/policy.ts) | `evaluateReleasePolicy(input): ReleasePolicyReport` | Decide whether a release publishes automatically, waits for approval, is blocked, or is skipped. |
| [`expectedTrailsCliReleaseAssetNames`](../../../apps/trails/src/release/cli-bundle.ts) | `expectedTrailsCliReleaseAssetNames(version): readonly string[]` | List the archive and checksum file names that a Trails CLI release must include. |
| [`extractChangelogEntry`](../../../apps/trails/src/release/notes.ts) | `extractChangelogEntry(changelog, version): string \| undefined` | Return the changelog text under a version's heading. |
| [`factsFromRegistryResult`](../../../apps/trails/src/release/native-bun-registry.ts) | `factsFromRegistryResult(result, expectedTag?): PackageRegistryFacts` | Map a registry probe result into the classifier's fact shape. |
| [`findLockfileWorkspaceMetadataMismatches`](../../../apps/trails/src/release/pack-coherence.ts) | `findLockfileWorkspaceMetadataMismatches(options): string[]` | List workspace packages that `bun.lock` omits or records with a different name or version. |
| [`findPackageRouteReleaseFacts`](../../../apps/trails/src/release/package-route-facts.ts) | `findPackageRouteReleaseFacts(options)` | Find public packages removed since the base and the migration route for each. |
| [`findPackedFirstPartyDependencyMismatches`](../../../apps/trails/src/release/native-bun-publish.ts) | `findPackedFirstPartyDependencyMismatches(options): string[]` | Find `@ontrails/*` dependencies whose `workspace:` range was packed to an unexpected range. |
| [`findPublicTrailContractChangeFacts`](../../../apps/trails/src/release/contract-facts.ts) | `findPublicTrailContractChangeFacts(input): readonly ContractReleaseFact[]` | Find public trails whose input, output, surfaces, or visibility changed, or that were added or removed. |
| [`findPublicTrailContractChangeFactsFromSnapshots`](../../../apps/trails/src/release/contract-facts.ts) | `findPublicTrailContractChangeFactsFromSnapshots(snapshots): readonly ContractReleaseFact[]` | Find public trail contract changes by comparing source snapshots that are already loaded. |
| [`formatDistTagSummary`](../../../apps/trails/src/release/native-bun-registry.ts) | `formatDistTagSummary(distTags): string` | Format a package's `latest` and `beta` dist-tags as one line of text. |
| [`formatReleaseCheckReport`](../../../apps/trails/src/release/check.ts) | `formatReleaseCheckReport(result): string` | Format a release check result as the text shown to a person. |
| [`isMcpHttpSmokeResult`](../../../apps/trails/src/release/mcp-http-smoke.ts) | `isMcpHttpSmokeResult(value): value is McpHttpSmokeResult` | Exposed for the release surface: the smoke's own shape check. |
| [`isReleasePackCoherenceFile`](../../../apps/trails/src/release/pack-coherence.ts) | `isReleasePackCoherenceFile(path): boolean` | Check whether a changed file can affect packed package versions. |
| [`labelsForReleasePullRequest`](../../../apps/trails/src/release/policy.ts) | `labelsForReleasePullRequest(options): readonly string[]` | List the publish, channel, and release labels that a release pull request still needs. |
| [`loadReleaseConfig`](../../../apps/trails/src/release/check.ts) | `loadReleaseConfig(options): Promise<ReleaseConfigLoadResult>` | Load the `release` section of a repository's Trails config. |
| [`npmRegistryVersionView`](../../../apps/trails/src/release/native-bun-registry.ts) | `npmRegistryVersionView(name, version): Promise<boolean \| undefined>` | Check whether an exact package version is available on npm. |
| [`npmRegistryView`](../../../apps/trails/src/release/native-bun-registry.ts) | `npmRegistryView(name): Promise<NpmView \| null>` | Look up a package's version and dist-tags on npm. |
| [`parseReleasePackCoherenceArgs`](../../../apps/trails/src/release/pack-coherence.ts) | `parseReleasePackCoherenceArgs(args): ReleasePackCoherenceParsedArgs` | Parse command-line arguments for the release pack check. |
| [`parseTrailsCliChecksums`](../../../apps/trails/src/release/homebrew.ts) | `parseTrailsCliChecksums(contents, version): TrailsCliReleaseChecksums` | Parse a release checksum file into one checksum per platform. |
| [`publicationActionForRegistryState`](../../../apps/trails/src/release/native-bun-publish.ts) | `publicationActionForRegistryState(state, trustedPublishing?): 'block' \| 'publish' \| 'skip'` | Decide whether to publish, skip, or block a package based on its npm registry state. |
| [`registryPostureErrors`](../../../apps/trails/src/release/native-bun-registry.ts) | `registryPostureErrors(results, expectedTag, phaseOrRequirePublished): string[]` | List the registry problems that should stop a release before or after publishing. |
| [`releaseIntentForVersionDelta`](../../../apps/trails/src/release/policy.ts) | `releaseIntentForVersionDelta(previousVersion, nextVersion): ReleaseIntent \| undefined` | Return the release size label for a version change. |
| [`renderReleaseNotes`](../../../apps/trails/src/release/notes.ts) | `renderReleaseNotes(options): string` | Render release notes as Markdown for a GitHub release or a release pull request. |
| [`renderTrailsHomebrewFormula`](../../../apps/trails/src/release/homebrew.ts) | `renderTrailsHomebrewFormula(version, checksums): string` | Render the Homebrew formula that installs a Trails CLI version. |
| [`runLockRoundtripSmoke`](../../../apps/trails/src/release/lock-roundtrip-smoke.ts) | `runLockRoundtripSmoke(options?): Promise<LockRoundtripSmokeResult>` | Check that every committed `trails.lock` recompiles to identical bytes and passes validation. |
| [`runMcpHttpSmoke`](../../../apps/trails/src/release/mcp-http-smoke.ts) | `runMcpHttpSmoke(): Promise<McpHttpSmokeResult>` | Run the MCP-over-HTTP smoke against the demo app. |
| [`runNativeBunPublishCli`](../../../apps/trails/src/release/native-bun-publish.ts) | `runNativeBunPublishCli(args?): Promise<number>` | Check or publish the public workspaces from command-line arguments and return the exit code. |
| [`runPackedArtifactsSmoke`](../../../apps/trails/src/release/packed-artifacts-smoke.ts) | `runPackedArtifactsSmoke(): Promise<PackedArtifactsSmokeResult>` | Pack the public packages, install them in a temporary app, and run the Trails and Warden CLIs, there and in a newly created app. |
| [`runPublishedAppSmoke`](../../../apps/trails/src/release/published-app-smoke.ts) | `runPublishedAppSmoke(): Promise<PublishedAppSmokeResult>` | Install this checkout's Trails version from npm, create an app with it, and run the app. |
| [`runRegistryPreflight`](../../../apps/trails/src/release/native-bun-registry-preflight.ts) | `runRegistryPreflight(options, view?, versionView?): Promise<number>` | Run the read-only readiness check or bounded post-publish verification. |
| [`runRegistryPreflightCli`](../../../apps/trails/src/release/native-bun-registry-preflight.ts) | `runRegistryPreflightCli(args?): Promise<number>` | Run the read-only npm registry check from command-line arguments and return the exit code. |
| [`runReleaseCheck`](../../../apps/trails/src/release/check.ts) | `runReleaseCheck(options): Promise<ReleaseCheckReport>` | Run the release check on a repository, reading its workspaces, changed files, and config. |
| [`runReleaseCheckCli`](../../../apps/trails/src/release/check.ts) | `runReleaseCheckCli(args): Promise<number>` | Run the release check from command-line arguments and return the exit code. |
| [`runReleaseNotesCli`](../../../apps/trails/src/release/notes-cli.ts) | `runReleaseNotesCli(args?): Promise<number>` | Print release notes or update the open release pull request, then return the exit code. |
| [`runReleasePackCoherenceCli`](../../../apps/trails/src/release/pack-coherence.ts) | `runReleasePackCoherenceCli(args?): Promise<number>` | Run the release pack check from command-line arguments and return the exit code. |
| [`runReleasePolicyCli`](../../../apps/trails/src/release/policy.ts) | `runReleasePolicyCli(args?): Promise<number>` | Run the `policy` or `label-release-pr` command and return the exit code. |
| [`runReleaseSmoke`](../../../apps/trails/src/release/smoke.ts) | `runReleaseSmoke(check): Promise<ReleaseSmokeResult>` | Run one release smoke check, or the `all` set in order. |
| [`runTrailsCliReleaseCli`](../../../apps/trails/src/release/cli-bundle.ts) | `runTrailsCliReleaseCli(args): Promise<number>` | Build a Trails CLI archive from command-line arguments and return the exit code. |
| [`runTrailsHomebrewCli`](../../../apps/trails/src/release/homebrew.ts) | `runTrailsHomebrewCli(args): Promise<number>` | Run the Homebrew `validate` or `render` command and return the exit code. |
| [`runWayfinderDogfoodSmoke`](../../../apps/trails/src/release/wayfinder-dogfood-smoke.ts) | `runWayfinderDogfoodSmoke(): Promise<WayfinderDogfoodSmokeResult>` | Check that Wayfinder commands return expected facts for the demo app and the Trails CLI app. |
| [`shouldRunReleasePackCoherenceCheck`](../../../apps/trails/src/release/pack-coherence.ts) | `shouldRunReleasePackCoherenceCheck(options): boolean` | Decide whether a branch needs the release pack check. |
| [`syncLockfileWorkspaceMetadataText`](../../../apps/trails/src/release/pack-coherence.ts) | `syncLockfileWorkspaceMetadataText(text, sourceWorkspaces): ReleasePackCoherenceLockfileSyncResult` | Update workspace versions in `bun.lock` text to match each `package.json`. |
| [`trailsCliArchiveName`](../../../apps/trails/src/release/cli-bundle.ts) | `trailsCliArchiveName(version, platform): string` | Return the file name of the Trails CLI archive for a version and platform. |
| [`trailsCliChecksumName`](../../../apps/trails/src/release/cli-bundle.ts) | `trailsCliChecksumName(version): string` | Return the file name of the combined checksum file for a Trails CLI release. |
| [`trustedPublishingPreflightErrors`](../../../apps/trails/src/release/native-bun-publish.ts) | `trustedPublishingPreflightErrors(options): string[]` | List the reasons the environment or packages are not ready for npm trusted publishing. |
| [`unsupportedPublishLifecycleScripts`](../../../apps/trails/src/release/native-bun-publish.ts) | `unsupportedPublishLifecycleScripts(workspaces): string[]` | List the publish-only npm scripts that public packages define, one message per script. npm does not run these scripts when it publishes a tarball. |
| [`validateTrailsHomebrewRelease`](../../../apps/trails/src/release/homebrew.ts) | `validateTrailsHomebrewRelease(release, version): void` | Check that a GitHub release is published, tagged for the version, and has every expected file. |
| [`verifyTrailsCliArchive`](../../../apps/trails/src/release/cli-bundle.ts) | `verifyTrailsCliArchive(artifact): Promise<void>` | Extract a Trails CLI archive and check that it reports its version, prints help, and runs an example. |
| [`verifyTrailsHomebrewAssetDirectory`](../../../apps/trails/src/release/homebrew.ts) | `verifyTrailsHomebrewAssetDirectory(assetsDir, release, version): Promise<TrailsCliReleaseChecksums>` | Check downloaded release archives against their checksum file and return the checksums. |

### `@ontrails/trails/release` values

| Name | Kind | Description |
| --- | --- | --- |
| [`defaultReleaseConfig`](../../../apps/trails/src/release/config.ts) | constant | Release config that applies when a repository does not define its own. |
| [`defaultReleaseRules`](../../../apps/trails/src/release/config.ts) | constant | Rules requiring release intent for package content, package removals, and public trail contracts. |
| [`nativeBunPackBinding`](../../../apps/trails/src/release/bindings.ts) | constant | Descriptor for the Bun binding that packs and validates packages. |
| [`nativeBunReleaseBinding`](../../../apps/trails/src/release/bindings.ts) | constant | Deprecated: Use `nativeBunPackBinding`. |
| [`npmReleaseAdapterBinding`](../../../apps/trails/src/release/bindings.ts) | constant | Descriptor for the npm binding that publishes packages and checks the npm registry. |
| [`releaseBindingCapabilityValues`](../../../apps/trails/src/release/bindings.ts) | constant | Release steps that a binding descriptor can declare. |
| [`releaseBindingKindValues`](../../../apps/trails/src/release/bindings.ts) | constant | Allowed values for the `kind` of a release binding. |
| [`releaseBindingPlacementValues`](../../../apps/trails/src/release/bindings.ts) | constant | Allowed values for the `placement` of a release binding. |
| [`releaseConfigSchema`](../../../apps/trails/src/release/config.ts) | Zod schema | Schema for the `release` section of a Trails config. |
| [`releaseFactTypeSchema`](../../../apps/trails/src/release/config.ts) | Zod schema | Schema for the kind of change that a release rule applies to. |
| [`releaseFactTypeValues`](../../../apps/trails/src/release/config.ts) | constant | Kinds of change that a release rule can apply to. |
| [`releaseIntentSourceSchema`](../../../apps/trails/src/release/config.ts) | Zod schema | Schema for the way a branch states its release intent. |
| [`releaseIntentSourceValues`](../../../apps/trails/src/release/config.ts) | constant | Ways to state release intent that a release rule can list. |
| [`releaseRuleSchema`](../../../apps/trails/src/release/config.ts) | Zod schema | Schema for one release rule. |
| [`releaseRuleSeveritySchema`](../../../apps/trails/src/release/config.ts) | Zod schema | Schema for the severity of a release rule. |
| [`releaseRuleSeverityValues`](../../../apps/trails/src/release/config.ts) | constant | Severities that a release rule can declare. |
| [`releaseSmokeCheckValues`](../../../apps/trails/src/release/smoke.ts) | constant | Release smoke checks that can be selected. |
| [`trailsCliReleasePlatformValues`](../../../apps/trails/src/release/cli-bundle.ts) | constant | Platforms that the Trails CLI is released for. |
| [`trailsCliReleasePlatforms`](../../../apps/trails/src/release/cli-bundle.ts) | constant | Native parser and resolver packages to bundle for each Trails CLI release platform. |

### `@ontrails/trails/release` types

| Name | Description |
| --- | --- |
| [`BuildTrailsCliReleaseOptions`](../../../apps/trails/src/release/cli-bundle.ts) | Options for `buildTrailsCliReleaseArtifact`. |
| [`ChannelIntent`](../../../apps/trails/src/release/policy.ts) | Label that states which release channel a release pull request targets. |
| [`ContractReleaseFact`](../../../apps/trails/src/release/contract-facts.ts) | Change to one part of a public trail's contract between the base and the current source. |
| [`ContractReleaseFactAspect`](../../../apps/trails/src/release/contract-facts.ts) | Part of a trail contract that a release fact reports as changed. |
| [`ContractReleaseFactInput`](../../../apps/trails/src/release/contract-facts.ts) | Changed files, workspaces, and base ref to search for public trail contract changes. |
| [`ContractSourceSnapshot`](../../../apps/trails/src/release/contract-facts.ts) | Base and current source text of one changed file. |
| [`GitHubReleaseAsset`](../../../apps/trails/src/release/homebrew.ts) | File attached to a GitHub release. |
| [`GitHubReleaseMetadata`](../../../apps/trails/src/release/homebrew.ts) | GitHub release fields used to confirm that a Trails CLI release is ready for Homebrew. |
| [`LockRoundtripSmokeOptions`](../../../apps/trails/src/release/lock-roundtrip-smoke.ts) | Options for `runLockRoundtripSmoke`. |
| [`LockRoundtripSmokeResult`](../../../apps/trails/src/release/lock-roundtrip-smoke.ts) | Summary of a passing lock round-trip check, with the number of locks verified. |
| [`McpHttpSmokeResult`](../../../apps/trails/src/release/mcp-http-smoke.ts) | Summary of a passing MCP over HTTP check, with the number of protocol eras checked and tools served. |
| [`NativeBunPublishOptions`](../../../apps/trails/src/release/native-bun-publish.ts) | Parsed CLI options. |
| [`NativeBunPublishPackageJson`](../../../apps/trails/src/release/native-bun-publish.ts) | Minimal shape of a workspace `package.json` we care about. |
| [`NativeBunPublishWorkspace`](../../../apps/trails/src/release/native-bun-publish.ts) | A discovered, publishable workspace. |
| [`PackageRegistryFacts`](../../../apps/trails/src/release/native-bun-registry.ts) | Minimal facts the classifier needs, mappable from any registry probe shape. |
| [`PackageRegistryState`](../../../apps/trails/src/release/native-bun-registry.ts) | The single source of truth for what a package's registry state means for a release. |
| [`PackageRouteReleaseDiagnostic`](../../../apps/trails/src/release/package-route-facts.ts) | Problem with a removed public package that has no usable migration route. |
| [`PackageRouteReleaseFact`](../../../apps/trails/src/release/package-route-facts.ts) | Removed public package and the governed transition that covers its migration. |
| [`PackedArtifactsSmokeResult`](../../../apps/trails/src/release/packed-artifacts-smoke.ts) | Summary of a passing packed package check, with the number of packages installed. |
| [`PublishIntent`](../../../apps/trails/src/release/policy.ts) | Label that states how a release pull request should be published. |
| [`PublishedAppSmokeResult`](../../../apps/trails/src/release/published-app-smoke.ts) | Summary of a passing published app check. |
| [`RegistryCheckPhase`](../../../apps/trails/src/release/native-bun-registry.ts) | Phase of a registry check: pre-publish readiness vs post-publish verification. |
| [`RegistryPreflightOptions`](../../../apps/trails/src/release/native-bun-registry.ts) | Options for `runRegistryPreflight`. |
| [`RegistryResult`](../../../apps/trails/src/release/native-bun-registry.ts) | What the npm registry reports for one workspace package. |
| [`RegistryVersionView`](../../../apps/trails/src/release/native-bun-registry.ts) | Probe whether an exact `name@version` is published. |
| [`RegistryView`](../../../apps/trails/src/release/native-bun-registry.ts) | Function that looks up a package on the npm registry. |
| [`RegistryWorkspace`](../../../apps/trails/src/release/native-bun-registry.ts) | Public workspace package to look up on the npm registry. |
| [`ReleaseBindingCapability`](../../../apps/trails/src/release/bindings.ts) | A release step that a binding can perform. |
| [`ReleaseBindingDescriptor`](../../../apps/trails/src/release/bindings.ts) | Metadata for a set of release steps: the tool that runs them and whether Trails owns the boundary. |
| [`ReleaseBindingKind`](../../../apps/trails/src/release/bindings.ts) | Whether a release binding uses the native runtime or adapts another tool. |
| [`ReleaseBindingPlacement`](../../../apps/trails/src/release/bindings.ts) | Where a release binding's code lives relative to the owning package. |
| [`ReleaseCheckInput`](../../../apps/trails/src/release/check.ts) | Changed files, workspaces, and release rules for `checkReleaseRules` to evaluate. |
| [`ReleaseCheckReport`](../../../apps/trails/src/release/check.ts) | Release check result with its formatted text and the config file that was loaded. |
| [`ReleaseCheckResult`](../../../apps/trails/src/release/check.ts) | Verdict from `checkReleaseRules`, with the errors and the facts behind them. |
| [`ReleaseConfig`](../../../apps/trails/src/release/config.ts) | Release rules with every default filled in. |
| [`ReleaseConfigInput`](../../../apps/trails/src/release/config.ts) | Release rules as written in a Trails config, where fields with defaults are optional. |
| [`ReleaseConfigLoadResult`](../../../apps/trails/src/release/check.ts) | Release rules read from an app's Trails config, and the path they came from. |
| [`ReleaseFactType`](../../../apps/trails/src/release/config.ts) | Kind of change that a release rule applies to. |
| [`ReleaseIntent`](../../../apps/trails/src/release/policy.ts) | Label that states the size of a version change. |
| [`ReleaseIntentSource`](../../../apps/trails/src/release/config.ts) | Way a branch can state its release intent, such as a changeset. |
| [`ReleaseNotesChange`](../../../apps/trails/src/release/notes.ts) | Changelog entry in release notes, with every package that lists it. |
| [`ReleaseNotesCollectOptions`](../../../apps/trails/src/release/notes.ts) | Options for `collectReleaseNotesInput`. |
| [`ReleaseNotesInput`](../../../apps/trails/src/release/notes.ts) | Version, package list, and changes to show in rendered release notes. |
| [`ReleaseNotesPackageVersion`](../../../apps/trails/src/release/notes.ts) | Package name and version listed in release notes. |
| [`ReleaseNotesParsedChange`](../../../apps/trails/src/release/notes.ts) | Changelog entry read from a single package, before duplicates are merged. |
| [`ReleasePackCoherenceInput`](../../../apps/trails/src/release/pack-coherence.ts) | Branch name and changed files that decide whether the release pack check runs. |
| [`ReleasePackCoherenceLockfileInput`](../../../apps/trails/src/release/pack-coherence.ts) | Workspace packages and `bun.lock` entries to compare. |
| [`ReleasePackCoherenceLockfileSyncResult`](../../../apps/trails/src/release/pack-coherence.ts) | Updated `bun.lock` text and a description of each version changed. |
| [`ReleasePackCoherenceLockfileWorkspace`](../../../apps/trails/src/release/pack-coherence.ts) | Name and version that `bun.lock` records for a workspace package. |
| [`ReleasePackCoherenceParsedArgs`](../../../apps/trails/src/release/pack-coherence.ts) | Command-line options for the release pack check. |
| [`ReleasePackCoherenceWorkspace`](../../../apps/trails/src/release/pack-coherence.ts) | Name, path, and version from a workspace's `package.json`. |
| [`ReleasePolicyChangedFile`](../../../apps/trails/src/release/policy.ts) | File changed by the release commit, with its Git status code. |
| [`ReleasePolicyCommit`](../../../apps/trails/src/release/policy.ts) | Author, committer, and subject of the release commit. |
| [`ReleasePolicyDecision`](../../../apps/trails/src/release/policy.ts) | Outcome of the release policy: publish automatically, wait for approval, stop, or skip publishing. |
| [`ReleasePolicyInput`](../../../apps/trails/src/release/policy.ts) | Commit, pull request, registry, and CI evidence for `evaluateReleasePolicy`. |
| [`ReleasePolicyPullRequest`](../../../apps/trails/src/release/policy.ts) | Release pull request details that the release policy reads. |
| [`ReleasePolicyRegistryPackage`](../../../apps/trails/src/release/policy.ts) | Registry state of one package at the version being released. |
| [`ReleasePolicyReport`](../../../apps/trails/src/release/policy.ts) | Release policy decision, with the reasons, blockers, and publish steps that follow from it. |
| [`ReleasePolicySourcePullRequest`](../../../apps/trails/src/release/policy.ts) | Pull request included in a release, with evidence of how its stack was merged. |
| [`ReleaseRule`](../../../apps/trails/src/release/config.ts) | Requirement that certain kinds of change carry release intent. |
| [`ReleaseRuleInput`](../../../apps/trails/src/release/config.ts) | Release rule as written in a Trails config, where fields with defaults are optional. |
| [`ReleaseSmokeCheck`](../../../apps/trails/src/release/smoke.ts) | Name of a release smoke check, or `all` for every check that needs no published release. |
| [`ReleaseSmokeCheckResult`](../../../apps/trails/src/release/smoke.ts) | Summary returned by one passing release smoke check. |
| [`ReleaseSmokeResult`](../../../apps/trails/src/release/smoke.ts) | Combined result of the release smoke checks that ran. |
| [`RunReleaseCheckOptions`](../../../apps/trails/src/release/check.ts) | Options for `runReleaseCheck`. |
| [`StackIntent`](../../../apps/trails/src/release/policy.ts) | Label that marks a source pull request as the boundary of its stack. |
| [`TrailsCliReleaseArtifact`](../../../apps/trails/src/release/cli-bundle.ts) | Locations and SHA-256 checksum of a built Trails CLI archive. |
| [`TrailsCliReleaseChecksums`](../../../apps/trails/src/release/homebrew.ts) | SHA-256 checksum of the Trails CLI archive for each release platform. |
| [`TrailsCliReleasePlatform`](../../../apps/trails/src/release/cli-bundle.ts) | Operating system and architecture that a Trails CLI archive targets. |
| [`TrailsCliReleasePlatformDescriptor`](../../../apps/trails/src/release/cli-bundle.ts) | Platform paired with the native parser and resolver packages its archive must include. |
| [`WayfinderDogfoodSmokeResult`](../../../apps/trails/src/release/wayfinder-dogfood-smoke.ts) | Summary of a passing Wayfinder check, with the number of trails in the Trails CLI app. |
| [`WorkspaceInfo`](../../../apps/trails/src/release/check.ts) | Name, path, and private flag of a package in the repository's workspaces. |
