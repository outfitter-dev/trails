/* eslint-disable no-use-before-define -- release policy keeps exported entrypoints before the local CLI/GitHub helpers. */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import {
  classifyPackageRegistryState,
  discoverRegistryWorkspaces,
} from './native-bun-registry.js';
import type {
  PackageRegistryFacts,
  RegistryResult,
} from './native-bun-registry.js';
import { compareSemver, parseSemver } from './semver.js';
import {
  isSkillsetReasonPath,
  skillsetLedgerPath,
  verifySkillsetMetadataDiff,
} from './skillset-metadata-diff.js';
import { isInitialZeroLineSourceTransition } from './zero-line-transition.js';

/** Label that states how a release pull request should be published. */
export type PublishIntent =
  | 'publish:auto'
  | 'publish:block'
  | 'publish:manual'
  | 'publish:none';
/** Label that states which release channel a release pull request targets. */
export type ChannelIntent = 'channel:beta' | 'channel:stable';
/** Label that states the size of a version change. */
export type ReleaseIntent = 'release:major' | 'release:minor' | 'release:patch';
/**
 * Outcome of the release policy: publish automatically, wait for approval,
 * stop, or skip publishing.
 */
export type ReleasePolicyDecision = 'auto' | 'block' | 'manual' | 'none';
/** Label that marks a source pull request as the boundary of its stack. */
export type StackIntent = 'stack:boundary';

/** File changed by the release commit, with its Git status code. */
export interface ReleasePolicyChangedFile {
  readonly path: string;
  readonly status?: string;
}

/** Author, committer, and subject of the release commit. */
export interface ReleasePolicyCommit {
  readonly authorEmail: string;
  readonly authorName: string;
  readonly committerEmail: string;
  readonly committerName: string;
  readonly subject: string;
}

/** Release pull request details that the release policy reads. */
export interface ReleasePolicyPullRequest {
  readonly baseRefName: string;
  readonly body: string;
  readonly comments: readonly string[];
  readonly headRefName: string;
  readonly headSha?: string | undefined;
  readonly labels: readonly string[];
  readonly number: number;
  readonly title: string;
  readonly userLogin: string;
}

/**
 * Pull request included in a release, with evidence of how its stack was
 * merged.
 */
export interface ReleasePolicySourcePullRequest {
  readonly commitShas: readonly string[];
  readonly hasChangeset: boolean;
  readonly labels: readonly string[];
  readonly mergeCommitSha?: string | undefined;
  readonly mergedAt?: string | null | undefined;
  readonly number: number;
  readonly title: string;
  readonly trustedStackEvidence?: string | undefined;
}

/** Registry state of one package at the version being released. */
export interface ReleasePolicyRegistryPackage {
  readonly error?: string | undefined;
  readonly expectedTagVersion?: string | undefined;
  readonly name: string;
  readonly status: 'inaccessible' | 'missing' | 'published';
  readonly version: string;
  readonly versionPublished?: boolean | undefined;
}

export type ReleasePolicyCiProofSource =
  | 'assumed'
  | 'exact-sha'
  | 'missing'
  | 'release-pr-head';

export interface ReleasePolicyCiProof {
  readonly passed: boolean;
  readonly source: ReleasePolicyCiProofSource;
  readonly summary: string;
}

export interface ReleasePolicyCheckRun {
  readonly check_suite?: { readonly app?: { readonly slug?: string } };
  readonly conclusion?: string | null;
  readonly name: string;
  readonly status: string;
}

/**
 * Commit, pull request, registry, and CI evidence for `evaluateReleasePolicy`.
 */
export interface ReleasePolicyInput {
  readonly changedFiles: readonly ReleasePolicyChangedFile[];
  readonly ciPassed?: boolean | undefined;
  readonly ciProof?: ReleasePolicyCiProof | undefined;
  readonly commit: ReleasePolicyCommit;
  readonly distTag: string;
  readonly previousVersion?: string | undefined;
  readonly ref: string;
  readonly registryPackages: readonly ReleasePolicyRegistryPackage[];
  readonly releasePullRequest?: ReleasePolicyPullRequest | undefined;
  readonly repository: string;
  readonly sha: string;
  readonly sourcePullRequests?: readonly ReleasePolicySourcePullRequest[];
  readonly version: string;
  readonly verifiedSkillsetMetadata?: boolean;
}

/**
 * Release policy decision, with the reasons, blockers, and publish steps that
 * follow from it.
 */
export interface ReleasePolicyReport {
  readonly autoEligible: boolean;
  readonly blockers: readonly string[];
  readonly channel: ChannelIntent | undefined;
  readonly ciProof?: ReleasePolicyCiProof | undefined;
  readonly createGitHubRelease: boolean;
  readonly decision: ReleasePolicyDecision;
  readonly diagnostics: readonly string[];
  readonly publish: PublishIntent | undefined;
  readonly reasons: readonly string[];
  readonly release: ReleaseIntent | undefined;
  readonly shouldPublish: boolean;
  readonly stack: StackIntent | undefined;
}

interface FamilyResult<T extends string> {
  readonly conflicts: readonly string[];
  readonly unknown: readonly string[];
  readonly value?: T;
}

interface ReleasePolicyCiProofTarget {
  readonly sha: string;
  readonly source: Exclude<ReleasePolicyCiProofSource, 'assumed' | 'missing'>;
  readonly summary: string;
}

const repoRoot = resolve(process.cwd());
const publishIntents = new Set<PublishIntent>([
  'publish:auto',
  'publish:block',
  'publish:manual',
  'publish:none',
]);
const channelIntents = new Set<ChannelIntent>([
  'channel:beta',
  'channel:stable',
]);
const releaseIntents = new Set<ReleaseIntent>([
  'release:major',
  'release:minor',
  'release:patch',
]);
const stackIntents = new Set<StackIntent>(['stack:boundary']);

/**
 * Return the channel label for an npm dist-tag. Returns `undefined` for tags
 * other than `beta` and `latest`.
 */
export const channelIntentForDistTag = (
  distTag: string
): ChannelIntent | undefined => {
  if (distTag === 'beta') {
    return 'channel:beta';
  }
  if (distTag === 'latest') {
    return 'channel:stable';
  }
  return undefined;
};

/**
 * Decide whether a release publishes automatically, waits for approval, is
 * blocked, or is skipped.
 */
export const evaluateReleasePolicy = (
  input: ReleasePolicyInput
): ReleasePolicyReport => {
  const labels = input.releasePullRequest?.labels ?? [];
  const publish = readLabelFamily(labels, 'publish:', publishIntents);
  const channel = readLabelFamily(labels, 'channel:', channelIntents);
  const release = readLabelFamily(labels, 'release:', releaseIntents);
  const stack = readSourceStackLabels(input.sourcePullRequests);
  const blockers = [
    ...publish.conflicts,
    ...channel.conflicts,
    ...release.conflicts,
    ...stack.conflicts,
    ...publish.unknown,
    ...channel.unknown,
    ...release.unknown,
    ...stack.unknown,
    ...registryBlockers(input.registryPackages, input.distTag),
  ];
  const diagnostics: string[] = [];
  const reasons: string[] = [];

  if (publish.value === 'publish:block') {
    blockers.push('publish:block is set');
  }

  if (blockers.length > 0) {
    return makeReport(input, {
      blockers,
      channel: channel.value,
      decision: 'block',
      diagnostics,
      publish: publish.value,
      reasons,
      release: release.value,
      stack: stack.value,
    });
  }

  if (publish.value === 'publish:none') {
    if (!hasPublishNoneReason(input.releasePullRequest)) {
      return makeReport(input, {
        blockers: [
          'publish:none requires an audit reason in the release PR body or comments',
        ],
        channel: channel.value,
        decision: 'block',
        diagnostics,
        publish: publish.value,
        reasons,
        release: release.value,
        stack: stack.value,
      });
    }

    reasons.push(
      'publish:none is set, so npm publish and GitHub release creation are skipped'
    );
    return makeReport(input, {
      blockers,
      channel: channel.value,
      decision: 'none',
      diagnostics,
      publish: publish.value,
      reasons,
      release: release.value,
      stack: stack.value,
    });
  }

  if (!publish.value) {
    reasons.push('No publish:* label is set; routing to manual approval');
    return makeReport(input, {
      blockers,
      channel: channel.value,
      decision: 'manual',
      diagnostics,
      reasons,
      release: release.value,
      stack: stack.value,
    });
  }

  if (publish.value === 'publish:manual') {
    reasons.push('publish:manual is set');
    return makeReport(input, {
      blockers,
      channel: channel.value,
      decision: 'manual',
      diagnostics,
      publish: publish.value,
      reasons,
      release: release.value,
      stack: stack.value,
    });
  }

  const autoChecks = evaluateAutoChecks(
    input,
    channel.value,
    release.value,
    stack.value
  );
  diagnostics.push(...autoChecks.diagnostics);

  if (!autoChecks.ok) {
    reasons.push(
      'publish:auto requested, but one or more low-risk checks failed; routing to manual approval'
    );
    return makeReport(input, {
      blockers,
      channel: channel.value,
      decision: 'manual',
      diagnostics,
      publish: publish.value,
      reasons,
      release: release.value,
      stack: stack.value,
    });
  }

  const proof = readCiProofFromInput(input);
  if (proof) {
    reasons.push(`${proof.summary} passed`);
  }
  reasons.push(
    'publish:auto is set and low-risk release checks passed for the generated release'
  );
  return makeReport(input, {
    autoEligible: true,
    blockers,
    channel: channel.value,
    decision: 'auto',
    diagnostics,
    publish: publish.value,
    reasons,
    release: release.value,
    stack: stack.value,
  });
};

/**
 * List the publish, channel, and release labels that a release pull request
 * still needs. Label families that are already present are left alone.
 */
export const labelsForReleasePullRequest = ({
  currentVersion,
  existingLabels,
  nextDistTag,
  nextVersion,
  sourcePullRequests,
}: {
  readonly currentVersion: string;
  readonly existingLabels: readonly string[];
  readonly nextDistTag: string;
  readonly nextVersion: string;
  readonly sourcePullRequests?: readonly ReleasePolicySourcePullRequest[];
}): readonly string[] => {
  const labels = new Set(existingLabels);
  const labelsToAdd: string[] = [];
  const stack = readSourceStackLabels(sourcePullRequests);
  const stackDiagnostics = [
    ...stack.conflicts,
    ...stack.unknown,
    ...evaluateSourceStackEvidence(sourcePullRequests, stack.value),
  ];
  const expectedChannel = channelIntentForDistTag(nextDistTag);
  const expectedRelease = releaseIntentForVersionDelta(
    currentVersion,
    nextVersion
  );

  if (!hasLabelFamily(labels, 'publish:')) {
    labelsToAdd.push(
      stackDiagnostics.length === 0 && expectedChannel && expectedRelease
        ? 'publish:auto'
        : 'publish:manual'
    );
  }

  if (expectedChannel && !hasLabelFamily(labels, 'channel:')) {
    labelsToAdd.push(expectedChannel);
  }

  if (expectedRelease && !hasLabelFamily(labels, 'release:')) {
    labelsToAdd.push(expectedRelease);
  }

  return labelsToAdd;
};

export const releasePolicyRequiresCiProof = (
  input: ReleasePolicyInput
): boolean => {
  const publish = readLabelFamily(
    input.releasePullRequest?.labels ?? [],
    'publish:',
    publishIntents
  );
  return (
    publish.value === 'publish:auto' &&
    publish.conflicts.length === 0 &&
    publish.unknown.length === 0
  );
};

export const selectReleasePolicyCiProofTarget = ({
  releasePullRequest,
  releasePullRequestHeadTreeSha,
  sha,
  shaTreeSha,
}: {
  readonly releasePullRequest?: ReleasePolicyPullRequest | undefined;
  readonly releasePullRequestHeadTreeSha?: string | undefined;
  readonly sha: string;
  readonly shaTreeSha?: string | undefined;
}): ReleasePolicyCiProofTarget => {
  if (
    releasePullRequest?.headSha &&
    shaTreeSha &&
    releasePullRequestHeadTreeSha &&
    shaTreeSha === releasePullRequestHeadTreeSha
  ) {
    return {
      sha: releasePullRequest.headSha,
      source: 'release-pr-head',
      summary: 'Generated release PR head CI proof',
    };
  }

  return {
    sha,
    source: 'exact-sha',
    summary: 'Exact-SHA CI proof',
  };
};

const makeReport = (
  input: ReleasePolicyInput,
  options: {
    readonly autoEligible?: boolean;
    readonly blockers: readonly string[];
    readonly channel: ChannelIntent | undefined;
    readonly decision: ReleasePolicyDecision;
    readonly diagnostics: readonly string[];
    readonly publish?: PublishIntent | undefined;
    readonly reasons: readonly string[];
    readonly release: ReleaseIntent | undefined;
    readonly stack: StackIntent | undefined;
  }
): ReleasePolicyReport => {
  const canPublish =
    input.releasePullRequest !== undefined &&
    (options.decision === 'auto' || options.decision === 'manual');
  const packagesPublished = registryComplete(
    input.registryPackages,
    input.distTag
  );
  const reasons = [...options.reasons];
  if (canPublish) {
    reasons.push(
      packagesPublished
        ? 'Registry package state already matches this release; npm publish will be skipped'
        : 'Registry package state is incomplete for this release; npm publish remains required'
    );
  }
  return {
    autoEligible: options.autoEligible ?? false,
    blockers: options.blockers,
    channel: options.channel,
    ciProof: readCiProofFromInput(input),
    createGitHubRelease: canPublish,
    decision: options.decision,
    diagnostics: options.diagnostics,
    publish: options.publish,
    reasons,
    release: options.release,
    shouldPublish: canPublish && !packagesPublished,
    stack: options.stack,
  };
};

const readLabelFamily = <T extends string>(
  labels: readonly string[],
  prefix: string,
  allowed: ReadonlySet<T>
): FamilyResult<T> => {
  const values = labels.filter((label) => label.startsWith(prefix));
  const known = values.filter((label): label is T => allowed.has(label as T));
  const unknown = values.filter((label) => !allowed.has(label as T));

  if (known.length > 1) {
    return {
      conflicts: [`Conflicting ${prefix} labels: ${known.join(', ')}`],
      unknown: unknown.map((label) => `Unknown ${prefix} label: ${label}`),
    };
  }

  const result: { conflicts: string[]; unknown: string[]; value?: T } = {
    conflicts: [],
    unknown: unknown.map((label) => `Unknown ${prefix} label: ${label}`),
  };
  const [value] = known;
  if (value) {
    result.value = value;
  }
  return result;
};

const factsFromPolicyPackage = (
  entry: ReleasePolicyRegistryPackage,
  distTag: string
): PackageRegistryFacts => ({
  error: entry.error,
  expectedTag: distTag,
  expectedTagVersion: entry.expectedTagVersion,
  name: entry.name,
  status: entry.status,
  targetVersion: entry.version,
  versionPublished: entry.versionPublished,
});

const registryComplete = (
  packages: readonly ReleasePolicyRegistryPackage[],
  distTag: string
): boolean =>
  packages.length > 0 &&
  packages.every(
    (entry) =>
      classifyPackageRegistryState(factsFromPolicyPackage(entry, distTag))
        .kind === 'complete'
  );

const registryBlockers = (
  packages: readonly ReleasePolicyRegistryPackage[],
  distTag: string
): readonly string[] =>
  packages.flatMap((entry) => {
    const state = classifyPackageRegistryState(
      factsFromPolicyPackage(entry, distTag)
    );
    if (state.kind === 'registry-inaccessible') {
      return [`${entry.name}: registry state is inaccessible: ${state.error}`];
    }
    if (state.kind === 'tag-points-ahead') {
      return [
        `${entry.name}: dist-tag ${distTag} points to ${state.currentTagVersion}, expected ${entry.version}`,
      ];
    }
    if (state.kind === 'needs-tag-repair') {
      return [
        `${entry.name}: version ${entry.version} is already published but dist-tag ${distTag} points to ${state.currentTagVersion ?? '(missing)'}`,
      ];
    }
    return [];
  });

const evaluateAutoChecks = (
  input: ReleasePolicyInput,
  channel: ChannelIntent | undefined,
  release: ReleaseIntent | undefined,
  stack: StackIntent | undefined
) => {
  const diagnostics: string[] = [];
  const generatedDiff = evaluateGeneratedReleaseDiff(
    input.changedFiles,
    input.verifiedSkillsetMetadata === true
  );
  diagnostics.push(...generatedDiff.diagnostics);
  diagnostics.push(
    ...evaluateSourceStackEvidence(input.sourcePullRequests, stack)
  );

  if (input.repository !== 'outfitter-dev/trails') {
    diagnostics.push(
      `Expected repository outfitter-dev/trails, found ${input.repository}`
    );
  }

  if (input.ref !== 'refs/heads/main') {
    diagnostics.push(`Expected refs/heads/main, found ${input.ref}`);
  }

  const expectedChannel = channelIntentForDistTag(input.distTag);
  if (!expectedChannel) {
    diagnostics.push(
      `Unsupported release dist-tag for automation: ${input.distTag}`
    );
  } else if (channel !== expectedChannel) {
    diagnostics.push(
      `Expected ${expectedChannel} for npm dist-tag ${input.distTag}, found ${channel ?? 'no channel:* label'}`
    );
  }

  if (input.releasePullRequest) {
    if (input.releasePullRequest.headRefName !== 'changeset-release/main') {
      diagnostics.push(
        `Expected release PR head changeset-release/main, found ${input.releasePullRequest.headRefName}`
      );
    }
    if (input.releasePullRequest.baseRefName !== 'main') {
      diagnostics.push(
        `Expected release PR base main, found ${input.releasePullRequest.baseRefName}`
      );
    }
    if (input.releasePullRequest.title !== 'chore(release): version packages') {
      diagnostics.push(
        `Expected release PR title "chore(release): version packages", found "${input.releasePullRequest.title}"`
      );
    }
    if (input.releasePullRequest.userLogin !== 'github-actions[bot]') {
      diagnostics.push(
        `Expected release PR author github-actions[bot], found ${input.releasePullRequest.userLogin}`
      );
    }
  } else {
    diagnostics.push(
      'Could not resolve the release pull request for the current commit'
    );
  }

  if (
    !/^chore\(release\): version packages \(#\d+\)$/u.test(input.commit.subject)
  ) {
    diagnostics.push(
      `Expected squash commit subject chore(release): version packages (#<pr>), found "${input.commit.subject}"`
    );
  }

  if (
    !isGitHubActionsIdentity(input.commit.authorName, input.commit.authorEmail)
  ) {
    diagnostics.push(
      `Expected GitHub Actions bot author, found ${input.commit.authorName} <${input.commit.authorEmail}>`
    );
  }

  if (
    !isGitHubCommitter(input.commit.committerName, input.commit.committerEmail)
  ) {
    diagnostics.push(
      `Expected GitHub committer, found ${input.commit.committerName} <${input.commit.committerEmail}>`
    );
  }

  const expectedRelease = input.previousVersion
    ? releaseIntentForVersionDelta(input.previousVersion, input.version)
    : undefined;
  if (!input.previousVersion) {
    diagnostics.push(
      'Could not read previous @ontrails/trails package version'
    );
  } else if (!expectedRelease) {
    diagnostics.push(
      `Expected ${input.version} to be newer than previous version ${input.previousVersion}`
    );
  } else if (release && expectedRelease !== release) {
    diagnostics.push(
      `${release} is set, but ${input.previousVersion} -> ${input.version} looks like ${expectedRelease}`
    );
  }

  diagnostics.push(...evaluateCiProofEvidence(input));

  return { diagnostics, ok: diagnostics.length === 0 };
};

const evaluateCiProofEvidence = (
  input: ReleasePolicyInput
): readonly string[] => {
  const proof = readCiProofFromInput(input);
  if (proof?.passed) {
    return [];
  }
  return [
    proof
      ? `${proof.summary} has not passed`
      : 'CI proof has not been evaluated',
  ];
};

const readCiProofFromInput = (
  input: ReleasePolicyInput
): ReleasePolicyCiProof | undefined => {
  if (input.ciProof) {
    return input.ciProof;
  }
  if (input.ciPassed === undefined) {
    return undefined;
  }
  return {
    passed: input.ciPassed,
    source: 'exact-sha',
    summary: 'Exact-SHA CI proof',
  };
};

const readSourceStackLabels = (
  sourcePullRequests: readonly ReleasePolicySourcePullRequest[] | undefined
) => {
  if (!sourcePullRequests) {
    return { conflicts: [], unknown: [] };
  }
  const labels = sourcePullRequests.flatMap((pull) =>
    pull.labels
      .filter((label) => label.startsWith('stack:'))
      .map((label) => `${label} on #${pull.number}`)
  );
  const normalized = [
    ...new Set(labels.map((label) => label.split(' on #', 1)[0] ?? label)),
  ];
  const result = readLabelFamily(normalized, 'stack:', stackIntents);

  return {
    conflicts: result.conflicts.map(
      (conflict) => `${conflict} across source PRs`
    ),
    unknown: result.unknown.map((unknown) => {
      const label = unknown.replace('Unknown stack: label: ', '');
      const source = labels.find((candidate) => candidate.startsWith(label));
      return source ? `Unknown stack: label: ${source}` : unknown;
    }),
    value: result.value,
  };
};

const evaluateSourceStackEvidence = (
  sourcePullRequests: readonly ReleasePolicySourcePullRequest[] | undefined,
  stack: StackIntent | undefined
): readonly string[] => {
  if (!sourcePullRequests) {
    return [
      'Could not resolve source PR stack evidence for the generated release',
    ];
  }

  const changesetPulls = sourcePullRequests.filter((pull) => pull.hasChangeset);
  if (changesetPulls.length === 0) {
    return [
      'Could not find a source PR that introduced a consumed .changeset/*.md file',
    ];
  }

  const missingEvidence = changesetPulls.filter(
    (pull) => !hasSourceStackEvidence(pull)
  );
  if (
    (stack !== 'stack:boundary' &&
      !changesetPulls.every((pull) => pull.trustedStackEvidence)) ||
    missingEvidence.length > 0
  ) {
    return [
      `publish:auto requires stack:boundary or trusted Graphite or GitHub stack merge evidence on every changeset source PR in the release range; missing: ${missingEvidence
        .map((pull) => `#${pull.number}`)
        .join(', ')}`,
    ];
  }

  return [];
};

const hasSourceStackEvidence = (
  pull: ReleasePolicySourcePullRequest
): boolean =>
  pull.labels.includes('stack:boundary') ||
  pull.trustedStackEvidence !== undefined;

const evaluateGeneratedReleaseDiff = (
  changedFiles: readonly ReleasePolicyChangedFile[],
  verifiedSkillsetMetadata: boolean
) => {
  const diagnostics: string[] = [];
  let hasChangesetDeletion = false;
  let hasPackageVersionFile = false;

  for (const file of changedFiles) {
    if (
      verifiedSkillsetMetadata &&
      ((file.path === skillsetLedgerPath && file.status === 'M') ||
        (isSkillsetReasonPath(file.path) && file.status === 'A'))
    ) {
      continue;
    }

    if (
      [
        'bun.lock',
        '.skillset/plugins/trails/skills/trails/SKILL.md',
        '.agents/skills/trails/SKILL.md',
        '.agents/skills/skillset.lock',
        'plugin/skills/trails/SKILL.md',
        'plugin/skillset.lock',
        'plugins/trails/agents/skills/trails/SKILL.md',
        'plugins/skillset.lock',
        'skillset.lock',
      ].includes(file.path) &&
      file.status === 'M'
    ) {
      continue;
    }

    if (file.path === '.changeset/pre.json' && file.status === 'M') {
      continue;
    }

    if (/^\.changeset\/[^/]+\.md$/u.test(file.path) && file.status === 'D') {
      hasChangesetDeletion = true;
      continue;
    }

    if (
      /^(?:(?:packages|adapters)\/[^/]+|apps\/trails)\/(?:CHANGELOG\.md|package\.json)$/u.test(
        file.path
      ) &&
      file.status === 'M'
    ) {
      hasPackageVersionFile = true;
      continue;
    }

    diagnostics.push(
      `Unexpected release diff entry: ${file.status ?? '?'} ${file.path}`
    );
  }

  if (!hasPackageVersionFile) {
    diagnostics.push(
      'Generated release diff did not modify package.json or CHANGELOG.md files'
    );
  }
  if (!hasChangesetDeletion) {
    diagnostics.push(
      'Generated release diff did not delete a consumed .changeset/*.md file'
    );
  }

  return { diagnostics, ok: diagnostics.length === 0 };
};

const hasPublishNoneReason = (
  pr: ReleasePolicyPullRequest | undefined
): boolean => {
  if (!pr) {
    return false;
  }
  const texts = [pr.body, ...pr.comments].map((text) => text.toLowerCase());
  return texts.some(
    (text) =>
      text.includes('publish:none') &&
      /(because|intentional|reason|skip|no publish)/u.test(text)
  );
};

const hasLabelFamily = (
  labels: ReadonlySet<string>,
  prefix: string
): boolean => {
  for (const label of labels) {
    if (label.startsWith(prefix)) {
      return true;
    }
  }
  return false;
};

const isGitHubActionsIdentity = (name: string, email: string): boolean =>
  name === 'github-actions[bot]' &&
  email === '41898282+github-actions[bot]@users.noreply.github.com';

const isGitHubCommitter = (name: string, email: string): boolean =>
  name === 'GitHub' && email === 'noreply@github.com';

/**
 * Return the release size label for a version change. Returns `undefined` when
 * a version is invalid or the next version is not newer.
 */
export const releaseIntentForVersionDelta = (
  previousVersion: string,
  nextVersion: string
): ReleaseIntent | undefined => {
  const previous = parseSemver(previousVersion);
  const next = parseSemver(nextVersion);
  if (!previous || !next) {
    return undefined;
  }
  if (compareSemver(nextVersion, previousVersion) <= 0) {
    return undefined;
  }
  if (next.major !== previous.major) {
    return 'release:major';
  }
  if (next.minor !== previous.minor) {
    return 'release:minor';
  }
  if (
    next.patch !== previous.patch ||
    next.prerelease !== previous.prerelease
  ) {
    return 'release:patch';
  }
  return undefined;
};

const writeGitHubOutput = async (
  values: Record<string, boolean | number | string | undefined>
): Promise<void> => {
  const outputPath = process.env['GITHUB_OUTPUT'];
  if (!outputPath) {
    return;
  }
  const lines = Object.entries(values).map(
    ([key, value]) => `${key}=${value ?? ''}`
  );
  await Bun.write(outputPath, `${lines.join('\n')}\n`);
};

const printReport = (report: ReleasePolicyReport): void => {
  console.error(`trails: release policy decision is ${report.decision}`);
  for (const reason of report.reasons) {
    console.error(`trails: ${reason}`);
  }
  for (const diagnostic of report.diagnostics) {
    console.error(`trails: policy diagnostic: ${diagnostic}`);
  }
  for (const blocker of report.blockers) {
    console.error(`trails: policy blocker: ${blocker}`);
  }
};

const runText = async (
  command: readonly string[],
  options: { readonly allowFailure?: boolean } = {}
): Promise<string> => {
  const subprocess = Bun.spawn([...command], {
    cwd: repoRoot,
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    subprocess.exited,
    new Response(subprocess.stdout).text(),
    new Response(subprocess.stderr).text(),
  ]);

  if (exitCode !== 0) {
    if (options.allowFailure) {
      return '';
    }
    throw new Error(`${command.join(' ')} failed: ${stderr.trim()}`);
  }

  return stdout.trim();
};

const readCommitInfo = async (): Promise<ReleasePolicyCommit> => {
  const output = await runText([
    'git',
    'log',
    '-1',
    '--format=%an%n%ae%n%cn%n%ce%n%s',
  ]);
  const [authorName, authorEmail, committerName, committerEmail, ...subject] =
    output.split('\n');
  if (!authorName || !authorEmail || !committerName || !committerEmail) {
    throw new Error('Could not read current commit identity');
  }
  return {
    authorEmail,
    authorName,
    committerEmail,
    committerName,
    subject: subject.join('\n'),
  };
};

const readChangedFiles = async (): Promise<ReleasePolicyChangedFile[]> => {
  const parentExists = await runText(
    ['git', 'rev-parse', '--verify', 'HEAD^'],
    {
      allowFailure: true,
    }
  );
  if (!parentExists) {
    return [];
  }
  const output = await runText([
    'git',
    'diff',
    '--name-status',
    'HEAD^',
    'HEAD',
  ]);
  if (!output) {
    return [];
  }
  return output.split('\n').map((line) => {
    const [status, path] = line.split('\t', 2);
    if (!status || !path) {
      throw new Error(`Could not parse git diff entry: ${line}`);
    }
    return { path, status };
  });
};

interface PackageJson {
  readonly name?: string;
  readonly version?: string;
}

const readTrailsPackageVersion = async (ref = 'HEAD'): Promise<string> => {
  const raw =
    ref === 'HEAD'
      ? await readFile(join(repoRoot, 'apps', 'trails', 'package.json'), 'utf8')
      : await runText(['git', 'show', `${ref}:apps/trails/package.json`], {
          allowFailure: true,
        });
  if (!raw) {
    return '';
  }
  const packageJson = JSON.parse(raw) as PackageJson;
  return packageJson.version ?? '';
};

const readPreviousVersion = async (): Promise<string | undefined> => {
  const version = await readTrailsPackageVersion('HEAD^');
  return version || undefined;
};

const distTagForVersion = async (version: string): Promise<string> => {
  if (!version.includes('-')) {
    return 'latest';
  }

  const prePath = join(repoRoot, '.changeset', 'pre.json');
  if (await Bun.file(prePath).exists()) {
    const pre = (await Bun.file(prePath).json()) as {
      readonly mode?: string;
      readonly tag?: string;
    };
    if (pre.mode === 'pre' && pre.tag) {
      return pre.tag;
    }
  }
  return version.includes('-')
    ? (version.split('-')[1]?.split('.')[0] ?? 'latest')
    : 'latest';
};

const registryPackagesFromResults = (
  results: readonly RegistryResult[]
): readonly ReleasePolicyRegistryPackage[] =>
  results.map((result) => {
    if (result.status === 'published') {
      return {
        expectedTagVersion: result.expectedTagVersion,
        name: result.name,
        status: 'published',
        version: result.workspaceVersion,
        versionPublished: result.versionPublished,
      };
    }
    return {
      ...(result.status === 'inaccessible' ? { error: result.error } : {}),
      name: result.name,
      status: result.status,
      version: result.workspaceVersion,
      versionPublished: false,
    };
  });

const readRegistryPackages = async (
  distTag: string
): Promise<readonly ReleasePolicyRegistryPackage[]> => {
  const { checkRegistryPosture, npmRegistryView, npmRegistryVersionProofView } =
    await import('./native-bun-registry.js');
  const workspaces = await discoverRegistryWorkspaces(repoRoot);
  const results = await checkRegistryPosture(
    workspaces,
    npmRegistryView,
    npmRegistryVersionProofView,
    distTag
  );
  return registryPackagesFromResults(results);
};

/**
 * REST API version that exposes the `stack` object on pull request resources.
 * Stack-aware reads opt in explicitly so the rest of release tooling keeps the
 * long-standing default version.
 */
const githubStacksApiVersion = '2026-03-10';

const githubJson = async <T>(
  repository: string,
  path: string,
  apiVersion = '2022-11-28'
): Promise<T> => {
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
    'x-github-api-version': apiVersion,
  };
  if (process.env['GITHUB_TOKEN']) {
    headers['authorization'] = `Bearer ${process.env['GITHUB_TOKEN']}`;
  }
  const response = await fetchGitHubWithRetry(
    `https://api.github.com/repos/${repository}${path}`,
    {
      headers,
    }
  );
  if (!response.ok) {
    throw new Error(
      `GitHub API request failed for ${path}: ${response.status} ${response.statusText}`
    );
  }
  return (await response.json()) as T;
};

/** Injection seams for {@link fetchGitHubWithRetry}. */
export interface GitHubRetryOptions {
  readonly attempts?: number;
  readonly baseDelayMs?: number;
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  readonly sleep?: (ms: number) => Promise<void>;
}

/**
 * Fetches a GitHub REST resource, retrying transient failures.
 *
 * GitHub intermittently answers reads such as `/commits/{sha}/pulls` with a 5xx
 * that succeeds on the next try. Release labeling makes one such read per
 * commit in the release range, so a single unretried 5xx fails the whole
 * Release workflow. Server errors and network failures retry with exponential
 * backoff; any other response, including 4xx, returns immediately so callers
 * keep their existing failure handling.
 *
 * @example
 * ```ts
 * const response = await fetchGitHubWithRetry(
 *   'https://api.github.com/repos/outfitter-dev/trails/commits/abc123/pulls',
 *   { headers: { accept: 'application/vnd.github+json' } }
 * );
 * ```
 */
export const fetchGitHubWithRetry = async (
  url: string,
  init: RequestInit,
  options: GitHubRetryOptions = {}
): Promise<Response> => {
  const attempts = options.attempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms));

  for (let attempt = 1; ; attempt += 1) {
    const isLastAttempt = attempt >= attempts;
    let failure: string;
    try {
      const response = await doFetch(url, init);
      if (response.status < 500 || isLastAttempt) {
        return response;
      }
      failure = `${response.status} ${response.statusText}`;
    } catch (error) {
      if (isLastAttempt) {
        throw error;
      }
      failure = error instanceof Error ? error.message : String(error);
    }
    const waitMs = baseDelayMs * 2 ** (attempt - 1);
    console.error(
      `trails: GitHub API ${failure} for ${url}; retrying in ${waitMs}ms (${attempt}/${attempts})`
    );
    await sleep(waitMs);
  }
};

interface GitHubPullRequest {
  readonly base: { readonly ref: string };
  readonly body?: string | null;
  readonly head: { readonly ref: string; readonly sha?: string };
  readonly labels: readonly { readonly name: string }[];
  readonly merge_commit_sha?: string | null;
  readonly merged_at?: string | null;
  readonly number: number;
  readonly title: string;
  readonly user: { readonly login: string };
}

/**
 * Pull request fields read when checking GitHub stacked-PR membership.
 *
 * GitHub documents a `stack` object (stack number, size, position, base) on
 * stacked pull requests and `null` for standalone ones; standalone responses
 * have also been observed without the key at all. Only `stack.number` is
 * relied on, and every other shape is treated as "not stacked".
 */
export interface ReleasePolicyGitHubStackedPullRequest {
  readonly head?: { readonly sha?: string | null } | null;
  readonly merged_at?: string | null;
  readonly stack?: unknown;
}

/**
 * Reads one GitHub REST resource for a repository. Injected so stack evidence
 * enrichment can be exercised without network access.
 */
export type ReleasePolicyGitHubJsonReader = <T>(
  repository: string,
  path: string,
  apiVersion?: string
) => Promise<T>;

export interface ReleasePolicyGitHubComment {
  readonly author?: { readonly login?: string | null } | null;
  readonly body?: string | null;
  readonly user?: { readonly login?: string | null } | null;
}

interface GitHubContentFile {
  readonly content: string;
}

interface GitHubCommitResponse {
  readonly commit: { readonly tree?: { readonly sha?: string } };
}

interface GitHubCheckRunsResponse {
  readonly check_runs: readonly ReleasePolicyCheckRun[];
}

const managedGitHubLabels = [
  {
    color: '0e8a16',
    description:
      'Generated release PR may publish automatically after policy checks pass.',
    name: 'publish:auto',
  },
  {
    color: 'fbca04',
    description:
      'Generated release PR requires protected manual publish approval.',
    name: 'publish:manual',
  },
  {
    color: 'cfd3d7',
    description:
      'Generated release PR intentionally skips npm and GitHub release publication.',
    name: 'publish:none',
  },
  {
    color: 'b60205',
    description: 'Generated release PR is blocked from publishing.',
    name: 'publish:block',
  },
  {
    color: '1d76db',
    description:
      'Release publishes prerelease packages to the beta npm dist-tag.',
    name: 'channel:beta',
  },
  {
    color: '5319e7',
    description:
      'Release publishes stable packages to the latest npm dist-tag.',
    name: 'channel:stable',
  },
  {
    color: 'c2e0c6',
    description:
      'Release changes package versions by a patch-sized semver movement.',
    name: 'release:patch',
  },
  {
    color: 'bfdadc',
    description:
      'Release changes package versions by a minor-sized semver movement.',
    name: 'release:minor',
  },
  {
    color: 'f9d0c4',
    description:
      'Release changes package versions by a major-sized semver movement.',
    name: 'release:major',
  },
  {
    color: 'd4c5f9',
    description:
      'Source PR is a stack boundary with complete release evidence.',
    name: 'stack:boundary',
  },
] as const;

export const selectGeneratedReleasePullRequest = <
  PullRequest extends {
    readonly base: { readonly ref: string };
    readonly head: { readonly ref: string };
  },
>(
  pulls: readonly PullRequest[]
): PullRequest | undefined =>
  pulls.find(
    (candidate) =>
      candidate.base.ref === 'main' &&
      candidate.head.ref === 'changeset-release/main'
  );

/** Keep manual discovery limited to the approved initial version branch. */
export const selectReleasePolicyPullRequest = <
  PullRequest extends {
    readonly base: { readonly ref: string };
    readonly head: { readonly ref: string };
    readonly labels: readonly { readonly name: string }[];
  },
>(
  pulls: readonly PullRequest[],
  context: Pick<
    ReleasePolicyInput,
    'previousVersion' | 'ref' | 'repository' | 'version'
  >
): PullRequest | undefined => {
  const generated = selectGeneratedReleasePullRequest(pulls);
  if (generated) {
    return generated;
  }
  if (
    context.repository !== 'outfitter-dev/trails' ||
    context.ref !== 'refs/heads/main' ||
    !isInitialZeroLineSourceTransition(
      context.previousVersion ?? '',
      context.version,
      '@ontrails/trails'
    )
  ) {
    return undefined;
  }
  return pulls.find((candidate) => {
    const labels = candidate.labels.map(({ name }) => name);
    return (
      candidate.base.ref === 'main' &&
      candidate.head.ref ===
        'trl-1347-retarget-the-prepared-trails-package-family-to-010' &&
      labels.includes('publish:manual') &&
      labels.includes('channel:stable') &&
      labels.every(
        (label) =>
          !/^(?:publish|channel|release):/u.test(label) ||
          label === 'publish:manual' ||
          label === 'channel:stable'
      )
    );
  });
};

const readReleasePullRequest = async (
  repository: string,
  sha: string,
  context: Pick<ReleasePolicyInput, 'previousVersion' | 'ref' | 'version'>
): Promise<ReleasePolicyPullRequest | undefined> => {
  const pulls = await githubJson<GitHubPullRequest[]>(
    repository,
    `/commits/${sha}/pulls`
  );
  const pull = selectReleasePolicyPullRequest(pulls, {
    ...context,
    repository,
  });
  if (!pull) {
    return undefined;
  }
  const comments = await githubJson<ReleasePolicyGitHubComment[]>(
    repository,
    `/issues/${pull.number}/comments`
  );
  return {
    baseRefName: pull.base.ref,
    body: pull.body ?? '',
    comments: comments.map((comment) => comment.body ?? ''),
    headRefName: pull.head.ref,
    ...(pull.head.sha === undefined ? {} : { headSha: pull.head.sha }),
    labels: pull.labels.map((label) => label.name),
    number: pull.number,
    title: pull.title,
    userLogin: pull.user.login,
  };
};

const readOpenReleasePullRequest = async (
  repository: string
): Promise<ReleasePolicyPullRequest | undefined> => {
  const pulls = await githubJson<GitHubPullRequest[]>(
    repository,
    '/pulls?state=open&base=main&per_page=100'
  );
  const pull = selectGeneratedReleasePullRequest(pulls);
  if (!pull) {
    return undefined;
  }
  return {
    baseRefName: pull.base.ref,
    body: pull.body ?? '',
    comments: [],
    headRefName: pull.head.ref,
    ...(pull.head.sha === undefined ? {} : { headSha: pull.head.sha }),
    labels: pull.labels.map((label) => label.name),
    number: pull.number,
    title: pull.title,
    userLogin: pull.user.login,
  };
};

const readPackageVersionFromRef = async (
  repository: string,
  ref: string
): Promise<string> => {
  const file = await githubJson<GitHubContentFile>(
    repository,
    `/contents/apps/trails/package.json?ref=${encodeURIComponent(ref)}`
  );
  const packageJson = JSON.parse(
    Buffer.from(file.content, 'base64').toString('utf8')
  ) as PackageJson;
  if (!packageJson.version) {
    throw new Error(`Missing version in apps/trails/package.json at ${ref}`);
  }
  return packageJson.version;
};

export const readReleaseLabelVersions = async (
  repository: string,
  releasePullRequest: Pick<
    ReleasePolicyPullRequest,
    'baseRefName' | 'headRefName'
  >,
  readVersion: (
    repository: string,
    ref: string
  ) => Promise<string> = readPackageVersionFromRef
): Promise<{
  readonly currentVersion: string;
  readonly nextVersion: string;
}> => ({
  // The release workflow versions the checkout before labeling runs, so the
  // previous version must come from the PR base ref, never the local files.
  currentVersion: await readVersion(repository, releasePullRequest.baseRefName),
  nextVersion: await readVersion(repository, releasePullRequest.headRefName),
});

const ensureGitHubLabels = async (repository: string): Promise<void> => {
  await Promise.all(
    managedGitHubLabels.map((label) =>
      runText([
        'gh',
        'label',
        'create',
        label.name,
        '--repo',
        repository,
        '--color',
        label.color,
        '--description',
        label.description,
        '--force',
      ])
    )
  );
};

const readCommitChangedFiles = async (
  commitSha: string
): Promise<ReleasePolicyChangedFile[]> => {
  const output = await runText([
    'git',
    'diff-tree',
    '--no-commit-id',
    '--name-status',
    '-r',
    commitSha,
  ]);
  if (!output) {
    return [];
  }
  return output.split('\n').map((line) => {
    const [status, path] = line.split(/\s+/, 2);
    if (!status || !path) {
      throw new Error(`Could not parse git diff entry: ${line}`);
    }
    return { path, status };
  });
};

const readSourcePullRequests = async (
  repository: string,
  previousVersion: string,
  endRef = 'HEAD^'
): Promise<readonly ReleasePolicySourcePullRequest[] | undefined> => {
  const previousVersionCommit = await runText([
    'git',
    'log',
    '-n',
    '1',
    '--format=%H',
    '-S',
    `"version": "${previousVersion}"`,
    endRef,
    '--',
    'apps/trails/package.json',
  ]);
  if (!previousVersionCommit) {
    return undefined;
  }

  const output = await runText([
    'git',
    'rev-list',
    '--reverse',
    `${previousVersionCommit}..${endRef}`,
  ]);
  if (!output) {
    return [];
  }

  const byNumber = new Map<number, ReleasePolicySourcePullRequest>();
  for (const commitSha of output.split('\n')) {
    const changedFiles = await readCommitChangedFiles(commitSha);
    const hasChangeset = changedFiles.some(
      (file) =>
        /^\.changeset\/[^/]+\.md$/u.test(file.path) && file.status !== 'D'
    );
    const pulls = await githubJson<GitHubPullRequest[]>(
      repository,
      `/commits/${commitSha}/pulls`
    );
    const [pull] = pulls;

    if (!pull) {
      byNumber.set(-byNumber.size - 1, {
        commitShas: [commitSha],
        hasChangeset,
        labels: [],
        number: 0,
        title: `Unresolved source commit ${commitSha.slice(0, 7)}`,
      });
      continue;
    }

    const existing = byNumber.get(pull.number);
    if (existing) {
      byNumber.set(pull.number, {
        ...existing,
        commitShas: [...existing.commitShas, commitSha],
        hasChangeset: existing.hasChangeset || hasChangeset,
      });
      continue;
    }

    byNumber.set(pull.number, {
      commitShas: [commitSha],
      hasChangeset,
      labels: pull.labels.map((label) => label.name),
      ...(pull.merge_commit_sha === undefined || pull.merge_commit_sha === null
        ? {}
        : { mergeCommitSha: pull.merge_commit_sha }),
      ...(pull.merged_at === undefined ? {} : { mergedAt: pull.merged_at }),
      number: pull.number,
      title: pull.title,
    });
  }

  return Promise.all(
    [...byNumber.values()].map((pull) =>
      enrichSourcePullRequestStackEvidence(repository, pull)
    )
  );
};

/**
 * Adds trusted stack evidence to a merged changeset source PR.
 *
 * Evidence comes from either a Graphite merge-queue comment or GitHub stacked-PR
 * membership, and in both cases also requires required CI to have passed.
 * Graphite proves CI on the merge (or last head) SHA, as before, and is checked
 * first so its evidence string is unchanged for PRs that carry both. GitHub
 * stack evidence checks the PR's own head SHA first, because a squash-merged
 * stack lands a new `main` commit whose CI is usually still pending when the
 * release PR is labeled, then falls back to the merge SHA.
 *
 * @example
 * ```ts
 * const enriched = await enrichSourcePullRequestStackEvidence(
 *   'outfitter-dev/trails',
 *   sourcePullRequest
 * );
 * enriched.trustedStackEvidence; // 'GitHub stack #12 and required CI passed on abc1234'
 * ```
 */
export const enrichSourcePullRequestStackEvidence = async (
  repository: string,
  pull: ReleasePolicySourcePullRequest,
  readJson: ReleasePolicyGitHubJsonReader = githubJson
): Promise<ReleasePolicySourcePullRequest> => {
  if (!pull.hasChangeset || pull.number <= 0 || hasSourceStackEvidence(pull)) {
    return pull;
  }

  if (!pull.mergedAt) {
    return pull;
  }

  try {
    const source = await readTrustedMergeSource(repository, pull, readJson);
    if (!source) {
      return pull;
    }

    for (const proofSha of source.proofShas) {
      const ciState = await readCiState(repository, proofSha, readJson);
      if (ciState === 'passed') {
        return {
          ...pull,
          trustedStackEvidence: `${source.label} and required CI passed on ${proofSha.slice(0, 7)}`,
        };
      }
    }
    return pull;
  } catch {
    // Optional trust enrichment must fail closed into publish:manual, not abort release labeling.
    return pull;
  }
};

interface TrustedMergeSource {
  readonly label: string;
  /** SHAs whose required CI may prove the source, in the order to try them. */
  readonly proofShas: readonly string[];
}

const readTrustedMergeSource = async (
  repository: string,
  pull: ReleasePolicySourcePullRequest,
  readJson: ReleasePolicyGitHubJsonReader
): Promise<TrustedMergeSource | undefined> => {
  const mergeProofSha = pull.mergeCommitSha ?? pull.commitShas.at(-1);
  const comments = await readJson<ReleasePolicyGitHubComment[]>(
    repository,
    `/issues/${pull.number}/comments`
  );
  if (comments.some(isGraphiteMergeQueueComment)) {
    return {
      label: 'Graphite merge queue',
      proofShas: mergeProofSha ? [mergeProofSha] : [],
    };
  }

  const stackedPull = await readJson<ReleasePolicyGitHubStackedPullRequest>(
    repository,
    `/pulls/${pull.number}`,
    githubStacksApiVersion
  );
  if (!stackedPull.merged_at) {
    return undefined;
  }
  const stackNumber = gitHubStackNumber(stackedPull);
  if (stackNumber === undefined) {
    return undefined;
  }
  const headSha = stackedPull.head?.sha;
  return {
    label: `GitHub stack #${stackNumber}`,
    proofShas: [
      ...new Set(
        [headSha, mergeProofSha].filter(
          (sha): sha is string => typeof sha === 'string' && sha.length > 0
        )
      ),
    ],
  };
};

/**
 * Returns the GitHub stack number for a stacked pull request resource, or
 * `undefined` when the PR is standalone or the `stack` shape is unrecognized.
 *
 * @example
 * ```ts
 * gitHubStackNumber({ stack: { number: 12 } }); // 12
 * gitHubStackNumber({ stack: null }); // undefined
 * gitHubStackNumber({}); // undefined
 * ```
 */
export const gitHubStackNumber = (
  pull: ReleasePolicyGitHubStackedPullRequest
): number | undefined => {
  const { stack } = pull;
  if (typeof stack !== 'object' || stack === null) {
    return undefined;
  }
  const { number } = stack as { readonly number?: unknown };
  return typeof number === 'number' && Number.isInteger(number) && number > 0
    ? number
    : undefined;
};

export const isGraphiteMergeQueueComment = (
  comment: ReleasePolicyGitHubComment
): boolean => {
  const login = comment.user?.login ?? comment.author?.login;
  if (login !== 'graphite-app[bot]' && login !== 'graphite-app') {
    return false;
  }
  return /\bMerged by the\s+\[?Graphite merge queue\b/u.test(
    comment.body ?? ''
  );
};

const readCiProof = async (
  repository: string,
  sha: string,
  releasePullRequest: ReleasePolicyPullRequest | undefined
): Promise<ReleasePolicyCiProof> => {
  if (process.env['TRAILS_RELEASE_POLICY_ASSUME_CI_PASSED'] === '1') {
    return {
      passed: true,
      source: 'assumed',
      summary: 'Assumed CI proof',
    };
  }

  const [shaTreeSha, releasePullRequestHeadTreeSha] = await Promise.all([
    readCommitTreeSha(repository, sha),
    releasePullRequest?.headSha
      ? readCommitTreeSha(repository, releasePullRequest.headSha)
      : undefined,
  ]);
  const target = selectReleasePolicyCiProofTarget({
    releasePullRequest,
    releasePullRequestHeadTreeSha,
    sha,
    shaTreeSha,
  });
  const attempts = Number.parseInt(
    process.env['TRAILS_RELEASE_POLICY_CI_ATTEMPTS'] ?? '1',
    10
  );
  const waitMs = Number.parseInt(
    process.env['TRAILS_RELEASE_POLICY_CI_WAIT_MS'] ?? '0',
    10
  );

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const state = await readCiState(repository, target.sha);
    if (state === 'passed') {
      return {
        passed: true,
        source: target.source,
        summary: target.summary,
      };
    }
    if (state === 'failed') {
      return {
        passed: false,
        source: target.source,
        summary: target.summary,
      };
    }
    if (attempt < attempts && waitMs > 0) {
      console.error(
        `trails: waiting for ${target.summary.toLowerCase()} (${attempt}/${attempts})`
      );
      await Bun.sleep(waitMs);
    }
  }

  return {
    passed: false,
    source: target.source,
    summary: target.summary,
  };
};

const readCommitTreeSha = async (
  repository: string,
  sha: string
): Promise<string | undefined> => {
  try {
    const response = await githubJson<GitHubCommitResponse>(
      repository,
      `/commits/${sha}`
    );
    return response.commit.tree?.sha;
  } catch {
    return undefined;
  }
};

const readCiState = async (
  repository: string,
  sha: string,
  readJson: ReleasePolicyGitHubJsonReader = githubJson
): Promise<'failed' | 'passed' | 'pending'> => {
  const response = await readJson<GitHubCheckRunsResponse>(
    repository,
    `/commits/${sha}/check-runs?per_page=100`
  );
  return ciStateFromCheckRuns(response.check_runs);
};

export const ciStateFromCheckRuns = (
  runs: readonly ReleasePolicyCheckRun[]
): 'failed' | 'passed' | 'pending' => {
  const requiredNames = [
    'Build',
    'Lint & Format',
    'Dead Code',
    'Typecheck',
    'Test',
    'Governance',
  ] as const;
  const relevantRuns = runs
    .filter((run) => run.check_suite?.app?.slug === 'github-actions')
    .filter((run) =>
      requiredNames.includes(run.name as (typeof requiredNames)[number])
    );

  for (const name of requiredNames) {
    const namedRuns = relevantRuns.filter((run) => run.name === name);
    if (namedRuns.length === 0) {
      return 'pending';
    }
    if (
      namedRuns.some(
        (run) => run.status === 'completed' && run.conclusion !== 'success'
      )
    ) {
      return 'failed';
    }
    if (
      !namedRuns.some(
        (run) => run.status === 'completed' && run.conclusion === 'success'
      )
    ) {
      return 'pending';
    }
  }
  return 'passed';
};

const readPolicyInput = async (): Promise<ReleasePolicyInput> => {
  const version = await readTrailsPackageVersion();
  const distTag = await distTagForVersion(version);
  const repository =
    process.env['GITHUB_REPOSITORY'] ??
    (await runText([
      'gh',
      'repo',
      'view',
      '--json',
      'nameWithOwner',
      '--jq',
      '.nameWithOwner',
    ]));
  const ref =
    process.env['GITHUB_REF'] ??
    `refs/heads/${await runText(['git', 'branch', '--show-current'])}`;
  const sha =
    process.env['GITHUB_SHA'] ?? (await runText(['git', 'rev-parse', 'HEAD']));
  const previousVersion = await readPreviousVersion();
  const registryPackages = await readRegistryPackages(distTag);
  const [releasePullRequest, commit, changedFiles] = await Promise.all([
    readReleasePullRequest(repository, sha, { previousVersion, ref, version }),
    readCommitInfo(),
    readChangedFiles(),
  ]);
  const sourcePullRequests = previousVersion
    ? await readSourcePullRequests(repository, previousVersion)
    : undefined;

  // Keep any unavailable or nonmatching replay on the existing manual path.
  const verifiedSkillsetMetadata =
    releasePullRequest?.labels.includes('publish:auto') &&
    changedFiles.some(
      ({ path, status }) => path === skillsetLedgerPath && status === 'M'
    ) &&
    sha === (await runText(['git', 'rev-parse', 'HEAD']))
      ? await verifySkillsetMetadataDiff(
          repoRoot,
          version,
          changedFiles
            .filter(
              ({ path, status }) => status === 'A' && isSkillsetReasonPath(path)
            )
            .map(({ path }) => path),
          sha
        ).catch(() => false)
      : false;

  return {
    changedFiles,
    commit,
    distTag,
    verifiedSkillsetMetadata,
    ...(previousVersion === undefined ? {} : { previousVersion }),
    ref,
    registryPackages,
    ...(releasePullRequest === undefined ? {} : { releasePullRequest }),
    repository,
    sha,
    ...(sourcePullRequests === undefined ? {} : { sourcePullRequests }),
    version,
  };
};

const commandPolicy = async (): Promise<void> => {
  let input = await readPolicyInput();
  let report = releasePolicyRequiresCiProof(input)
    ? evaluateReleasePolicy({
        ...input,
        ciProof: {
          passed: true,
          source: 'missing',
          summary: 'Deferred CI proof',
        },
      })
    : evaluateReleasePolicy(input);

  if (report.decision === 'auto') {
    input = {
      ...input,
      ciProof: await readCiProof(
        input.repository,
        input.sha,
        input.releasePullRequest
      ),
    };
    report = evaluateReleasePolicy(input);
  }

  printReport(report);
  await writeGitHubOutput({
    channel: report.channel ?? '',
    create_github_release: report.createGitHubRelease,
    decision: report.decision,
    publish: report.publish ?? '',
    release: report.release ?? '',
    should_publish: report.shouldPublish,
    tag: input.distTag,
    version: input.version,
  });
  if (report.decision === 'block') {
    throw new Error(
      `Release policy blocked publish: ${report.blockers.join('; ')}`
    );
  }
};

const commandLabelReleasePr = async (): Promise<void> => {
  const repository =
    process.env['GITHUB_REPOSITORY'] ??
    (await runText([
      'gh',
      'repo',
      'view',
      '--json',
      'nameWithOwner',
      '--jq',
      '.nameWithOwner',
    ]));
  const releasePullRequest = await readOpenReleasePullRequest(repository);

  if (!releasePullRequest) {
    console.error('trails: no open changeset-release/main pull request found');
    return;
  }

  const { currentVersion, nextVersion } = await readReleaseLabelVersions(
    repository,
    releasePullRequest
  );
  const nextDistTag = await distTagForVersion(nextVersion);
  const sourcePullRequests = await readSourcePullRequests(
    repository,
    currentVersion,
    `origin/${releasePullRequest.baseRefName}`
  );
  const labelsToAdd = labelsForReleasePullRequest({
    currentVersion,
    existingLabels: releasePullRequest.labels,
    nextDistTag,
    nextVersion,
    ...(sourcePullRequests === undefined ? {} : { sourcePullRequests }),
  });

  if (labelsToAdd.length === 0) {
    console.error(
      `trails: release PR #${releasePullRequest.number} already has release intent labels`
    );
    return;
  }

  await ensureGitHubLabels(repository);

  for (const label of labelsToAdd) {
    await runText([
      'gh',
      'issue',
      'edit',
      String(releasePullRequest.number),
      '--repo',
      repository,
      '--add-label',
      label,
    ]);
  }

  console.error(
    `trails: added ${labelsToAdd.join(', ')} to release PR #${releasePullRequest.number}`
  );
};

/**
 * Run the `policy` or `label-release-pr` command and return the exit code. The
 * first reports the publish decision and returns 1 when the release is blocked.
 * The second adds missing labels to the open release pull request.
 */
export const runReleasePolicyCli = async (
  args: readonly string[] = process.argv.slice(2)
): Promise<number> => {
  const [command = 'policy'] = args;
  try {
    if (command === 'policy') {
      await commandPolicy();
      return 0;
    }
    if (command === 'label-release-pr') {
      await commandLabelReleasePr();
      return 0;
    }
    throw new Error(`Unknown release policy command: ${command}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
};

if (import.meta.main) {
  process.exit(await runReleasePolicyCli(process.argv.slice(2)));
}
