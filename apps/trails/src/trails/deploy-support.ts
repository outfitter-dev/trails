/** What `deploy` and `deploy.check` share: app selection, checks and output. */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { deriveSafePath, Result, ValidationError } from '@ontrails/core';
import { resolveDeployProvider } from '@ontrails/deploy';
import type {
  DeployFinding,
  DeployOutputReader,
  DeployProvider,
  DeployProviderEngine,
  DeployVerification,
} from '@ontrails/deploy';
import { z } from 'zod';

import { findPackageWorkspaceRoot } from '../package-workspace.js';
import { withFreshAppLease } from './operator-context.js';
import {
  assertConfiguredAppBinding,
  resolveOperatorAppModuleContext,
  resolveOperatorProjectContext,
} from './project-context.js';
import { validateCurrentTopo } from './topo-read-support.js';

/** Fields every deploy command takes. */
export const deployInputSchema = z.object({
  app: z.string().optional().describe('Configured workspace app ID'),
  module: z.string().optional().describe('Path to the app module'),
  profile: z.string().optional().describe('Deploy profile, such as staging'),
  provider: z
    .string()
    .optional()
    .describe('Deploy provider, when the app has several'),
  rootDir: z.string().optional().describe('Workspace root directory'),
});

export type DeployInput = z.output<typeof deployInputSchema>;

/** One command to run next, and why. */
export const nextCommandSchema = z.object({
  command: z.string(),
  reason: z.string(),
});

export type NextCommand = z.output<typeof nextCommandSchema>;

/** Quote a value for a POSIX shell, but only when it needs it. */
export const quote = (value: string): string =>
  /^[\w./@:=^-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;

export const formatCommand = (
  { bin }: DeployProviderEngine,
  args: readonly string[]
): string => [bin, ...args.map(quote)].join(' ');

export const formatFlag = (
  flag: string,
  value: string | undefined
): string[] => (value === undefined ? [] : [`--${flag} ${quote(value)}`]);

const resolveBelow = (rootDir: string, path: string): string => {
  const safePath = deriveSafePath(rootDir, path);
  if (safePath.isErr()) {
    throw safePath.error;
  }
  return safePath.value;
};

/**
 * Identify one write of a file. The change time moves on every write, even when
 * a cache restores the old modification time.
 */
const readFileStamp = (path: string): string | undefined => {
  const stats = statSync(path, { bigint: true, throwIfNoEntry: false });
  return stats === undefined ? undefined : `${stats.ino}:${stats.ctimeNs}`;
};

/** Identify the writes of every file below a directory. */
const readDirectoryStamp = (directory: string): string => {
  if (!existsSync(directory)) {
    return '';
  }
  const paths = readdirSync(directory, { encoding: 'utf8', recursive: true });
  return paths
    .toSorted()
    .map((path) => `${path}:${readFileStamp(join(directory, path))}`)
    .join('\n');
};

/** Reads build output below the app root, and nothing outside it. */
const createOutputReader = (rootDir: string): DeployOutputReader => ({
  isFile: (path) => {
    const file = resolveBelow(rootDir, path);
    return Promise.resolve(existsSync(file) && statSync(file).isFile());
  },
  list: async (path) => {
    const directory = resolveBelow(rootDir, path);
    // `statSync` throws when a parent is a file, but `existsSync` says no.
    const isDirectory =
      existsSync(directory) && statSync(directory).isDirectory();
    return isDirectory ? await readdir(directory) : [];
  },
  read: async (path) => {
    const file = resolveBelow(rootDir, path);
    return existsSync(file) ? await readFile(file, 'utf8') : undefined;
  },
});

export const formatDeployFindings = (
  title: string,
  findings: readonly DeployFinding[]
): readonly string[] =>
  findings.length === 0
    ? []
    : [
        '',
        `### ${title}`,
        ...findings.map(({ code, message }) => `- ${message} (${code})`),
      ];

export const isBlockingFinding = ({ severity }: DeployFinding): boolean =>
  severity === 'error';

/** An app whose lock is fresh, with the provider that will run it. */
export interface DeployCandidate {
  readonly appRoot: string;
  /** What the provider says about the facts, before any build. */
  readonly findings: readonly DeployFinding[];
  readonly lockHash: string;
  readonly provider: DeployProvider;
  /** A value that changes each time a build writes its output. */
  readonly readBuildStamp: () => string | undefined;
  /** A value that changes with any write to what the build ships. */
  readonly readOutputStamp: () => string;
  /** Compare the provider's build output with the lock. */
  readonly verifyOutput: () => Promise<Result<DeployVerification, Error>>;
  /** Directories whose installed tools the app uses, nearest first. */
  readonly toolRoots: readonly string[];
}

/**
 * Load one app, stop when its lock is stale, and check its facts against the
 * selected provider. The app stays loaded while `consume` runs.
 */
export const withDeployCandidate = async <T>(
  input: DeployInput,
  cwd: string | undefined,
  consume: (candidate: DeployCandidate) => Promise<Result<T, Error>>
): Promise<Result<T, Error>> => {
  const project = await resolveOperatorProjectContext(input, { cwd });
  if (project.isErr()) {
    return project;
  }
  if (project.value.selectedExtent === 'workspace') {
    return Result.err(
      new ValidationError(
        `A deploy covers one app. Pass --app with one of: ${project.value.apps.map(({ id }) => id).join(', ')}.`
      )
    );
  }
  const selected = resolveOperatorAppModuleContext(project.value);
  if (selected.isErr()) {
    return selected;
  }
  const context = selected.value;
  const { modulePath, rootDir } = context.app;
  return withFreshAppLease(modulePath, rootDir, async (lease) => {
    const binding = assertConfiguredAppBinding(context, lease.app.name);
    if (binding.isErr()) {
      return binding;
    }
    const lock = await validateCurrentTopo(lease.app, {
      overlays: lease.overlays,
      rootDir,
    });
    if (lock.isErr()) {
      return lock;
    }
    const resolved = resolveDeployProvider(
      lease.app,
      lease.overlays ?? [],
      input.provider
    );
    if (resolved.isErr()) {
      return resolved;
    }
    const { provider, ...facts } = resolved.value;
    const checked = provider.checkFacts(facts);
    if (checked.isErr()) {
      return checked;
    }
    return await consume({
      appRoot: rootDir,
      findings: checked.value,
      lockHash: lock.value.committedHash,
      provider,
      readBuildStamp: () =>
        readFileStamp(resolveBelow(rootDir, provider.engine.outputFile)),
      readOutputStamp: () =>
        readDirectoryStamp(
          resolveBelow(rootDir, provider.engine.outputDirectory)
        ),
      toolRoots: [
        rootDir,
        findPackageWorkspaceRoot(rootDir) ?? context.projectRoot,
      ],
      verifyOutput: () =>
        provider.verifyOutput({
          ...facts,
          output: createOutputReader(rootDir),
          profile: input.profile,
        }),
    });
  });
};
