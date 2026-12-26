/**
 * `deploy` trail -- Ship one app through its deploy provider's own tool.
 *
 * Order matters: a stale lock or an unsupported fact stops before the build,
 * and only output that this build wrote and that passed the check is shipped.
 */

import {
  ConflictError,
  InternalError,
  NotFoundError,
  Result,
  trail,
  ValidationError,
} from '@ontrails/core';
import { deployFindingSchema } from '@ontrails/deploy';
import type { TrailContext } from '@ontrails/core';
import type { DeployFinding, DeployProviderEngine } from '@ontrails/deploy';
import { z } from 'zod';

import { deployEngine } from '../deploy-engine.js';
import type { DeployEngine } from '../deploy-engine.js';
import {
  deployInputSchema,
  formatDeployFindings,
  isBlockingFinding,
  withDeployCandidate,
} from './deploy-support.js';
import type { DeployCandidate, DeployInput } from './deploy-support.js';

const deployTrailInputSchema = deployInputSchema.extend({
  profile: deployInputSchema.shape.profile.refine(
    // It becomes a command argument, so it can never look like a flag.
    (profile) => profile === undefined || /^[^-]/.test(profile),
    'A profile cannot be empty or start with a dash'
  ),
});

const nextCommandSchema = z.object({
  command: z.string(),
  reason: z.string(),
});

const deployOutputSchema = z.object({
  findings: z.array(deployFindingSchema),
  formatted: z.string(),
  lockHash: z.string(),
  nextCommands: z.array(nextCommandSchema),
  profile: z.string().optional(),
  provider: z.string(),
  status: z
    .enum(['deployed', 'handoff', 'planned'])
    .describe(
      'deployed: shipped. planned: a dry run, nothing ran. handoff: not deployed, because the provider tool is not installed'
    ),
});

type DeployOutput = z.output<typeof deployOutputSchema>;
type NextCommand = z.output<typeof nextCommandSchema>;

const HEADLINES = {
  deployed: 'Result: DEPLOYED',
  handoff: 'Result: NOT DEPLOYED. The provider tool is not installed.',
  planned: 'Result: DRY RUN. Nothing was built or deployed.',
} as const satisfies Record<DeployOutput['status'], string>;

const NEXT_TITLES = {
  deployed: 'Next',
  handoff: 'Run these to deploy',
  planned: 'A real deploy runs',
} as const satisfies Record<DeployOutput['status'], string>;

const formatDeploy = ({
  findings,
  nextCommands,
  profile,
  provider,
  status,
}: Omit<DeployOutput, 'formatted'>): string =>
  [
    `## Deploy: ${provider}${profile === undefined ? '' : ` (${profile})`}`,
    '',
    HEADLINES[status],
    ...(nextCommands.length === 0
      ? []
      : [
          '',
          `### ${NEXT_TITLES[status]}`,
          ...nextCommands.map(
            ({ command, reason }) => `- \`${command}\`: ${reason}`
          ),
        ]),
    ...formatDeployFindings('Good to know', findings),
  ].join('\n');

/** Quote a value for a POSIX shell, but only when it needs it. */
const quote = (value: string): string =>
  /^[\w./@:=^-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;

const formatCommand = (
  { bin }: DeployProviderEngine,
  args: readonly string[]
): string => [bin, ...args.map(quote)].join(' ');

const planCommands = (
  engine: DeployProviderEngine,
  profile: string | undefined
): NextCommand[] => [
  {
    command: formatCommand(engine, engine.build(profile)),
    reason: 'Build the app, then check the build against trails.lock',
  },
  {
    command: formatCommand(engine, engine.deploy(profile)),
    reason: 'Ship the build that passed the check',
  },
];

const formatFlag = (flag: string, value: string | undefined): string[] =>
  value === undefined ? [] : [`--${flag} ${quote(value)}`];

/** The steps left when the provider's tool is missing. */
const handOffCommands = (
  { appRoot, provider: { engine, id } }: DeployCandidate,
  input: DeployInput,
  cwd: string
): NextCommand[] => {
  const inApp = appRoot === cwd ? [] : [`--cwd ${quote(appRoot)}`];
  return [
    {
      command: ['bun add --dev', ...inApp, engine.installSpec].join(' '),
      reason: `Install ${engine.bin} in the app`,
    },
    {
      command: ['bunx', ...inApp, formatCommand(engine, engine.signIn)].join(
        ' '
      ),
      reason: 'Sign in, or supply credentials through the environment in CI',
    },
    {
      command: [
        'trails deploy',
        ...formatFlag('root-dir', input.rootDir),
        ...formatFlag('app', input.app),
        ...formatFlag('module', input.module),
        ...formatFlag('provider', id),
        ...formatFlag('profile', input.profile),
      ].join(' '),
      reason: 'Deploy again, with the same --permit',
    },
  ];
};

/** Stop with every blocking finding, so one run shows all there is to fix. */
const refuseBlocked = (
  findings: readonly DeployFinding[],
  summary: string
): Result<void, ValidationError> => {
  const blocking = findings.filter(isBlockingFinding);
  return blocking.length === 0
    ? Result.ok()
    : Result.err(
        new ValidationError(
          `${summary}\n${blocking.map(({ message }) => `- ${message}`).join('\n')}`,
          { context: { findings: blocking } }
        )
      );
};

const verifyBuild = async (
  candidate: DeployCandidate,
  previousStamp: string | undefined,
  builtStamp: string | undefined
): Promise<Result<void, Error>> => {
  const { outputFile } = candidate.provider.engine;
  if (previousStamp !== undefined && builtStamp === previousStamp) {
    return Result.err(
      new ConflictError(
        `The build finished but left ${outputFile} as it was, so the output is from an earlier build. Nothing was deployed. Remove that output, or fix the build so it writes it, and deploy again.`,
        { context: { outputFile } }
      )
    );
  }
  const verified = await candidate.verifyOutput();
  if (verified.isErr()) {
    return verified;
  }
  return verified.value.status === 'absent'
    ? Result.err(
        new NotFoundError(
          `The ${candidate.provider.id} build finished without writing any build output. Nothing was deployed.`
        )
      )
    : refuseBlocked(
        verified.value.findings,
        'The build lost something the app needs. Nothing was deployed.'
      );
};

type DeployCall = Pick<TrailContext, 'abortSignal' | 'cwd' | 'dryRun'>;

const deployCandidate = async (
  candidate: DeployCandidate,
  input: DeployInput,
  engine: DeployEngine,
  { abortSignal, cwd = process.cwd(), dryRun }: DeployCall
): Promise<Result<DeployOutput, Error>> => {
  const { appRoot, findings, lockHash, provider, toolRoots } = candidate;
  const { profile } = input;
  const report = (
    status: DeployOutput['status'],
    nextCommands: NextCommand[]
  ): Result<DeployOutput, Error> => {
    const value = {
      findings: [...findings],
      lockHash,
      nextCommands,
      ...(profile === undefined ? {} : { profile }),
      provider: provider.id,
      status,
    };
    return Result.ok({ ...value, formatted: formatDeploy(value) });
  };

  const supported = refuseBlocked(
    findings,
    `The app cannot run on ${provider.id} as it is. Nothing was built or deployed.`
  );
  if (supported.isErr()) {
    return supported;
  }
  if (dryRun === true) {
    return report('planned', planCommands(provider.engine, profile));
  }
  const program = engine.locate(provider.engine.bin, toolRoots);
  if (program === undefined) {
    return report('handoff', handOffCommands(candidate, input, cwd));
  }
  const previousStamp = candidate.readBuildStamp();
  const built = await engine.execute({
    abortSignal,
    args: provider.engine.build(profile),
    cwd: appRoot,
    program,
  });
  if (built.isErr()) {
    return built;
  }
  const outputStamp = candidate.readOutputStamp();
  const verified = await verifyBuild(
    candidate,
    previousStamp,
    candidate.readBuildStamp()
  );
  if (verified.isErr()) {
    return verified;
  }
  // The provider reads the output again from a fixed place, so make sure it is
  // still the one that passed.
  if (candidate.readOutputStamp() !== outputStamp) {
    return Result.err(
      new ConflictError(
        `Another build changed ${provider.engine.outputDirectory} during the check. Nothing was deployed. Let that build finish, then deploy again.`,
        { context: { outputDirectory: provider.engine.outputDirectory } }
      )
    );
  }
  const deployed = await engine.execute({
    abortSignal,
    args: provider.engine.deploy(profile),
    cwd: appRoot,
    program,
  });
  return deployed.isErr() ? deployed : report('deployed', []);
};

export const deployTrail = trail('deploy', {
  description: "Check, build and ship an app with its deploy provider's tool",
  dryRun: true,
  implementation: async (input, ctx) => {
    const engine = deployEngine.from(ctx);
    try {
      return await withDeployCandidate(input, ctx.cwd, (candidate) =>
        deployCandidate(candidate, input, engine, ctx)
      );
    } catch (error) {
      return Result.err(
        error instanceof Error
          ? error
          : new InternalError(`Unable to deploy: ${String(error)}`)
      );
    }
  },
  input: deployTrailInputSchema,
  intent: 'write',
  output: deployOutputSchema,
  permit: { scopes: ['deploy:write'] },
  resources: [deployEngine],
});
