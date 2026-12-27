/**
 * `create.scaffold` trail -- Creates base project structure.
 *
 * Generates package.json, tsconfig, app.ts, starter trails, and scaffold provenance.
 */

import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { readTrailsProjectIdentity } from '@ontrails/config/workspace';
import { Result, trail, ValidationError } from '@ontrails/core';
import type { Result as TrailsResult } from '@ontrails/core';
import type { DeployScaffoldApp } from '@ontrails/deploy';
import { z } from 'zod';

import { projectFiles } from '../project-files.js';
import type {
  ProjectFileChanges,
  ProjectFiles,
  ProjectFilesCommit,
} from '../project-files.js';
import {
  plannedProjectOperationSchema,
  PROJECT_NAME_MESSAGE,
  PROJECT_NAME_PATTERN,
  projectPathExists,
  resolveProjectDir,
} from '../project-writes.js';
import type { PlannedProjectOperation } from '../project-writes.js';
import { parseSemver } from '../release/semver.js';
import {
  ontrailsPackageRange,
  priorScaffoldDependencyVersions,
  scaffoldDependencyVersions,
  trailsPackageVersion,
} from '../versions.js';
import { isCanonicalLintCommand } from './add-surface.js';
import {
  deployScaffoldProviders,
  deriveDeployAdditions,
  noDeployAdditions,
} from './create-deploy.js';
import type {
  DeployAdditions,
  DeployScaffoldProvider,
} from './create-deploy.js';
import {
  assertConfiguredAppBinding,
  resolveOperatorCollectionBoundary,
} from './project-context.js';
import {
  parsePackageJson,
  stringifyScaffoldPackageJson,
} from './scaffold-json.js';
import { deriveStaticSelectedTopoId } from './scaffold-topo-identity.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Starter = 'empty' | 'entity' | 'hello';
type ScaffoldLayout = 'standalone' | 'workspace';

export interface ScaffoldInput {
  readonly deploy?: DeployScaffoldProvider | undefined;
  readonly dir?: string | undefined;
  readonly name: string;
  readonly starter?: Starter | undefined;
  readonly verify?: boolean | undefined;
  readonly workspace?: boolean | undefined;
}

interface ScaffoldResult {
  readonly appDir: string;
  readonly appRoot: string;
  readonly created: string[];
  readonly dir: string;
  readonly layout: ScaffoldLayout;
  readonly name: string;
  readonly plannedOperations: PlannedProjectOperation[];
}

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const frameworkCommandScripts = {
  add: 'trails add',
  compile: 'trails compile',
  completions: 'trails completions',
  deprecate: 'trails deprecate',
  diff: 'trails diff',
  doctor: 'trails doctor',
  guide: 'trails guide',
  revise: 'trails revise',
  run: 'trails run',
  survey: 'trails survey',
  topo: 'trails topo',
  validate: 'trails validate',
  warden: 'trails warden',
} as const satisfies Record<string, string>;

// ---------------------------------------------------------------------------
// Content generators
// ---------------------------------------------------------------------------

const generateAppPackageJson = (
  name: string,
  deploy: DeployAdditions
): string => {
  const deps: Record<string, string> = {
    ...deploy.dependencies,
    '@ontrails/core': ontrailsPackageRange,
    zod: scaffoldDependencyVersions.zod,
  };

  const pkg: Record<string, unknown> = {
    dependencies: Object.fromEntries(
      Object.entries(deps).toSorted(([a], [b]) => a.localeCompare(b))
    ),
    devDependencies: Object.fromEntries(
      Object.entries({
        ...deploy.devDependencies,
        '@ontrails/trails': ontrailsPackageRange,
        '@types/bun': scaffoldDependencyVersions.bunTypes,
        '@types/node': scaffoldDependencyVersions.nodeTypes,
        oxfmt: scaffoldDependencyVersions.oxfmt,
        oxlint: scaffoldDependencyVersions.oxlint,
        typescript: scaffoldDependencyVersions.typescript,
        ultracite: scaffoldDependencyVersions.ultracite,
      }).toSorted(([a], [b]) => a.localeCompare(b))
    ),
    name,
    scripts: Object.fromEntries(
      Object.entries({
        build: 'tsc -b',
        'format:check': 'bunx ultracite check .',
        'format:fix': 'bunx ultracite fix .',
        lint: 'oxlint ./src ./bin',
        test: 'bun test',
        typecheck: 'tsc --noEmit',
        ...frameworkCommandScripts,
        ...deploy.scripts,
      }).toSorted(([a], [b]) => a.localeCompare(b))
    ),
    type: 'module',
    version: '0.1.0',
  };

  return stringifyScaffoldPackageJson(pkg);
};

/**
 * Decide what to do with a scaffold-owned value that differs from the current
 * one. Return the value to write, or `undefined` to refuse it as the author's
 * own change.
 */
type ScaffoldValueReconciler = (
  existing: string,
  required: string
) => string | undefined;

const mergeScaffoldOwnedMap = (
  existing: unknown,
  required: Readonly<Record<string, string>>,
  field: string,
  {
    contract = 'generated app contract',
    reconcilerFor,
  }: {
    readonly contract?: string;
    readonly reconcilerFor?: (
      key: string
    ) => ScaffoldValueReconciler | undefined;
  } = {}
): Record<string, unknown> => {
  if (existing !== undefined && !isPlainRecord(existing)) {
    throw new TypeError(`${field} must be an object when present`);
  }

  const entries = existing ?? {};
  const reconciled: Record<string, string> = {};
  for (const [key, value] of Object.entries(required)) {
    const existingValue = entries[key];
    if (existingValue === undefined || existingValue === value) {
      continue;
    }
    const next =
      typeof existingValue === 'string'
        ? reconcilerFor?.(key)?.(existingValue, value)
        : undefined;
    if (next === undefined) {
      throw new TypeError(
        `${field}.${key} must remain ${JSON.stringify(value)} for the ${contract}`
      );
    }
    reconciled[key] = next;
  }

  return { ...required, ...entries, ...reconciled };
};

/**
 * Earlier scaffold generations pinned narrower lint entry scopes. Keep those
 * generated commands so a rerun preserves the established layout instead of
 * hard-conflicting. Surface entry roots stay owned by the surface resolver,
 * which still rejects a requested surface the preserved scope excludes.
 */
const keepGeneratedLintCommand: ScaffoldValueReconciler = (existing) =>
  isCanonicalLintCommand(existing) ? existing : undefined;

/**
 * Every release makes an earlier project's exact `@ontrails/*` pin differ from
 * the current one, so upgrade a plain semver value. The rerun writes
 * current-version files beside it, and a stale pin would not match them.
 * Anything else, such as `workspace:*`, a caret range, a dist-tag or a URL, is
 * the author's own.
 */
const upgradeOntrailsPin: ScaffoldValueReconciler = (existing, required) =>
  required === ontrailsPackageRange && parseSemver(existing) !== undefined
    ? required
    : undefined;

/** The scaffold version each third-party package takes. */
const scaffoldVersionKeys: Readonly<
  Record<string, keyof typeof scaffoldDependencyVersions>
> = {
  '@types/bun': 'bunTypes',
  '@types/node': 'nodeTypes',
  oxfmt: 'oxfmt',
  oxlint: 'oxlint',
  typescript: 'typescript',
  ultracite: 'ultracite',
  zod: 'zod',
};

/** Upgrade a third-party version only when an earlier scaffold wrote it. */
const dependencyReconcilerFor = (
  packageName: string
): ScaffoldValueReconciler | undefined => {
  if (packageName.startsWith('@ontrails/')) {
    return upgradeOntrailsPin;
  }
  const versionKey = scaffoldVersionKeys[packageName];
  return versionKey === undefined
    ? undefined
    : (existing, required) =>
        priorScaffoldDependencyVersions[versionKey]?.includes(existing)
          ? required
          : undefined;
};

const scriptReconcilerFor = (
  script: string
): ScaffoldValueReconciler | undefined =>
  script === 'lint' ? keepGeneratedLintCommand : undefined;

const mergeAppPackageJson = (
  source: string,
  name: string,
  deploy: DeployAdditions
): Record<string, unknown> => {
  const parsed: unknown = parsePackageJson(source);
  if (!isPlainRecord(parsed)) {
    throw new TypeError('the app manifest root value must be an object');
  }

  const generated = JSON.parse(generateAppPackageJson(name, deploy)) as Record<
    string,
    unknown
  >;
  const existingType = parsed['type'];
  if (existingType !== undefined && existingType !== generated['type']) {
    throw new TypeError(
      `type must remain ${JSON.stringify(generated['type'])} for the generated app contract`
    );
  }

  return {
    ...generated,
    ...parsed,
    dependencies: mergeScaffoldOwnedMap(
      parsed['dependencies'],
      generated['dependencies'] as Record<string, string>,
      'dependencies',
      { reconcilerFor: dependencyReconcilerFor }
    ),
    devDependencies: mergeScaffoldOwnedMap(
      parsed['devDependencies'],
      generated['devDependencies'] as Record<string, string>,
      'devDependencies',
      { reconcilerFor: dependencyReconcilerFor }
    ),
    scripts: mergeScaffoldOwnedMap(
      parsed['scripts'],
      generated['scripts'] as Record<string, string>,
      'scripts',
      { reconcilerFor: scriptReconcilerFor }
    ),
    type: generated['type'],
  };
};

const requiredWorkspaceScripts = {
  build: 'bun run --filter "*" build',
  test: 'bun run --filter "*" test',
  typecheck: 'bun run --filter "*" typecheck',
} as const;

const requiredWorkspaceDevDependencies = {
  '@ontrails/trails': ontrailsPackageRange,
} as const;

const generateWorkspacePackageJson = (name: string): string =>
  stringifyScaffoldPackageJson({
    devDependencies: requiredWorkspaceDevDependencies,
    name,
    private: true,
    scripts: requiredWorkspaceScripts,
    workspaces: ['apps/*', 'packages/*'],
  });

const generateWorkspaceConfig = (name: string): string =>
  `export default {
  workspace: {
    apps: {
      ${/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(name) ? name : `'${name}'`}: {
        root: 'apps/${name}',
      },
    },
  },
};
`;

const validateRequiredWorkspaceScripts = (
  existingScripts: Record<string, unknown> | undefined
): void => {
  for (const [script, command] of Object.entries(requiredWorkspaceScripts)) {
    const existingCommand = existingScripts?.[script];
    if (existingCommand !== undefined && existingCommand !== command) {
      throw new TypeError(
        `scripts.${script} must remain "${command}" so the root command reaches every generated app`
      );
    }
  }
};

interface PreparedScaffoldFiles {
  readonly files: Map<string, string>;
  readonly overwritePaths: ReadonlySet<string>;
}

const nearestExistingDirectory = (path: string): string => {
  let current = resolve(path);
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) {
      return current;
    }
    current = parent;
  }
  return current;
};

const canonicalScaffoldPath = (path: string): string => {
  const resolvedPath = resolve(path);
  const existingDirectory = nearestExistingDirectory(resolvedPath);
  return resolve(
    realpathSync.native(existingDirectory),
    relative(existingDirectory, resolvedPath)
  );
};

const mergeWorkspacePackageJson = (source: string): Record<string, unknown> => {
  const parsed: unknown = parsePackageJson(source);
  if (!isPlainRecord(parsed)) {
    throw new TypeError('the root value must be an object');
  }
  const existingScripts = parsed['scripts'];
  if (existingScripts !== undefined && !isPlainRecord(existingScripts)) {
    throw new TypeError('scripts must be an object when present');
  }
  const existingWorkspaces = parsed['workspaces'];
  if (
    existingWorkspaces !== undefined &&
    (!Array.isArray(existingWorkspaces) ||
      existingWorkspaces.some((value) => typeof value !== 'string'))
  ) {
    throw new TypeError('workspaces must be an array of strings when present');
  }
  validateRequiredWorkspaceScripts(existingScripts);
  return {
    ...parsed,
    devDependencies: mergeScaffoldOwnedMap(
      parsed['devDependencies'],
      requiredWorkspaceDevDependencies,
      'devDependencies',
      {
        contract: 'generated workspace contract',
        reconcilerFor: dependencyReconcilerFor,
      }
    ),
    private: true,
    scripts: { ...requiredWorkspaceScripts, ...existingScripts },
    workspaces: [
      ...new Set([
        ...((existingWorkspaces as string[] | undefined) ?? []),
        'apps/*',
        'packages/*',
      ]),
    ],
  };
};

interface ExistingManifestReconciliation {
  readonly changes: ProjectFileChanges;
  readonly files: Map<string, string>;
  readonly merge: (source: string) => Record<string, unknown>;
  readonly message: string;
  readonly overwritePaths: Set<string>;
  readonly path: string;
  readonly projectDir: string;
  readonly reason: string;
}

const reconcileExistingManifest = ({
  changes,
  files,
  merge,
  message,
  overwritePaths,
  path,
  projectDir,
  reason,
}: ExistingManifestReconciliation): TrailsResult<void, Error> => {
  const manifestPath = join(projectDir, path);
  const manifest = changes.read(path);
  if (manifest.isErr()) {
    return manifest;
  }
  const { value: source } = manifest;
  if (source === undefined) {
    return Result.ok();
  }

  try {
    const merged = stringifyScaffoldPackageJson(merge(source));
    if (merged === source) {
      files.delete(path);
    } else {
      files.set(path, merged);
      overwritePaths.add(path);
    }
    return Result.ok();
  } catch (error) {
    return Result.err(
      new ValidationError(`${message} at ${manifestPath}.`, {
        ...(error instanceof Error ? { cause: error } : {}),
        context: { path: manifestPath, reason },
      })
    );
  }
};

const prepareWorkspaceScaffoldFiles = async (
  changes: ProjectFileChanges,
  projectDir: string,
  name: string,
  sourceFiles: Map<string, string>,
  standaloneTsconfig: string,
  deploy: DeployAdditions
): Promise<TrailsResult<PreparedScaffoldFiles, Error>> => {
  const files = new Map(sourceFiles);
  const overwritePaths = new Set<string>();

  try {
    const discoveryStart = nearestExistingDirectory(projectDir);
    const identity = await readTrailsProjectIdentity({
      boundaryDir: await resolveOperatorCollectionBoundary(discoveryStart),
      startDir: discoveryStart,
    });
    const identityMatchesTarget =
      canonicalScaffoldPath(identity.rootDir) ===
      canonicalScaffoldPath(projectDir);
    if (identity.workspace !== undefined && !identityMatchesTarget) {
      return Result.err(
        new ValidationError(
          `Cannot create a nested Trails workspace at "${projectDir}" inside the workspace owned by "${identity.rootDir}". Add the app to the existing workspace or choose a target outside it.`,
          {
            context: {
              configPath: identity.configPath,
              existingWorkspaceRoot: identity.rootDir,
              reason: 'nested-workspace-target',
              targetRoot: projectDir,
            },
          }
        )
      );
    }

    if (identity.configPath !== undefined && identityMatchesTarget) {
      const expectedRoot = `apps/${name}`;
      const expectedEntry = 'src/app.ts';
      const app = identity.apps.find((candidate) => candidate.id === name);
      if (app?.root !== expectedRoot || app.entry !== expectedEntry) {
        return Result.err(
          new ValidationError(
            `Cannot reconcile existing Trails Config with workspace app "${name}" at root "${expectedRoot}" and entry "${expectedEntry}". Update workspace.apps first or choose a different target directory.`,
            {
              context: {
                configuredAppIds: identity.apps.map(
                  (candidate) => candidate.id
                ),
                configuredEntry: app?.entry,
                configuredRoot: app?.root,
                expectedAppId: name,
                expectedEntry,
                expectedRoot,
                paths: [identity.configPath],
                reason: 'incompatible-workspace-config',
              },
            }
          )
        );
      }
      const entryFile = Bun.file(app.entryPath);
      if (await entryFile.exists()) {
        const authoredTopoId = deriveStaticSelectedTopoId(
          app.entryPath,
          await entryFile.text()
        );
        if (authoredTopoId !== undefined) {
          const binding = assertConfiguredAppBinding(
            {
              app: { id: app.id, modulePath: app.modulePath },
              projectRoot: identity.rootDir,
            },
            authoredTopoId
          );
          if (binding.isErr()) {
            return binding;
          }
        }
      }
      files.delete('trails.config.ts');
    }
  } catch (error) {
    return Result.err(
      error instanceof Error
        ? error
        : new ValidationError('Unable to read existing Trails Config.')
    );
  }

  const workspaceManifest = reconcileExistingManifest({
    changes,
    files,
    merge: mergeWorkspacePackageJson,
    message: 'Cannot reconcile the existing workspace package.json',
    overwritePaths,
    path: 'package.json',
    projectDir,
    reason: 'invalid-workspace-manifest',
  });
  if (workspaceManifest.isErr()) {
    return workspaceManifest;
  }

  const appManifestRelativePath = `apps/${name}/package.json`;
  const appManifest = reconcileExistingManifest({
    changes,
    files,
    merge: (source) => mergeAppPackageJson(source, name, deploy),
    message: 'Cannot reconcile the existing app package.json',
    overwritePaths,
    path: appManifestRelativePath,
    projectDir,
    reason: 'invalid-app-manifest',
  });
  if (appManifest.isErr()) {
    return appManifest;
  }

  const tsconfigBase = changes.read('tsconfig.base.json');
  if (tsconfigBase.isErr()) {
    return tsconfigBase;
  }
  if (tsconfigBase.value !== undefined) {
    files.set(`apps/${name}/tsconfig.json`, standaloneTsconfig);
  }

  return Result.ok({ files, overwritePaths });
};

const prepareStandaloneScaffoldFiles = (
  changes: ProjectFileChanges,
  projectDir: string,
  name: string,
  sourceFiles: Map<string, string>,
  deploy: DeployAdditions
): TrailsResult<PreparedScaffoldFiles, Error> => {
  const files = new Map(sourceFiles);
  const overwritePaths = new Set<string>();
  const appManifest = reconcileExistingManifest({
    changes,
    files,
    merge: (source) => mergeAppPackageJson(source, name, deploy),
    message: 'Cannot reconcile the existing app package.json',
    overwritePaths,
    path: 'package.json',
    projectDir,
    reason: 'invalid-app-manifest',
  });
  return appManifest.isErr()
    ? appManifest
    : Result.ok({ files, overwritePaths });
};

const TSCONFIG_CONTENT = `{
  "compilerOptions": {
    "declaration": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noUncheckedIndexedAccess": true,
    "outDir": "dist",
    "rootDir": ".",
    "skipLibCheck": true,
    "strict": true,
    "target": "ESNext",
    "verbatimModuleSyntax": true
  },
  "include": ["bin", "src"]
}
`;

const TSCONFIG_BASE_CONTENT = `{
  "compilerOptions": {
    "declaration": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "strict": true,
    "target": "ESNext",
    "verbatimModuleSyntax": true
  }
}
`;

const TSCONFIG_WORKSPACE_APP_CONTENT = `{
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "."
  },
  "extends": "../../tsconfig.base.json",
  "include": ["bin", "src"]
}
`;

const TSCONFIG_TESTS_CONTENT = `{
  "compilerOptions": {
    "noEmit": true,
    "rootDir": ".",
    "types": ["bun"]
  },
  "exclude": [],
  "extends": "./tsconfig.json",
  "include": ["src", "__tests__"]
}
`;

const AGENTS_CONTENT = `# AGENTS.md

This is a Trails project. Trails is an agent-native, contract-first TypeScript framework: author a trail once with typed input, Result output, examples, intent, and meta; surface it through CLI, MCP, HTTP, or RPC without rewriting the contract.

## Commands

Use the project scripts first:

\`\`\`bash
bun install
bun run build
bun test
bun run typecheck
bun run lint
bun run format:check
bun run warden
bun run survey
bun run guide
\`\`\`

Warden fails until the app has a \`trails.lock\`. \`README.md\` has the \`compile\` command that writes it.

## Lexicon

- \`trail\`, not action or handler
- \`implementation\`, not handler or impl
- \`topo\`, not registry or collection
- \`compose\`, not follow
- \`surface\`, not transport
- \`resource\`, not service or dependency
- \`layer\`, for cross-cutting trail wrapping

## Trail Rules

- Implementations return \`Result\`; never throw from trail logic.
- Use \`Result.ok()\` and \`Result.err()\`; branch with \`isOk()\`, \`isErr()\`, or \`match()\`.
- Keep trail logic surface-agnostic. Do not import CLI, MCP, HTTP, request, or response types into implementations.
- Public MCP or HTTP trails declare an \`output\` schema.
- Trails that compose other trails declare \`composes: [...]\` and invoke them with \`ctx.compose(...)\`.
- Trails that use infrastructure declare \`resources: [...]\` and access them through the resource helpers.
- Use \`detours\` for recovery strategies instead of inline retry logic.
- Prefer examples for happy-path coverage, and add focused tests for edge cases.
`;

const CLAUDE_CONTENT = `# CLAUDE.md

## Compatibility Shim

Keep shared project guidance in \`./AGENTS.md\`. Only Claude-specific bootstrap notes belong here.

## Agent Instructions

@AGENTS.md
`;

const GITIGNORE_CONTENT = `node_modules/
dist/
*.tsbuildinfo
trails.config.local.*
`;

const OXLINT_CONFIG_CONTENT = `import { defineConfig } from 'oxlint';
import ultracite from 'ultracite/oxlint/core';

export default defineConfig({
  extends: [ultracite],
  rules: {
    'no-warning-comments': [
      'error',
      {
        location: 'start',
        terms: ['todo:', 'fixme', 'xxx'],
      },
    ],
  },
});
`;

const OXFMTRC_CONTENT = `{
  "$schema": "./node_modules/oxfmt/configuration_schema.json",
  "tabWidth": 2,
  "useTabs": false,
  "semi": true,
  "singleQuote": true,
  "trailingComma": "es5",
  "bracketSpacing": true,
  "arrowParens": "always",
  "proseWrap": "never",
  "printWidth": 80,
  "ignorePatterns": ["**/.trails/regrade/history/**"],
}
`;

const generateHelloTrail = (): string =>
  `import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export const hello = trail('hello', {
  description: 'Say hello',
  examples: [
    {
      expected: { message: 'Hello, world!' },
      input: {},
      name: 'Default greeting',
    },
    {
      expected: { message: 'Hello, Trails!' },
      input: { name: 'Trails' },
      name: 'Named greeting',
    },
  ],
  implementation: (input) => {
    const name = input.name ?? 'world';
    return Result.ok({ message: \`Hello, \${name}!\` });
  },
  input: z
    .object({
      name: z.string().optional(),
    })
    .default({}),
  intent: 'read',
  output: z.object({
    message: z.string(),
  }),
});
`;

const generateEntityTrails = (): string =>
  `import { NotFoundError, Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { entityAdded } from '../signals/entity-signals.js';
import { entityStore } from '../store.js';

const entitySchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const show = trail('entity.show', {
  description: 'Show an entity by ID',
  examples: [
    {
      expected: { id: '1', name: 'Example' },
      input: { id: '1' },
      name: 'Show entity',
    },
  ],
  implementation: (input, ctx) => {
    const store = entityStore.from(ctx);
    const entity = store.get(input.id);
    if (!entity) {
      return Result.err(new NotFoundError(\`Entity "\${input.id}" not found\`));
    }
    return Result.ok(entity);
  },
  input: z.object({ id: z.string() }),
  intent: 'read',
  output: entitySchema,
  resources: [entityStore],
});

export const add = trail('entity.add', {
  description: 'Add a new entity',
  examples: [
    {
      expected: { id: '2', name: 'New' },
      input: { name: 'New' },
      name: 'Add entity',
    },
  ],
  fires: [entityAdded],
  implementation: async (input, ctx) => {
    const store = entityStore.from(ctx);
    const entity = { id: store.nextId(), name: input.name };
    store.add(entity);
    await ctx.fire?.(entityAdded, { entityId: entity.id, name: entity.name });
    return Result.ok(entity);
  },
  input: z.object({ name: z.string() }),
  intent: 'write',
  output: entitySchema,
  permit: { scopes: ['entity:write'] },
  resources: [entityStore],
});

export const logAdded = trail('entity.log-added', {
  description: 'Log each entity that is added',
  examples: [
    {
      expected: { logged: true },
      input: { entityId: '2', name: 'New' },
      name: 'Log an added entity',
    },
  ],
  implementation: (input, ctx) => {
    ctx.logger?.info('Entity added', input);
    return Result.ok({ logged: true });
  },
  input: entityAdded.payload,
  intent: 'read',
  on: [entityAdded],
  output: z.object({ logged: z.boolean() }),
  visibility: 'internal',
});

export const list = trail('entity.list', {
  description: 'List entities',
  examples: [
    {
      expected: { entities: [{ id: '1', name: 'Example' }] },
      input: {},
      name: 'List entities',
    },
  ],
  implementation: (_input, ctx) => {
    const store = entityStore.from(ctx);
    return Result.ok({ entities: store.list() });
  },
  input: z.object({}).default({}),
  intent: 'read',
  output: z.object({
    entities: z.array(entitySchema),
  }),
  resources: [entityStore],
});

export const remove = trail('entity.delete', {
  description: 'Delete an entity by ID',
  examples: [
    {
      expected: { deleted: true, id: '1' },
      input: { id: '1' },
      name: 'Delete entity',
    },
  ],
  implementation: (input, ctx) => {
    const store = entityStore.from(ctx);
    const deleted = store.delete(input.id);
    return Result.ok({ deleted, id: input.id });
  },
  input: z.object({ id: z.string() }),
  intent: 'destroy',
  output: z.object({
    deleted: z.boolean(),
    id: z.string(),
  }),
  permit: { scopes: ['entity:write'] },
  resources: [entityStore],
});
`;

const generateSearchTrail = (): string =>
  `import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export const search = trail('search', {
  description: 'Search entities by query',
  examples: [
    {
      expected: { results: [] },
      input: { query: 'test' },
      name: 'Search entities',
    },
  ],
  implementation: () => Result.ok({ results: [] }),
  input: z.object({ query: z.string() }),
  intent: 'read',
  output: z.object({
    results: z.array(z.object({ id: z.string(), name: z.string() })),
  }),
});
`;

const generateOnboardTrail = (): string =>
  `import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export const onboard = trail('entity.onboard', {
  composes: ['entity.add'],
  description: 'Onboard a new entity end-to-end',
  implementation: async (input, ctx) => {
    const result = await ctx.compose('entity.add', { name: input.name });
    if (result.isErr()) {
      return result;
    }
    return Result.ok({ onboarded: true });
  },
  input: z.object({ name: z.string() }),
  intent: 'write',
  output: z.object({ onboarded: z.boolean() }),
  permit: { scopes: ['entity:write'] },
});
`;

const generateEntitySignals = (): string =>
  `import { signal } from '@ontrails/core';
import { z } from 'zod';

export const entityAdded = signal('entity.added', {
  description: 'Fired when an entity is added',
  payload: z.object({
    entityId: z.string(),
    name: z.string(),
  }),
});
`;

const generateStore = (): string =>
  `import { Result, resource } from '@ontrails/core';

/** In-memory store for entities. */

export interface Entity {
  readonly id: string;
  readonly name: string;
}

export interface EntityStore {
  add(entity: Entity): void;
  delete(id: string): boolean;
  get(id: string): Entity | undefined;
  list(): Entity[];
  nextId(): string;
}

const defaultEntities: readonly Entity[] = [{ id: '1', name: 'Example' }];

export const createEntityStore = (
  seed: readonly Entity[] = defaultEntities
): EntityStore => {
  const store = new Map(seed.map((entity) => [entity.id, entity] as const));
  // Counting up keeps IDs the same on every run, so examples can state them.
  let lastId = seed.length;
  return {
    add(entity) {
      store.set(entity.id, entity);
    },
    delete(id) {
      return store.delete(id);
    },
    get(id) {
      return store.get(id);
    },
    list() {
      return [...store.values()];
    },
    nextId() {
      do {
        lastId += 1;
      } while (store.has(String(lastId)));
      return String(lastId);
    },
  };
};

export const entityStore = resource('entity.store', {
  create: () => Result.ok(createEntityStore()),
  description: 'In-memory entity store for the entity starter.',
  mock: createEntityStore,
});
`;

const starterImports: Record<
  Starter,
  { imports: string[]; modules: string[] }
> = {
  empty: { imports: [], modules: [] },
  entity: {
    imports: [
      "import * as entity from './trails/entity.js';",
      "import * as search from './trails/search.js';",
      "import * as onboard from './trails/onboard.js';",
      "import * as entitySignals from './signals/entity-signals.js';",
      "import * as store from './store.js';",
    ],
    modules: ['entity', 'search', 'onboard', 'entitySignals', 'store'],
  },
  hello: {
    imports: ["import * as hello from './trails/hello.js';"],
    modules: ['hello'],
  },
};

const renderTopoExpression = (
  appNameLiteral: string,
  modules: readonly string[]
): string => {
  if (modules.length === 0) {
    return `topo(${appNameLiteral})`;
  }

  const singleLine = `topo(${[appNameLiteral, ...modules].join(', ')})`;
  if (`export const app = ${singleLine};`.length <= 80) {
    return singleLine;
  }

  return `topo(\n  ${[appNameLiteral, ...modules].join(',\n  ')}\n)`;
};

const generateAppTs = (
  name: string,
  starter: Starter,
  deploy: DeployAdditions
): string => {
  const { imports, modules } = starterImports[starter];
  const appNameLiteral = `'${name}'`;
  const topoExpression = renderTopoExpression(appNameLiteral, modules);

  return [
    ...[{ from: '@ontrails/core', name: 'topo' }, ...deploy.overlays]
      .toSorted((left, right) => left.from.localeCompare(right.from))
      .map(
        ({ from, name: binding }) => `import { ${binding} } from '${from}';`
      ),
    "import { z } from 'zod';",
    ...imports,
    '',
    `export const app = ${topoExpression};`,
    '',
    'export const trailsOverlays = [',
    ...deploy.overlays.map((overlay) => `  ${overlay.name},`),
    '  {',
    '    derive: () => ({',
    `      scaffoldVersion: '${trailsPackageVersion}',`,
    '      schemaVersion: 1,',
    `      template: '${starter}',`,
    '    }),',
    "    namespace: 'scaffold',",
    '    schema: z.object({',
    '      scaffoldVersion: z.string(),',
    '      schemaVersion: z.literal(1),',
    "      template: z.enum(['empty', 'entity', 'hello']),",
    '    }),',
    '  },',
    '];',
    '',
  ].join('\n');
};

// ---------------------------------------------------------------------------
// File collection and writing
// ---------------------------------------------------------------------------

const starterFileGenerators: Record<Starter, () => [string, string][]> = {
  empty: () => [['src/trails/.gitkeep', '']],
  entity: () => [
    ['src/trails/entity.ts', generateEntityTrails()],
    ['src/trails/search.ts', generateSearchTrail()],
    ['src/trails/onboard.ts', generateOnboardTrail()],
    ['src/signals/entity-signals.ts', generateEntitySignals()],
    ['src/store.ts', generateStore()],
  ],
  hello: () => [['src/trails/hello.ts', generateHelloTrail()]],
};

const starterDeployFacts: Record<
  Starter,
  Pick<DeployScaffoldApp, 'probe' | 'protectedTrails'>
> = {
  empty: { probe: { path: '/', status: 404 }, protectedTrails: [] },
  entity: {
    probe: { path: '/entity/list', status: 200 },
    protectedTrails: ['entity.add', 'entity.delete', 'entity.onboard'],
  },
  hello: { probe: { path: '/hello', status: 200 }, protectedTrails: [] },
};

const collectScaffoldFiles = (
  name: string,
  starter: Starter,
  layout: ScaffoldLayout,
  deploy: DeployAdditions
): Map<string, string> => {
  const appRoot = layout === 'workspace' ? `apps/${name}` : '.';
  const appPath = (path: string): string =>
    appRoot === '.' ? path : `${appRoot}/${path}`;
  const appFiles: [string, string][] = [
    [appPath('package.json'), generateAppPackageJson(name, deploy)],
    [appPath('AGENTS.md'), AGENTS_CONTENT],
    [appPath('CLAUDE.md'), CLAUDE_CONTENT],
    [
      appPath('tsconfig.json'),
      layout === 'workspace'
        ? TSCONFIG_WORKSPACE_APP_CONTENT
        : TSCONFIG_CONTENT,
    ],
    [appPath('tsconfig.tests.json'), TSCONFIG_TESTS_CONTENT],
    [appPath('oxlint.config.ts'), OXLINT_CONFIG_CONTENT],
    [appPath('.oxfmtrc.jsonc'), OXFMTRC_CONTENT],
    [appPath('src/app.ts'), generateAppTs(name, starter, deploy)],
    ...starterFileGenerators[starter]().map(
      ([path, content]) => [appPath(path), content] as [string, string]
    ),
    ...deploy.files.map(
      ([path, content]) => [appPath(path), content] as [string, string]
    ),
  ];
  const gitignore = [
    GITIGNORE_CONTENT,
    ...deploy.gitignore.map((line) => `${line}\n`),
  ].join('');

  return new Map(
    layout === 'workspace'
      ? [
          ['package.json', generateWorkspacePackageJson(name)],
          ['trails.config.ts', generateWorkspaceConfig(name)],
          ['.gitignore', gitignore],
          ['tsconfig.base.json', TSCONFIG_BASE_CONTENT],
          ...appFiles,
        ]
      : [['.gitignore', gitignore], ...appFiles]
  );
};

/** Stage reconciled manifests first, then every file that is still missing. */
const stageScaffoldFiles = (
  changes: ProjectFileChanges,
  projectDir: string,
  { files, overwritePaths }: PreparedScaffoldFiles
): TrailsResult<void, Error> => {
  for (const [path, content] of files) {
    if (overwritePaths.has(path)) {
      const written = changes.write(path, content);
      if (written.isErr()) {
        return written;
      }
    }
  }
  for (const [path, content] of files) {
    if (overwritePaths.has(path)) {
      continue;
    }
    const exists = projectPathExists(projectDir, path);
    if (exists.isErr()) {
      return exists;
    }
    if (exists.value) {
      continue;
    }
    const created = changes.create(path, content);
    if (created.isErr()) {
      return created;
    }
  }
  return Result.ok();
};

// ---------------------------------------------------------------------------
// Trail definition
// ---------------------------------------------------------------------------

/** Write the scaffold. Give it a fork of the files to try it out first. */
export const writeScaffold = async (
  files: ProjectFiles,
  input: ScaffoldInput
): Promise<TrailsResult<ScaffoldResult, Error>> => {
  const projectDirResult = resolveProjectDir(input.dir ?? '.', input.name);
  if (projectDirResult.isErr()) {
    return projectDirResult;
  }

  const projectDir = projectDirResult.value;
  const starter = input.starter ?? 'hello';
  const layout: ScaffoldLayout = input.workspace ? 'workspace' : 'standalone';
  const appRoot = layout === 'workspace' ? `apps/${input.name}` : '.';
  const deploy =
    input.deploy === undefined
      ? noDeployAdditions
      : deriveDeployAdditions(
          input.deploy,
          {
            module: { exportName: 'app', path: 'src/app.ts' },
            name: input.name,
            ...starterDeployFacts[starter],
          },
          { tests: input.verify ?? true }
        );
  const sourceFiles = collectScaffoldFiles(input.name, starter, layout, deploy);
  const opened: TrailsResult<ProjectFileChanges, Error> =
    files.open(projectDir);
  if (opened.isErr()) {
    return opened;
  }
  const changes = opened.value;
  const prepared =
    layout === 'workspace'
      ? await prepareWorkspaceScaffoldFiles(
          changes,
          projectDir,
          input.name,
          sourceFiles,
          TSCONFIG_CONTENT,
          deploy
        )
      : prepareStandaloneScaffoldFiles(
          changes,
          projectDir,
          input.name,
          sourceFiles,
          deploy
        );
  if (prepared.isErr()) {
    return prepared;
  }
  const staged = stageScaffoldFiles(changes, projectDir, prepared.value);
  if (staged.isErr()) {
    return staged;
  }
  const committed: TrailsResult<ProjectFilesCommit, Error> = changes.commit();
  if (committed.isErr()) {
    return committed;
  }
  const plannedOperations = [...committed.value.operations];

  return Result.ok({
    appDir: resolve(projectDir, appRoot),
    appRoot,
    created: plannedOperations.flatMap((operation) =>
      operation.kind === 'write' ? [operation.path] : []
    ),
    dir: resolve(projectDir),
    layout,
    name: input.name,
    plannedOperations,
  } satisfies ScaffoldResult);
};

export const createScaffold = trail('create.scaffold', {
  description: 'Scaffold a new Trails project',
  // Stated because the only direct call is `git rev-parse`, which reads.
  dryRun: true,
  implementation: async (input, ctx) =>
    await writeScaffold(projectFiles.from(ctx), input),
  // Strict, so a caller that still passes `dryRun` is refused, not obeyed.
  input: z.strictObject({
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
    verify: z
      .boolean()
      .default(true)
      .describe('Include tests for the deploy setup'),
    workspace: z
      .boolean()
      .default(false)
      .describe('Create a configured workspace with one app'),
  }),
  intent: 'write',
  output: z.object({
    appDir: z.string(),
    appRoot: z.string(),
    created: z
      .array(z.string())
      .describe('Project-relative paths of files written'),
    dir: z.string(),
    layout: z.enum(['standalone', 'workspace']),
    name: z.string(),
    plannedOperations: z.array(plannedProjectOperationSchema),
  }),
  permit: { scopes: ['project:write'] },
  resources: [projectFiles],
  visibility: 'internal',
});
