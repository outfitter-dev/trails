/**
 * `add.verify` trail -- Add testing + warden setup to a project.
 */

import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

import { findTrailsConfigPaths } from '@ontrails/config';
import {
  InternalError,
  isPlainObject,
  Result,
  trail,
  ValidationError,
} from '@ontrails/core';
import { z } from 'zod';

import { projectFiles } from '../project-files.js';
import type {
  ProjectFileChanges,
  ProjectFiles,
  ProjectFilesCommit,
} from '../project-files.js';
import {
  PROJECT_NAME_MESSAGE,
  PROJECT_NAME_PATTERN,
  projectPathExists,
  resolveProjectDir,
} from '../project-writes.js';
import {
  ontrailsPackageRange,
  scaffoldDependencyVersions,
} from '../versions.js';
import { isInside, resolveOperatorProjectContext } from './project-context.js';
import {
  parsePackageJson,
  stringifyScaffoldPackageJson,
} from './scaffold-json.js';

// ---------------------------------------------------------------------------
// Content generators
// ---------------------------------------------------------------------------

const HOOK_FILE = 'lefthook.yml';
const TEST_FILE = '__tests__/examples.test.ts';

const generateTestFile = (): string =>
  `import { testAllEstablished } from '@ontrails/testing/established';
import { app } from '../src/app.js';

const permitScopes = [
  ...new Set(
    app
      .list()
      .flatMap((trail) =>
        trail.permit && trail.permit !== 'public' ? trail.permit.scopes : []
      )
  ),
];

testAllEstablished(app, {
  ctx: {
    permit: { actors: [], id: 'test-permit', scopes: permitScopes },
  },
});
`;

const generateLefthookYml = (): string =>
  `pre-push:
  commands:
    warden:
      run: bunx trails warden
`;

/** Add testing and warden devDependencies to package.json when present. */
const patchVerifyDeps = (pkg: Record<string, unknown>): void => {
  const devDeps = (pkg['devDependencies'] ?? {}) as Record<string, string>;
  devDeps['@ontrails/testing'] = ontrailsPackageRange;
  devDeps['@ontrails/warden'] = ontrailsPackageRange;
  devDeps['lefthook'] = scaffoldDependencyVersions.lefthook;
  pkg['devDependencies'] = Object.fromEntries(
    Object.entries(devDeps).toSorted(([a], [b]) => a.localeCompare(b))
  );
};

/** Stage package.json with verify dependencies, when the project has one. */
const stagePackageJsonForVerify = (
  changes: ProjectFileChanges,
  path: string
): Result<void, Error> => {
  const source = changes.read(path);
  if (source.isErr()) {
    return source;
  }
  if (source.value === undefined) {
    return Result.ok();
  }
  let pkg: unknown;
  try {
    pkg = parsePackageJson(source.value);
  } catch (error) {
    return Result.err(
      new ValidationError('Unable to read package.json before adding checks.', {
        cause: error instanceof Error ? error : new Error(String(error)),
      })
    );
  }
  if (!isPlainObject(pkg)) {
    return Result.err(new ValidationError('package.json must be an object.'));
  }
  patchVerifyDeps(pkg);
  return changes.write(path, stringifyScaffoldPackageJson(pkg));
};

/** Stage a file unless something already uses its path. True when staged. */
const stageMissingFile = (
  changes: ProjectFileChanges,
  rootDir: string,
  path: string,
  content: string
): Result<boolean, Error> => {
  const exists = projectPathExists(rootDir, path);
  if (exists.isErr()) {
    return exists;
  }
  if (exists.value) {
    return Result.ok(false);
  }
  const staged = changes.create(path, content);
  return staged.isErr() ? staged : Result.ok(true);
};

export const resolveCanonicalHookDir = (
  projectDir: string,
  appRoot: string,
  workspaceRoot: string
): Result<string, Error> => {
  try {
    if (realpathSync(appRoot) !== realpathSync(projectDir)) {
      return Result.ok(projectDir);
    }
    return Result.ok(realpathSync(workspaceRoot));
  } catch (error) {
    return Result.err(
      new InternalError('Failed to resolve add.verify hook ownership.', {
        cause: error instanceof Error ? error : new Error(String(error)),
        context: { appRoot, projectDir, workspaceRoot },
      })
    );
  }
};

/** The directory itself, or its closest ancestor that is on disk. */
const nearestExistingDirectory = (path: string): string => {
  let current = path;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) {
      return current;
    }
    current = parent;
  }
  return current;
};

const outsideConfiguredAppError = (
  projectDir: string,
  workspaceRoot: string
): ValidationError =>
  new ValidationError(
    `Cannot add verification files at "${projectDir}": it is inside the workspace at "${workspaceRoot}" but not inside a configured app. Choose a directory outside the workspace, or create the directory and add it to workspace.apps first.`,
    { context: { projectDir, reason: 'outside-project', workspaceRoot } }
  );

const canonicalizeProjectedProjectDir = (projectDir: string): string => {
  const missingSegments: string[] = [];
  let existingAncestor = resolve(projectDir);
  while (!existsSync(existingAncestor)) {
    const parent = dirname(existingAncestor);
    if (parent === existingAncestor) {
      return resolve(projectDir);
    }
    missingSegments.unshift(basename(existingAncestor));
    existingAncestor = parent;
  }
  return join(realpathSync(existingAncestor), ...missingSegments);
};

const hasTrailsConfigAncestor = (projectDir: string): boolean => {
  let current = resolve(projectDir);
  while (true) {
    if (findTrailsConfigPaths(current).length > 0) {
      return true;
    }
    const parent = dirname(current);
    if (parent === current) {
      return false;
    }
    current = parent;
  }
};

/**
 * The workspace root whose config is staged but not on disk yet. Only a
 * workspace scaffold stages one, and the app it adds belongs to it.
 */
const findStagedWorkspaceRoot = (
  files: ProjectFiles,
  projectDir: string
): string | undefined => {
  let current = projectDir;
  while (true) {
    const config = files
      .open(current)
      .flatMap((changes) => changes.read('trails.config.ts'));
    if (config.isOk() && config.value !== undefined) {
      return findTrailsConfigPaths(current).length > 0 ? undefined : current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
};

/** Place the hook at a Config-owned workspace root, never a package-only root. */
export const resolveVerifyHookDir = async (
  files: ProjectFiles,
  projectDir: string
): Promise<Result<string, Error>> => {
  let contextDir: string;
  try {
    contextDir = canonicalizeProjectedProjectDir(projectDir);
  } catch (error) {
    return Result.err(
      new InternalError('Failed to resolve add.verify project context.', {
        cause: error instanceof Error ? error : new Error(String(error)),
        context: { projectDir },
      })
    );
  }
  const stagedRoot = findStagedWorkspaceRoot(files, contextDir);
  if (stagedRoot !== undefined) {
    return Result.ok(stagedRoot);
  }
  if (!hasTrailsConfigAncestor(contextDir)) {
    return Result.ok(projectDir);
  }
  // `create` resolves the hook before the project directory exists.
  const context = await resolveOperatorProjectContext(
    {},
    { cwd: nearestExistingDirectory(contextDir) }
  );
  if (context.isErr()) {
    const { error } = context;
    const workspaceRoot =
      error instanceof ValidationError &&
      error.context?.['reason'] === 'outside-project'
        ? error.context['projectRoot']
        : undefined;
    return typeof workspaceRoot === 'string'
      ? Result.err(outsideConfiguredAppError(projectDir, workspaceRoot))
      : context;
  }
  const { projectRoot, selectedExtent } = context.value;
  if (selectedExtent === 'workspace' && !existsSync(contextDir)) {
    // The lookup stopped at the workspace root, which can itself be an app.
    return context.value.apps.some((app) =>
      isInside(canonicalizeProjectedProjectDir(app.rootDir), contextDir)
    )
      ? Result.ok(projectDir)
      : Result.err(outsideConfiguredAppError(projectDir, projectRoot));
  }
  // A configured app root is always on disk, so a new directory is never one.
  if (selectedExtent !== 'configured-app' || !existsSync(contextDir)) {
    return Result.ok(projectDir);
  }

  return resolveCanonicalHookDir(
    projectDir,
    context.value.app.rootDir,
    context.value.projectRoot
  );
};

// ---------------------------------------------------------------------------
// Trail definition
// ---------------------------------------------------------------------------

export const addVerify = trail('add.verify', {
  description: 'Add testing and warden verification',
  // Stated because the only direct call is `git rev-parse`, which reads.
  dryRun: true,
  implementation: async (input, ctx) => {
    const projectDirResult = resolveProjectDir(input.dir ?? '.', input.name);
    if (projectDirResult.isErr()) {
      return projectDirResult;
    }

    const projectDir = projectDirResult.value;
    const files = projectFiles.from(ctx);
    const hookDirResult = await resolveVerifyHookDir(files, projectDir);
    if (hookDirResult.isErr()) {
      return hookDirResult;
    }
    const hookDir = hookDirResult.value;
    // The hook can belong to the workspace above the project, so both are
    // staged from there and written together.
    const opened: Result<ProjectFileChanges, Error> = files.open(hookDir);
    if (opened.isErr()) {
      return opened;
    }
    const changes = opened.value;
    const projectPath = relative(
      canonicalizeProjectedProjectDir(hookDir),
      canonicalizeProjectedProjectDir(projectDir)
    );

    const testFile = stageMissingFile(
      changes,
      hookDir,
      join(projectPath, TEST_FILE),
      generateTestFile()
    );
    if (testFile.isErr()) {
      return testFile;
    }
    const packageJson = stagePackageJsonForVerify(
      changes,
      join(projectPath, 'package.json')
    );
    if (packageJson.isErr()) {
      return packageJson;
    }
    const hookFile = stageMissingFile(
      changes,
      hookDir,
      HOOK_FILE,
      generateLefthookYml()
    );
    if (hookFile.isErr()) {
      return hookFile;
    }
    const committed: Result<ProjectFilesCommit, Error> = changes.commit();
    if (committed.isErr()) {
      return committed;
    }
    return Result.ok({
      created: [
        ...(testFile.value ? [TEST_FILE] : []),
        ...(hookFile.value ? [HOOK_FILE] : []),
      ],
    });
  },
  input: z.object({
    dir: z.string().optional().describe('Parent directory'),
    name: z
      .string()
      .regex(PROJECT_NAME_PATTERN, PROJECT_NAME_MESSAGE)
      .describe('Project name'),
  }),
  output: z.object({
    created: z.array(z.string()),
  }),
  permit: { scopes: ['project:write'] },
  resources: [projectFiles],
  visibility: 'internal',
});
