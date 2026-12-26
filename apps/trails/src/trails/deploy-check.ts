/**
 * `deploy.check` trail -- What a deploy provider can and cannot run, checked
 * against the app's lock and the provider's last build.
 */

import { NotFoundError, Result, trail, ValidationError } from '@ontrails/core';
import { deployFindingSchema } from '@ontrails/deploy';
import { z } from 'zod';

import {
  deployInputSchema,
  formatDeployFindings,
  isBlockingFinding,
  withDeployCandidate,
} from './deploy-support.js';
import type { DeployInput } from './deploy-support.js';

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

type DeployCheckOutput = z.output<typeof deployCheckOutputSchema>;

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
    ...formatDeployFindings(
      'Fix before you deploy',
      findings.filter(isBlockingFinding)
    ),
    ...formatDeployFindings(
      'Good to know',
      findings.filter(({ severity }) => severity === 'info')
    ),
  ].join('\n');
};

const checkDeploy = (
  input: DeployInput,
  cwd: string | undefined
): Promise<Result<DeployCheckOutput, Error>> =>
  withDeployCandidate(input, cwd, async (candidate) => {
    const verified = await candidate.verifyOutput();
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
      ...candidate.findings,
      ...(verification.status === 'verified' ? verification.findings : []),
    ];
    const report = {
      build:
        verification.status === 'verified'
          ? { profile: verification.profile, status: verification.status }
          : verification,
      findings,
      lockHash: candidate.lockHash,
      passed: !findings.some(isBlockingFinding),
      provider: candidate.provider.id,
    };
    return Result.ok({ ...report, formatted: formatDeployCheck(report) });
  });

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
  input: deployInputSchema,
  intent: 'read',
  output: deployCheckOutputSchema,
  permit: 'public',
});
