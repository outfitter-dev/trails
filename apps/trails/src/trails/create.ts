/**
 * `create` trail -- Create a new Trails project.
 *
 * Composes create.scaffold, add.surface, and add.verify sub-trails
 * via ctx.compose.
 */

import { realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { InternalError, Result, trail } from '@ontrails/core';
import type { TrailContext } from '@ontrails/core';
import { z } from 'zod';

import { projectFiles } from '../project-files.js';
import type { ProjectFiles } from '../project-files.js';
import {
  plannedProjectOperationSchema,
  PROJECT_NAME_MESSAGE,
  PROJECT_NAME_PATTERN,
  projectPathExists,
} from '../project-writes.js';
import type { PlannedProjectOperation } from '../project-writes.js';
import { resolveSurfaceEntryFile } from './add-surface.js';
import { resolveVerifyHookDir } from './add-verify.js';
import {
  deployScaffoldProviders,
  deriveDeployCommands,
  deriveDeployGuidance,
} from './create-deploy.js';
import type { DeployScaffoldProvider } from './create-deploy.js';
import { writeScaffold } from './create-scaffold.js';
import { formatPermitFlag, nextCommandSchema } from './next-commands.js';
import type { NextCommand } from './next-commands.js';
import { findSurroundingApp } from './project-context.js';
import type { SurroundingApp } from './project-context.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Starter = 'empty' | 'entity' | 'hello';
type Surface = 'cli' | 'http' | 'mcp' | 'tui';

interface CreateInput {
  readonly deploy?: DeployScaffoldProvider | undefined;
  readonly dir?: string | undefined;
  readonly name: string;
  readonly starter: Starter;
  readonly surfaces: readonly Surface[];
  readonly verify: boolean;
  readonly workspace: boolean;
}

interface ScaffoldRequest {
  readonly deploy?: DeployScaffoldProvider | undefined;
  readonly dir?: string | undefined;
  readonly name: string;
  readonly starter: Starter;
  readonly verify: boolean;
  readonly workspace: boolean;
}

interface VerifyRequest {
  readonly dir: string;
  readonly name: string;
}

interface ScaffoldedProject {
  readonly appDir: string;
  readonly appRoot: string;
  readonly created: string[];
  readonly dir: string;
  readonly layout: 'standalone' | 'workspace';
  readonly name: string;
  readonly plannedOperations: PlannedProjectOperation[];
}

interface CreateResult {
  readonly appDir: string;
  readonly created: string[];
  readonly dir: string;
  readonly dryRun: boolean;
  readonly guidance: string[];
  readonly layout: 'standalone' | 'workspace';
  readonly name: string;
  readonly nextCommands: NextCommand[];
  readonly plannedOperations: PlannedProjectOperation[];
}

interface SurfaceResult {
  readonly created: string | null;
  readonly dependency: string;
}

type TrailContextWithCompose = TrailContext & {
  readonly compose: NonNullable<TrailContext['compose']>;
};

const hasCompose = (ctx: TrailContext): ctx is TrailContextWithCompose =>
  Boolean(ctx.compose);

const buildScaffoldInput = (input: ScaffoldRequest) => ({
  ...(input.deploy === undefined ? {} : { deploy: input.deploy }),
  ...(input.dir === undefined ? {} : { dir: input.dir }),
  name: input.name,
  starter: input.starter,
  verify: input.verify,
  workspace: input.workspace,
});

const buildSurfaceInput = (dir: string, surface: string) => ({
  dir,
  surface,
});

const collectSurfaceFiles = async (
  surfaces: readonly string[],
  addSurface: (surface: string) => Promise<Result<SurfaceResult, Error>>
): Promise<Result<string[], Error>> => {
  const created: string[] = [];

  for (const surface of surfaces) {
    const result = await addSurface(surface);
    if (result.isErr()) {
      return result;
    }
    if (result.value.created !== null) {
      created.push(result.value.created);
    }
  }

  return Result.ok(created);
};

const collectVerifyFiles = async (
  shouldVerify: boolean,
  addVerify: () => Promise<Result<{ created: string[] }, Error>>
): Promise<Result<string[], Error>> => {
  if (!shouldVerify) {
    return Result.ok([]);
  }

  const result = await addVerify();
  return result.isErr()
    ? Result.err(result.error)
    : Result.ok(result.value.created);
};

const collectCreatedFiles = (
  scaffolded: readonly string[],
  surfaces: readonly string[],
  verify: readonly string[],
  readme: string | null
): string[] =>
  readme === null
    ? [...scaffolded, ...surfaces, ...verify]
    : [...scaffolded, ...surfaces, ...verify, readme];

const projectRelativeAppPath = (appRoot: string, path: string): string =>
  appRoot === '.' ? path : `${appRoot}/${path}`;

const projectRelativeVerifyPath = (
  scaffolded: ScaffoldedProject,
  hookDir: string,
  path: string
): string => {
  if (path !== 'lefthook.yml') {
    return projectRelativeAppPath(scaffolded.appRoot, path);
  }
  // Keep reports relative when canonical hook ownership spans a filesystem
  // alias such as macOS's /var -> /private/var mapping.
  try {
    return (
      relative(
        realpathSync(scaffolded.dir),
        join(realpathSync(hookDir), path)
      ) || path
    );
  } catch {
    return relative(scaffolded.dir, join(hookDir, path)) || path;
  }
};

type ResolvedSurfaceEntryFiles = ReadonlyMap<Surface, string>;

const resolveSurfaceEntryFiles = (
  files: ProjectFiles,
  appDir: string,
  surfaces: readonly Surface[]
): Result<ResolvedSurfaceEntryFiles, Error> => {
  const entries = new Map<Surface, string>();
  for (const surface of surfaces) {
    const entryFile = resolveSurfaceEntryFile(files, appDir, surface);
    if (entryFile.isErr()) {
      return entryFile;
    }
    entries.set(surface, entryFile.value);
  }
  return Result.ok(entries);
};

const collectCreateOperations = (
  scaffolded: ScaffoldedProject,
  input: CreateInput,
  surfaceEntryFiles: ResolvedSurfaceEntryFiles,
  hookDir: string
): Result<PlannedProjectOperation[], Error> => {
  const surfacePaths = [...surfaceEntryFiles.values()].map((entryFile) =>
    projectRelativeAppPath(scaffolded.appRoot, entryFile)
  );

  const preserveExistingPaths = [
    ...surfacePaths,
    ...(input.verify
      ? [
          projectRelativeAppPath(
            scaffolded.appRoot,
            '__tests__/examples.test.ts'
          ),
        ]
      : []),
    'README.md',
  ];
  const additions: PlannedProjectOperation[] = [];
  for (const path of preserveExistingPaths) {
    const exists = projectPathExists(scaffolded.dir, path);
    if (exists.isErr()) {
      return exists;
    }
    if (!exists.value) {
      additions.push({ kind: 'write', path });
    }
  }
  if (input.verify) {
    const hookExists = projectPathExists(hookDir, 'lefthook.yml');
    if (hookExists.isErr()) {
      return hookExists;
    }
    if (!hookExists.value) {
      additions.push({
        kind: 'write',
        path: projectRelativeVerifyPath(scaffolded, hookDir, 'lefthook.yml'),
      });
    }
  }
  additions.push(
    ...(input.surfaces.length === 0
      ? []
      : [
          {
            kind: 'write' as const,
            path: projectRelativeAppPath(scaffolded.appRoot, 'package.json'),
          },
        ]),
    ...(input.verify
      ? [
          {
            kind: 'write' as const,
            path: projectRelativeAppPath(scaffolded.appRoot, 'package.json'),
          },
        ]
      : [])
  );
  const unique = new Map<string, PlannedProjectOperation>();
  for (const operation of [...scaffolded.plannedOperations, ...additions]) {
    const key =
      operation.kind === 'rename'
        ? `${operation.kind}:${operation.from}:${operation.to}`
        : `${operation.kind}:${operation.path}`;
    unique.set(key, operation);
  }
  return Result.ok([...unique.values()]);
};

type CommandInput = Pick<CreateInput, 'deploy' | 'name' | 'workspace'>;

const deriveCompileCommand = ({ name, workspace }: CommandInput): string =>
  workspace
    ? `bunx trails compile --app ${name} ${formatPermitFlag('topo:write')}`
    : `bun run compile ${formatPermitFlag('topo:write')}`;

const deriveNextCommands = (
  input: CommandInput,
  directory: string,
  appDirectory: string
): NextCommand[] => {
  const base = [
    {
      command: 'bun install',
      cwd: directory,
      needsPerson: false,
      reason: 'Install the packages',
    },
    {
      command: deriveCompileCommand(input),
      cwd: directory,
      needsPerson: false,
      reason: 'Write trails.lock',
    },
  ];
  if (input.deploy === undefined) {
    return base;
  }
  const [signIn, deploy] = deriveDeployCommands({
    ...input,
    provider: input.deploy,
  });
  return [
    ...base,
    {
      command: signIn,
      cwd: appDirectory,
      needsPerson: true,
      reason: 'Sign in, or supply credentials through the environment in CI',
    },
    {
      command: deploy,
      cwd: directory,
      needsPerson: true,
      reason: 'Build, check and ship the app',
    },
  ];
};

const createBaseGuidance = (input: CreateInput): string[] =>
  input.workspace
    ? [
        `Install dependencies, then run \`${deriveCompileCommand(input)}\` from the workspace root to derive apps/${input.name}/trails.lock.`,
        'The workspace view derives from the literal workspace.apps catalog and app-owned locks; no root aggregate lock is created.',
        'Disposable cache and observed state stay in the global per-user Trails cache and state homes.',
      ]
    : [
        `Install dependencies, then run \`${deriveCompileCommand(input)}\` from the app root to derive trails.lock.`,
        'Disposable cache and observed state stay in the global per-user Trails cache and state homes.',
      ];

const surroundingAppGuidance = (
  directory: string,
  surrounding: SurroundingApp | undefined
): string[] =>
  surrounding === undefined
    ? []
    : [
        `This project sits inside the app "${surrounding.id}" of the workspace at ${surrounding.workspaceRoot}. Trails commands run from ${directory} act on this project. To act on the surrounding app from there, add \`--app ${surrounding.id}\`.`,
      ];

const createGuidance = (
  files: ProjectFiles,
  input: CreateInput,
  location: readonly string[],
  scaffolded: ScaffoldedProject
): Result<string[], Error> => {
  const base = [...location, ...createBaseGuidance(input)];
  if (input.deploy === undefined) {
    return Result.ok(base);
  }
  const changes = files.open(scaffolded.dir);
  if (changes.isErr()) {
    return changes;
  }
  const appFile = projectRelativeAppPath(scaffolded.appRoot, 'src/app.ts');
  const appSource = changes.value.read(appFile);
  if (appSource.isErr()) {
    return appSource;
  }
  const gitignore = changes.value.read('.gitignore');
  if (gitignore.isErr()) {
    return gitignore;
  }
  return Result.ok([
    ...base,
    ...deriveDeployGuidance({
      appFile: { content: appSource.value ?? '', path: appFile },
      gitignore: gitignore.value ?? '',
      name: input.name,
      provider: input.deploy,
      workspace: input.workspace,
    }),
  ]);
};

const surfaceReadmeDescriptions = {
  cli: 'CLI surface entry point',
  http: 'HTTP surface entry point',
  mcp: 'MCP surface entry point',
  tui: 'TUI surface entry point',
} satisfies Record<Surface, string>;

const starterReadmeLines = {
  empty:
    'Starts with an empty `src/trails/` directory for authoring from scratch.',
  entity:
    'Includes sample entity trails, a signal, and an in-memory store for exploration.',
  hello: 'Includes a `hello` trail with examples for the first happy path.',
} satisfies Record<Starter, string>;

const starterOwnedFiles = {
  empty: [],
  entity: [
    'src/app.ts',
    'src/signals/entity-signals.ts',
    'src/store.ts',
    'src/trails/entity.ts',
    'src/trails/onboard.ts',
    'src/trails/search.ts',
  ],
  hello: ['src/app.ts', 'src/trails/hello.ts'],
} as const satisfies Record<Starter, readonly string[]>;

const createdStarterContract = (
  starter: Starter,
  appPrefix: string,
  createdScaffoldFiles: ReadonlySet<string>
): boolean =>
  starter !== 'empty' &&
  starterOwnedFiles[starter].every((path) =>
    createdScaffoldFiles.has(`${appPrefix}${path}`)
  );

const generateReadme = (
  input: CreateInput,
  surfaceEntryFiles: ResolvedSurfaceEntryFiles,
  createdSurfaceFiles: ReadonlySet<string>,
  createdScaffoldFiles: ReadonlySet<string>
): string => {
  const appPrefix = input.workspace ? `apps/${input.name}/` : '';
  const surfaceLines = [...surfaceEntryFiles]
    .map(
      ([surface, entryFile]) =>
        `- \`${appPrefix}${entryFile}\` - ${surfaceReadmeDescriptions[surface]}`
    )
    .join('\n');
  const verificationCommand = input.verify ? 'bun test\n' : '';
  const verificationStructure = input.verify
    ? '- `__tests__/examples.test.ts` - examples-as-tests harness\n'
    : '- Verification files were not generated for this project\n';
  const ownsStarterContract = createdStarterContract(
    input.starter,
    appPrefix,
    createdScaffoldFiles
  );
  const workspaceRunCommand =
    !input.workspace || !ownsStarterContract
      ? ''
      : `bunx trails run ${input.starter === 'hello' ? 'hello' : 'entity.list'} --app ${input.name} --permit '{"actors":[],"id":"local-dev","scopes":["trails:run"]}'\n`;
  const cliEntryFile = surfaceEntryFiles.get('cli');
  const localPermitGuidance =
    input.starter === 'entity' &&
    ownsStarterContract &&
    cliEntryFile !== undefined &&
    createdSurfaceFiles.has(cliEntryFile)
      ? `## Local Permits

Protected starter writes require an explicit scoped permit. For local exploration, run the generated CLI with the narrow starter scope:

\`\`\`bash
bun ${appPrefix}${cliEntryFile} entity add --name New --permit '{"actors":[],"id":"local-dev","scopes":["entity:write"]}'
\`\`\`

`
      : '';

  const deployGuidance =
    input.deploy === undefined
      ? ''
      : `## Deploy

\`\`\`bash
${deriveDeployCommands({ ...input, provider: input.deploy }).join('\n')}
\`\`\`

Trails wrote the ${input.deploy} files once. They are yours to edit. Run \`trails compile\` before you deploy, because bindings, triggers and secrets come from \`trails.lock\`.${input.workspace ? ` Sign in from \`apps/${input.name}\`, where the tool is installed, and deploy from the workspace root.` : ''}

`;

  const compileCommands = input.workspace
    ? `${deriveCompileCommand(input)}
bunx trails validate --app ${input.name}
${workspaceRunCommand}bunx trails warden --app ${input.name}
bunx trails wayfind --overview --app ${input.name}`
    : `${deriveCompileCommand(input)}
bun run validate
bun run warden
bun run survey
bun run guide`;
  const layoutDescription = input.workspace
    ? `This configured workspace names the \`${input.name}\` app in root \`workspace.apps\`. The app owns \`apps/${input.name}/trails.lock\`; the workspace derives its cross-app view and never creates a root aggregate lock.`
    : 'This standalone app owns its root `trails.lock`.';

  return `# ${input.name}

A Trails project. Trails is an agent-native, contract-first TypeScript framework: author a trail once with typed input, Result output, examples, intent, and meta; surface it through CLI, MCP, HTTP, or RPC.

${layoutDescription}

## Getting Started

\`\`\`bash
bun install
${compileCommands}
${verificationCommand}
\`\`\`

## Project Structure

- \`${appPrefix}src/app.ts\` - the side-effect-free topo entry
- \`${appPrefix}src/trails/\` - trail definitions
${surfaceLines}
${verificationStructure.replaceAll('`__tests__/', `\`${appPrefix}__tests__/`)}- \`${appPrefix}AGENTS.md\` - project guidance for agents working in this app

The generated app module authors deterministic scaffold provenance in the \`scaffold\` overlay. The normal compile path validates and embeds it in the app-owned lock. Disposable cache and observed state live in the global per-user cache and state homes, never in this project.

## Starter

${starterReadmeLines[input.starter]}

${localPermitGuidance}${deployGuidance}## Next Steps

- Add a trail ${input.workspace ? `from \`apps/${input.name}\` ` : ''}with \`bunx trails add trail <id> --description '<what it does>' --example-name '<first example>' --permit '{"actors":[],"id":"local-dev","scopes":["project:write"]}'\`
- Run ${input.workspace ? `\`bunx trails warden --app ${input.name}\`` : '`bun run warden`'} before review
- Read \`${appPrefix}AGENTS.md\` for Trails vocabulary and conventions
`;
};

const writeReadme = (
  files: ProjectFiles,
  input: CreateInput,
  dir: string,
  surfaceEntryFiles: ResolvedSurfaceEntryFiles,
  createdSurfaceFiles: ReadonlySet<string>,
  createdScaffoldFiles: ReadonlySet<string>
): Result<string | null, Error> => {
  const exists = projectPathExists(dir, 'README.md');
  if (exists.isErr()) {
    return exists;
  }
  if (exists.value) {
    return Result.ok(null);
  }

  const changes = files.open(dir);
  if (changes.isErr()) {
    return changes;
  }
  const staged = changes.value.create(
    'README.md',
    generateReadme(
      input,
      surfaceEntryFiles,
      createdSurfaceFiles,
      createdScaffoldFiles
    )
  );
  if (staged.isErr()) {
    return staged;
  }
  const committed = changes.value.commit();
  return committed.isErr() ? committed : Result.ok('README.md');
};

// ---------------------------------------------------------------------------
// Trail definition
// ---------------------------------------------------------------------------

export const createTrail = trail('create', {
  composes: ['create.scaffold', 'add.surface', 'add.verify'],
  description: 'Create a new Trails project',
  dryRun: true,
  fields: {
    starter: {
      options: [
        {
          hint: 'One trail, one example',
          label: 'Hello world',
          value: 'hello',
        },
        {
          hint: '7 trails, signal, store',
          label: 'Entity CRUD',
          value: 'entity',
        },
        { hint: 'Just the structure', label: 'Empty', value: 'empty' },
      ],
    },
    surfaces: {
      options: [
        { hint: 'Commander-based command line', label: 'CLI', value: 'cli' },
        {
          hint: 'Model Context Protocol for agents',
          label: 'MCP',
          value: 'mcp',
        },
        {
          hint: 'Hono-powered HTTP endpoints',
          label: 'HTTP',
          value: 'http',
        },
        {
          hint: 'Interactive terminal UI',
          label: 'TUI',
          value: 'tui',
        },
      ],
    },
  },
  implementation: async (input: CreateInput, ctx) => {
    if (!hasCompose(ctx)) {
      return Result.err(new InternalError('create trail requires ctx.compose'));
    }

    const files = projectFiles.from(ctx);
    const scaffoldInput = buildScaffoldInput(input);
    // Plan over a copy that holds the scaffold, so a surface that cannot be
    // placed in it is found before anything is written.
    const planned = files.fork();
    const scaffoldPlan = await writeScaffold(planned, scaffoldInput);
    if (scaffoldPlan.isErr()) {
      return scaffoldPlan;
    }

    let hookDir: Result<string, Error> = Result.ok(scaffoldPlan.value.appDir);
    if (input.verify) {
      hookDir = input.workspace
        ? Result.ok(scaffoldPlan.value.dir)
        : await resolveVerifyHookDir(files, scaffoldPlan.value.appDir);
    }
    if (hookDir.isErr()) {
      return hookDir;
    }

    const surfaceEntryFiles = resolveSurfaceEntryFiles(
      planned,
      scaffoldPlan.value.appDir,
      input.surfaces
    );
    if (surfaceEntryFiles.isErr()) {
      return surfaceEntryFiles;
    }

    const plannedOperations = collectCreateOperations(
      scaffoldPlan.value,
      input,
      surfaceEntryFiles.value,
      hookDir.value
    );
    if (plannedOperations.isErr()) {
      return plannedOperations;
    }

    // The scaffold itself refuses a workspace inside another one.
    const surrounding = input.workspace
      ? undefined
      : await findSurroundingApp(scaffoldPlan.value.appDir);

    const dryRun = ctx.dryRun === true;
    const scaffolded = await ctx.compose<ScaffoldedProject>(
      'create.scaffold',
      scaffoldInput
    );
    if (scaffolded.isErr()) {
      return scaffolded;
    }

    const finishCreate = async (): Promise<Result<CreateResult, Error>> => {
      const surfaceFiles = await collectSurfaceFiles(
        input.surfaces,
        (surface) =>
          ctx.compose<SurfaceResult>(
            'add.surface',
            buildSurfaceInput(scaffolded.value.appDir, surface)
          )
      );
      if (surfaceFiles.isErr()) {
        return surfaceFiles;
      }

      const verifyFiles = await collectVerifyFiles(input.verify, () =>
        ctx.compose<{ created: string[] }>('add.verify', {
          dir: dirname(scaffolded.value.appDir),
          name: basename(scaffolded.value.appDir),
        } satisfies VerifyRequest)
      );
      if (verifyFiles.isErr()) {
        return verifyFiles;
      }

      const readmeFile = writeReadme(
        files,
        input,
        scaffolded.value.dir,
        surfaceEntryFiles.value,
        new Set(surfaceFiles.value),
        new Set(scaffolded.value.created)
      );
      if (readmeFile.isErr()) {
        return readmeFile;
      }

      const guidance = createGuidance(
        files,
        input,
        surroundingAppGuidance(
          resolve(ctx.cwd ?? process.cwd(), scaffolded.value.dir),
          surrounding
        ),
        scaffolded.value
      );
      if (guidance.isErr()) {
        return guidance;
      }

      return Result.ok({
        appDir: scaffolded.value.appDir,
        created: dryRun
          ? []
          : collectCreatedFiles(
              scaffolded.value.created,
              surfaceFiles.value.map((path) =>
                projectRelativeAppPath(scaffolded.value.appRoot, path)
              ),
              verifyFiles.value.map((path) =>
                projectRelativeVerifyPath(scaffolded.value, hookDir.value, path)
              ),
              readmeFile.value
            ),
        dir: scaffolded.value.dir,
        dryRun,
        guidance: guidance.value,
        layout: scaffolded.value.layout,
        name: input.name,
        nextCommands: deriveNextCommands(
          input,
          resolve(ctx.cwd ?? process.cwd(), scaffolded.value.dir),
          resolve(ctx.cwd ?? process.cwd(), scaffolded.value.appDir)
        ),
        plannedOperations: plannedOperations.value,
      });
    };

    return finishCreate();
  },
  input: z.object({
    deploy: z
      .enum(deployScaffoldProviders)
      .optional()
      .describe('Deploy provider to set the app up for'),
    dir: z.string().optional().describe('Parent directory'),
    name: z
      .string()
      .regex(PROJECT_NAME_PATTERN, PROJECT_NAME_MESSAGE)
      .describe('Project name'),
    starter: z
      .enum(['hello', 'entity', 'empty'])
      .default('hello')
      .describe('Starter trail'),
    surfaces: z
      .array(z.enum(['cli', 'http', 'mcp', 'tui']))
      .min(1)
      .default(['cli'])
      .describe('Surfaces'),
    verify: z.boolean().default(true).describe('Include testing + warden'),
    workspace: z
      .boolean()
      .default(false)
      .describe('Create a configured workspace with one app'),
  }),
  output: z.object({
    appDir: z.string(),
    created: z.array(z.string()),
    dir: z.string(),
    dryRun: z.boolean(),
    guidance: z.array(z.string()),
    layout: z.enum(['standalone', 'workspace']),
    name: z.string(),
    nextCommands: z.array(nextCommandSchema),
    plannedOperations: z.array(plannedProjectOperationSchema),
  }),
  permit: { scopes: ['project:write'] },
  resources: [projectFiles],
});
