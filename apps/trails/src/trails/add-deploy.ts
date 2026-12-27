/**
 * `add.deploy` trail -- Set an existing app up for a deploy provider.
 *
 * Writes what `create --deploy` writes, but only where the app has nothing yet.
 * A project made for the provider's older tool is converted by the provider's
 * own command first.
 */

import { relative, resolve, sep } from 'node:path';

import {
  InternalError,
  NotFoundError,
  Result,
  trail,
  ValidationError,
} from '@ontrails/core';
import type { Topo, TrailContext } from '@ontrails/core';
import type { DeployScaffold, DeployScaffoldMigration } from '@ontrails/deploy';
import { z } from 'zod';

import { deployEngine } from '../deploy-engine.js';
import type { DeployEngine } from '../deploy-engine.js';
import { findPackageWorkspaceRoot } from '../package-workspace.js';
import { projectFiles } from '../project-files.js';
import type { ProjectFileChanges, ProjectFiles } from '../project-files.js';
import { trailsPackageVersion } from '../versions.js';
import { stageSetup } from './add-deploy-steps.js';
import type { AddDeployApp, ConfigState } from './add-deploy-steps.js';
import type { OverlayImport } from './app-overlays-source.js';
import { deployScaffoldProviders, deployScaffolds } from './create-deploy.js';
import {
  deployInputSchema,
  formatCommand,
  formatFlag,
} from './deploy-support.js';
import { listOlderTrails, readTrailsRanges } from './installed-trails.js';
import { resolveFilesystemModulePath } from './load-app.js';
import type { FreshAppLease } from './load-app.js';
import {
  formatNextCommands,
  formatPermitFlag,
  nextCommandSchema,
  quote,
} from './next-commands.js';
import type { NextCommand } from './next-commands.js';
import { withFreshAppLease } from './operator-context.js';
import {
  assertConfiguredAppBinding,
  resolveOperatorAppModuleContext,
  resolveOperatorProjectContext,
} from './project-context.js';

const addDeployInputSchema = deployInputSchema
  .pick({ app: true, module: true, rootDir: true })
  .extend({
    provider: z.enum(deployScaffoldProviders).describe('Deploy provider'),
  });

type AddDeployInput = z.output<typeof addDeployInputSchema>;

const addDeployOutputSchema = z.object({
  created: z.array(z.string()).describe('New files, from the app root'),
  formatted: z.string(),
  guidance: z
    .array(z.string())
    .describe('What the owner still has to change by hand'),
  migratedFrom: z
    .string()
    .optional()
    .describe("The older config file the provider's tool converted"),
  nextCommands: z.array(nextCommandSchema),
  provider: z.string(),
  status: z
    .enum(['added', 'handoff', 'planned', 'unchanged'])
    .describe(
      'added: the app was changed. planned: a dry run, nothing was written. unchanged: the app already had everything. handoff: nothing was written, because the provider tool that converts the project is not installed'
    ),
  updated: z.array(z.string()).describe('Changed files, from the app root'),
});

type AddDeployOutput = z.output<typeof addDeployOutputSchema>;

const HEADLINES = {
  added: 'Result: ADDED',
  handoff: 'Result: NOT ADDED. The provider tool is not installed.',
  planned: 'Result: DRY RUN. Nothing was written.',
  unchanged: 'Result: UNCHANGED. The app already has everything Trails adds.',
} as const satisfies Record<AddDeployOutput['status'], string>;

const formatList = (title: string, lines: readonly string[]): string[] =>
  lines.length === 0
    ? []
    : ['', `### ${title}`, ...lines.map((line) => `- ${line}`)];

const formatAddDeploy = (output: Omit<AddDeployOutput, 'formatted'>): string =>
  [
    `## Add deploy: ${output.provider}`,
    '',
    HEADLINES[output.status],
    ...formatList(
      'Converted',
      output.migratedFrom ? [output.migratedFrom] : []
    ),
    ...formatList('Created', output.created),
    ...formatList('Changed', output.updated),
    ...formatList('For you to change', output.guidance),
    ...formatList('Next', formatNextCommands(output.nextCommands)),
  ].join('\n');

const report = (
  output: Omit<AddDeployOutput, 'formatted'>
): Result<AddDeployOutput, Error> =>
  Result.ok({ ...output, formatted: formatAddDeploy(output) });

// ---------------------------------------------------------------------------
// The app as it is now
// ---------------------------------------------------------------------------

const listProtectedTrails = (app: Topo): string[] =>
  app
    .list()
    .filter(
      ({ permit, visibility }) =>
        visibility !== 'internal' && permit !== undefined && permit !== 'public'
    )
    .map(({ id }) => id)
    .toSorted();

const listMissingOverlays = (
  { overlays = [] }: FreshAppLease,
  { overlay, provider }: DeployScaffold
): OverlayImport[] => {
  const present = new Set(overlays.map(({ namespace }) => namespace));
  return [
    { from: '@ontrails/deploy', name: 'deployOverlay', namespace: 'deploy' },
    { ...overlay, namespace: `deploy.${provider.id}` },
  ]
    .filter(({ namespace }) => !present.has(namespace))
    .map(({ from, name }) => ({ from, name }));
};

const toAppPath = (appRoot: string, modulePath: string): string =>
  relative(
    appRoot,
    resolveFilesystemModulePath(modulePath, appRoot)
  ).replaceAll(sep, '/');

const withAddDeployApp = async <T>(
  input: AddDeployInput,
  cwd: string | undefined,
  consume: (app: AddDeployApp) => Promise<Result<T, Error>>
): Promise<Result<T, Error>> => {
  const project = await resolveOperatorProjectContext(input, { cwd });
  if (project.isErr()) {
    return project;
  }
  if (project.value.selectedExtent === 'workspace') {
    return Result.err(
      new ValidationError(
        `Deploy setup covers one app. Pass --app with one of: ${project.value.apps.map(({ id }) => id).join(', ')}.`
      )
    );
  }
  const selected = resolveOperatorAppModuleContext(project.value);
  if (selected.isErr()) {
    return selected;
  }
  const context = selected.value;
  const { modulePath, rootDir } = context.app;
  const sharedRoot = findPackageWorkspaceRoot(rootDir) ?? context.projectRoot;
  const toolRoots = [rootDir, sharedRoot];
  const trailsRanges = readTrailsRanges(toolRoots);
  const older = listOlderTrails(trailsRanges, trailsPackageVersion);
  if (older.length > 0) {
    return Result.err(
      new ValidationError(
        `The app uses an older Trails release than this CLI (${trailsPackageVersion}), which may lack what deploy needs. Update ${older.join(' and ')}, and the other @ontrails packages with them, then add deploy again.`
      )
    );
  }
  return withFreshAppLease(modulePath, rootDir, async (lease) => {
    const binding = assertConfiguredAppBinding(context, lease.app.name);
    if (binding.isErr()) {
      return binding;
    }
    const scaffold = deployScaffolds[input.provider];
    return await consume({
      appRoot: rootDir,
      configuredAppId:
        context.selectedExtent === 'configured-app'
          ? context.app.id
          : undefined,
      explicitRoot:
        input.rootDir === undefined
          ? undefined
          : resolve(cwd ?? process.cwd(), input.rootDir),
      facts: {
        module: {
          exportName: lease.exportName,
          path: toAppPath(rootDir, modulePath),
        },
        name: lease.app.name,
        // Trails cannot know which request works here, but any app answers 404.
        probe: { path: '/trails-worker-test', status: 404 },
        protectedTrails: listProtectedTrails(lease.app),
      },
      hasCli: trailsRanges.has('@ontrails/trails'),
      missingOverlays: listMissingOverlays(lease, scaffold),
      projectRoot: context.projectRoot,
      scaffold,
      toolRoots,
      // Setup adds the CLI to the app, so only a root that asks for it has it.
      trailsRoot: readTrailsRanges([sharedRoot]).has('@ontrails/trails')
        ? context.projectRoot
        : rootDir,
    });
  });
};

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

const createTrailsCommand = (
  { configuredAppId, explicitRoot, projectRoot, trailsRoot }: AddDeployApp,
  input: AddDeployInput,
  command: string,
  scope: string,
  cli = 'trails'
): Pick<NextCommand, 'command' | 'cwd'> => ({
  command: [
    `bunx ${cli}`,
    command,
    ...formatFlag(
      'root-dir',
      explicitRoot ?? (trailsRoot === projectRoot ? undefined : projectRoot)
    ),
    ...formatFlag('app', configuredAppId),
    ...formatFlag('module', input.module),
    formatPermitFlag(scope),
  ].join(' '),
  cwd: trailsRoot,
});

const deriveNextCommands = (
  app: AddDeployApp,
  input: AddDeployInput
): NextCommand[] => {
  const { engine } = app.scaffold.provider;
  return [
    {
      command: 'bun install',
      cwd: app.appRoot,
      needsPerson: false,
      reason: 'Install the packages that were added',
    },
    {
      ...createTrailsCommand(app, input, 'compile', 'topo:write'),
      needsPerson: false,
      reason: 'Write the deploy facts to trails.lock',
    },
    {
      command: `bunx ${formatCommand(engine, engine.signIn)}`,
      cwd: app.appRoot,
      needsPerson: true,
      reason: 'Sign in, or supply credentials through the environment in CI',
    },
    {
      ...createTrailsCommand(app, input, 'deploy', 'deploy:write'),
      needsPerson: true,
      reason: 'Build, check and ship the app',
    },
  ];
};

const deriveMigrationHandOff = (
  app: AddDeployApp,
  input: AddDeployInput
): NextCommand[] => {
  const { engine } = app.scaffold.provider;
  return [
    {
      command: `bun add --dev ${quote(engine.installSpec)}`,
      cwd: app.appRoot,
      needsPerson: false,
      reason: `Install ${engine.bin}, which converts the project`,
    },
    {
      ...createTrailsCommand(
        app,
        input,
        `add deploy ${input.provider}`,
        'project:write',
        // Without a local CLI, `bunx trails` would run an unrelated package.
        app.hasCli ? 'trails' : `@ontrails/trails@${trailsPackageVersion}`
      ),
      needsPerson: false,
      reason: 'Add deploy again',
    },
  ];
};

// ---------------------------------------------------------------------------
// Trail definition
// ---------------------------------------------------------------------------

type AddDeployCall = Pick<TrailContext, 'abortSignal' | 'dryRun'>;

const readFirst = (
  changes: ProjectFileChanges,
  paths: readonly string[]
): Result<string | undefined, Error> => {
  for (const path of paths) {
    const content = changes.read(path);
    if (content.isErr()) {
      return content;
    }
    if (content.value !== undefined) {
      return Result.ok(path);
    }
  }
  return Result.ok();
};

/** What the app's own config files say about its setup. */
interface FoundConfig {
  /** The older tool's config, when it is the only one the app has. */
  readonly migrateFrom?: string | undefined;
  readonly state: ConfigState;
}

const findConfig = (
  changes: ProjectFileChanges,
  { configFile, migration }: DeployScaffold
): Result<FoundConfig, Error> =>
  readFirst(changes, [configFile]).flatMap((config) =>
    config === undefined
      ? readFirst(changes, migration?.configFiles ?? []).map(
          (migrateFrom): FoundConfig => ({
            migrateFrom,
            state: migrateFrom === undefined ? 'absent' : 'migrated',
          })
        )
      : Result.ok<FoundConfig>({ state: 'present' })
  );

const handOffMigration = (
  app: AddDeployApp,
  input: AddDeployInput,
  migration: DeployScaffoldMigration,
  migrateFrom: string
): Result<AddDeployOutput, Error> => {
  const { configFile, provider } = app.scaffold;
  const { engine } = provider;
  return report({
    created: [],
    guidance: [
      `${migrateFrom} belongs to an older tool. \`${formatCommand(engine, migration.args)}\` converts it to ${configFile}, so ${engine.bin} has to be installed first.`,
    ],
    nextCommands: deriveMigrationHandOff(app, input),
    provider: provider.id,
    status: 'handoff',
    updated: [],
  });
};

/** Open the app again after a migration, which edits package.json and more. */
const openMigrated = (
  files: ProjectFiles,
  { appRoot, scaffold: { configFile } }: AddDeployApp,
  migrateFrom: string,
  isDryRun: boolean
): Result<ProjectFileChanges, Error> =>
  files
    .open(appRoot)
    .flatMap((changes) =>
      readFirst(changes, [configFile]).flatMap((written) =>
        written === undefined && !isDryRun
          ? Result.err(
              new NotFoundError(
                `The conversion of ${migrateFrom} finished without writing ${configFile}. Nothing else was changed.`
              )
            )
          : Result.ok(changes)
      )
    );

const deriveStatus = (
  isChanged: boolean,
  isDryRun: boolean
): AddDeployOutput['status'] => {
  if (!isChanged) {
    return 'unchanged';
  }
  return isDryRun ? 'planned' : 'added';
};

/** Stage the rest of the setup, write it, and say what was done. */
const finishSetup = (
  changes: ProjectFileChanges,
  app: AddDeployApp,
  { migrateFrom, state }: FoundConfig,
  input: AddDeployInput,
  isDryRun: boolean
): Result<AddDeployOutput, Error> => {
  const setup = stageSetup(changes, app, input.provider, state);
  if (setup.isErr()) {
    return setup;
  }
  const committed = changes.commit();
  if (committed.isErr()) {
    return committed;
  }
  const { created, guidance, updated } = setup.value;
  const isMigrated = migrateFrom !== undefined;
  return report({
    created: [...created],
    guidance: [
      ...guidance,
      ...(isMigrated
        ? [
            `${migrateFrom} was left in place. Delete it once the new config deploys.`,
          ]
        : []),
    ],
    ...(isMigrated ? { migratedFrom: migrateFrom } : {}),
    nextCommands: deriveNextCommands(app, input),
    provider: app.scaffold.provider.id,
    status: deriveStatus(
      isMigrated || created.length + updated.length > 0,
      isDryRun
    ),
    updated: [...updated],
  });
};

const setUpApp = async (
  app: AddDeployApp,
  input: AddDeployInput,
  { engine, files }: { engine: DeployEngine; files: ProjectFiles },
  { abortSignal, dryRun }: AddDeployCall
): Promise<Result<AddDeployOutput, Error>> => {
  const { appRoot, scaffold, toolRoots } = app;
  const { migration, provider } = scaffold;
  const isDryRun = dryRun === true;
  const opened = files.open(appRoot);
  if (opened.isErr()) {
    return opened;
  }
  const found = findConfig(opened.value, scaffold);
  if (found.isErr()) {
    return found;
  }
  const { migrateFrom } = found.value;
  if (migrateFrom === undefined || migration === undefined) {
    return finishSetup(opened.value, app, found.value, input, isDryRun);
  }
  const program = engine.locate(provider.engine.bin, toolRoots);
  if (program === undefined) {
    return handOffMigration(app, input, migration, migrateFrom);
  }
  const migrated = await engine.execute({
    abortSignal,
    args: migration.args,
    cwd: appRoot,
    interactive: false,
    program,
  });
  if (migrated.isErr()) {
    return migrated;
  }
  const reopened = openMigrated(files, app, migrateFrom, isDryRun);
  return reopened.isErr()
    ? reopened
    : finishSetup(reopened.value, app, found.value, input, isDryRun);
};

export const addDeploy = trail('add.deploy', {
  args: ['provider'],
  description: 'Set an existing app up for a deploy provider',
  // Its resources hold every write back. Loading the app writes a private copy.
  dryRun: true,
  implementation: async (input, ctx) => {
    const engine = deployEngine.from(ctx);
    const files = projectFiles.from(ctx);
    try {
      return await withAddDeployApp(input, ctx.cwd, (app) =>
        setUpApp(app, input, { engine, files }, ctx)
      );
    } catch (error) {
      return Result.err(
        error instanceof Error
          ? error
          : new InternalError(`Unable to add deploy: ${String(error)}`)
      );
    }
  },
  input: addDeployInputSchema,
  intent: 'write',
  output: addDeployOutputSchema,
  permit: { scopes: ['project:write'] },
  resources: [deployEngine, projectFiles],
});
