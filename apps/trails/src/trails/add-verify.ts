/**
 * `add.verify` trail -- Add testing + warden setup to a project.
 */

import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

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
import { resolveOperatorProjectContext } from './project-context.js';
import { stringifyScaffoldPackageJson } from './scaffold-json.js';

// ---------------------------------------------------------------------------
// Content generators
// ---------------------------------------------------------------------------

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
  changes: ProjectFileChanges
): Result<void, Error> => {
  const source = changes.read('package.json');
  if (source.isErr()) {
    return source;
  }
  if (source.value === undefined) {
    return Result.ok();
  }
  let pkg: unknown;
  try {
    pkg = JSON.parse(source.value);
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
  return changes.write('package.json', stringifyScaffoldPackageJson(pkg));
};

/** Stage a file, unless something already uses its path. */
const stageMissingFile = (
  changes: ProjectFileChanges,
  rootDir: string,
  path: string,
  content: string
): Result<string[], Error> => {
  const exists = projectPathExists(rootDir, path);
  if (exists.isErr()) {
    return exists;
  }
  if (exists.value) {
    return Result.ok([]);
  }
  const staged = changes.create(path, content);
  return staged.isErr() ? staged : Result.ok([path]);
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

/** Place the hook at a Config-owned workspace root, never a package-only root. */
export const resolveVerifyHookDir = async (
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
  if (!hasTrailsConfigAncestor(contextDir)) {
    return Result.ok(projectDir);
  }
  const context = await resolveOperatorProjectContext({}, { cwd: contextDir });
  if (context.isErr()) {
    return context;
  }
  if (context.value.selectedExtent !== 'configured-app') {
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
    const hookDirResult = await resolveVerifyHookDir(projectDir);
    if (hookDirResult.isErr()) {
      return hookDirResult;
    }
    const hookDir = hookDirResult.value;
    const files = projectFiles.from(ctx);
    const project: Result<ProjectFileChanges, Error> = files.open(projectDir);
    if (project.isErr()) {
      return project;
    }
    const hooks: Result<ProjectFileChanges, Error> = files.open(hookDir);
    if (hooks.isErr()) {
      return hooks;
    }

    const testFile = stageMissingFile(
      project.value,
      projectDir,
      '__tests__/examples.test.ts',
      generateTestFile()
    );
    if (testFile.isErr()) {
      return testFile;
    }
    const packageJson = stagePackageJsonForVerify(project.value);
    if (packageJson.isErr()) {
      return packageJson;
    }
    const hookFile = stageMissingFile(
      hooks.value,
      hookDir,
      'lefthook.yml',
      generateLefthookYml()
    );
    if (hookFile.isErr()) {
      return hookFile;
    }

    // The hook can belong to the workspace, which is a root of its own.
    for (const changes of [project.value, hooks.value]) {
      const committed: Result<ProjectFilesCommit, Error> = changes.commit();
      if (committed.isErr()) {
        return committed;
      }
    }
    return Result.ok({ created: [...testFile.value, ...hookFile.value] });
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
