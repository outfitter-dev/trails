/**
 * `deploy.check` trail -- What a deploy provider can and cannot run, checked
 * against the app's lock and the provider's last build.
 */

import { existsSync, statSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';

import {
  deriveSafePath,
  NotFoundError,
  Result,
  trail,
  ValidationError,
} from '@ontrails/core';
import { deployFindingSchema, resolveDeployProvider } from '@ontrails/deploy';
import type { DeployFinding, DeployOutputReader } from '@ontrails/deploy';
import { z } from 'zod';

import { withFreshAppLease } from './operator-context.js';
import {
  assertConfiguredAppBinding,
  resolveOperatorAppModuleContext,
  resolveOperatorProjectContext,
} from './project-context.js';
import { validateCurrentTopo } from './topo-read-support.js';

const deployCheckInputSchema = z.object({
  app: z.string().optional().describe('Configured workspace app ID'),
  module: z.string().optional().describe('Path to the app module'),
  profile: z
    .string()
    .optional()
    .describe('Deploy profile the build must be for, such as staging'),
  provider: z
    .string()
    .optional()
    .describe('Deploy provider to check, when the app has several'),
  rootDir: z.string().optional().describe('Workspace root directory'),
});

const deployCheckOutputSchema = z.object({
  build: z.discriminatedUnion('status', [
    z.object({
      profile: z.string().optional(),
      status: z.literal('verified'),
    }),
    z.object({ status: z.literal('absent') }),
  ]),
  findings: z.array(deployFindingSchema),
  formatted: z.string(),
  lockHash: z.string(),
  passed: z.boolean(),
  provider: z.string(),
});

type DeployCheckInput = z.output<typeof deployCheckInputSchema>;
type DeployCheckOutput = z.output<typeof deployCheckOutputSchema>;

/** Reads build output below the app root, and nothing outside it. */
const createOutputReader = (rootDir: string): DeployOutputReader => {
  const resolveBelowRoot = (path: string): string => {
    const safePath = deriveSafePath(rootDir, path);
    if (safePath.isErr()) {
      throw safePath.error;
    }
    return safePath.value;
  };
  return {
    isFile: (path) => {
      const file = resolveBelowRoot(path);
      return Promise.resolve(existsSync(file) && statSync(file).isFile());
    },
    list: async (path) => {
      const directory = resolveBelowRoot(path);
      // `statSync` throws when a parent is a file, but `existsSync` says no.
      const isDirectory =
        existsSync(directory) && statSync(directory).isDirectory();
      return isDirectory ? await readdir(directory) : [];
    },
    read: async (path) => {
      const file = resolveBelowRoot(path);
      return existsSync(file) ? await readFile(file, 'utf8') : undefined;
    },
  };
};

const formatFindings = (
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

const formatDeployCheck = ({
  build,
  findings,
  passed,
  provider,
}: Omit<DeployCheckOutput, 'formatted'>): string => {
  const profile =
    build.status === 'verified' && build.profile !== undefined
      ? ` for ${build.profile}`
      : '';
  return [
    `## Deploy Check: ${provider}`,
    '',
    `Result: ${passed ? 'PASS' : 'FAIL'}`,
    'Lock: matches the app',
    build.status === 'absent'
      ? 'Build: not checked, because there is no build output yet'
      : `Build: checked${profile}`,
    ...formatFindings(
      'Fix before you deploy',
      findings.filter(({ severity }) => severity === 'error')
    ),
    ...formatFindings(
      'Good to know',
      findings.filter(({ severity }) => severity === 'info')
    ),
  ].join('\n');
};

const checkDeploy = async (
  input: DeployCheckInput,
  cwd: string | undefined
): Promise<Result<DeployCheckOutput, Error>> => {
  const project = await resolveOperatorProjectContext(input, { cwd });
  if (project.isErr()) {
    return project;
  }
  if (project.value.selectedExtent === 'workspace') {
    return Result.err(
      new ValidationError(
        `A deploy check covers one app. Pass --app with one of: ${project.value.apps.map(({ id }) => id).join(', ')}.`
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
    const verified = await provider.verifyOutput({
      ...facts,
      output: createOutputReader(rootDir),
      profile: input.profile,
    });
    if (verified.isErr()) {
      return verified;
    }
    const verification = verified.value;
    if (verification.status === 'absent' && input.profile !== undefined) {
      return Result.err(
        new NotFoundError(
          `There is no build output to check for profile "${input.profile}". Build the app first, or leave out the profile to check without a build.`
        )
      );
    }
    const findings = [
      ...checked.value,
      ...(verification.status === 'verified' ? verification.findings : []),
    ];
    const report = {
      build:
        verification.status === 'verified'
          ? { profile: verification.profile, status: verification.status }
          : verification,
      findings,
      lockHash: lock.value.committedHash,
      passed: findings.every(({ severity }) => severity !== 'error'),
      provider: provider.id,
    };
    return Result.ok({ ...report, formatted: formatDeployCheck(report) });
  });
};

export const deployCheckTrail = trail('deploy.check', {
  description:
    'Check that a deploy provider can run the app, without deploying',
  implementation: async (input, ctx) => {
    try {
      return await checkDeploy(input, ctx.cwd);
    } catch (error) {
      return Result.err(
        error instanceof Error
          ? error
          : new ValidationError(`Unable to check the deploy: ${String(error)}`)
      );
    }
  },
  input: deployCheckInputSchema,
  intent: 'read',
  output: deployCheckOutputSchema,
  permit: 'public',
});
