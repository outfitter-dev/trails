/**
 * Creates an app outside the monorepo with a given Trails CLI, installs it, and
 * runs the paths a new user takes first: the app's own command with a flag,
 * typecheck, tests, compile, and Warden from the app root.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { runCapture } from './run-capture.js';

const APP_NAME = 'release-smoke-app';
const NEIGHBOR_FILE = 'neighbor/scripts/run-tool.ts';
const CREATE_PERMIT = JSON.stringify({
  actors: [],
  id: 'release-smoke',
  scopes: ['project:write', 'entity:write'],
});
const COMPILE_PERMIT = JSON.stringify({
  actors: [],
  id: 'release-smoke',
  scopes: ['topo:write'],
});

/** What a generated app check ran, for the release record. */
export interface GeneratedAppProbeEvidence {
  /** Commands that ran in the generated app, in order. All of them passed. */
  readonly commands: readonly string[];
  /** Where the app's `@ontrails/*` packages came from. */
  readonly source: 'npm' | 'packed tarballs';
  /** Version of the `@ontrails/*` packages in the app. */
  readonly version: string;
}

export interface GeneratedAppProbeOptions {
  readonly env?: Readonly<Record<string, string>>;
  /** Directory to create for the app and its neighbor. */
  readonly parentDir: string;
  /** Packed packages to install in place of the registry's. */
  readonly tarballsByName?: ReadonlyMap<string, string>;
  readonly trailsBin: string;
  readonly version: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readRecord = async (path: string): Promise<Record<string, unknown>> => {
  const value: unknown = await Bun.file(path).json();
  if (!isRecord(value)) {
    throw new Error(`Expected a JSON object in ${path}`);
  }
  return value;
};

/** Read the version of the Trails CLI in a repository checkout. */
export const trailsVersion = async (repoRoot: string): Promise<string> => {
  const path = join(repoRoot, 'apps/trails/package.json');
  const { version } = await readRecord(path);
  if (typeof version !== 'string') {
    throw new TypeError(`Expected a version in ${path}`);
  }
  return version;
};

/**
 * A repository next to the app, with an import that Warden reports when it
 * governs that repository. Warden must not report it from the app. The `trails`
 * folder makes the parent look like a project root too.
 */
const writeNeighbor = async (parentDir: string): Promise<void> => {
  const files = {
    [NEIGHBOR_FILE]: "import '../tool/bin/tool.ts';\n",
    'neighbor/package.json': '{ "name": "neighbor", "private": true }\n',
    'neighbor/tool/bin/tool.ts': 'export const tool = true;\n',
    'neighbor/tool/package.json': '{ "name": "@neighbor/tool" }\n',
  };
  await mkdir(join(parentDir, 'trails'), { recursive: true });
  await mkdir(join(parentDir, 'neighbor/scripts'), { recursive: true });
  await mkdir(join(parentDir, 'neighbor/tool/bin'), { recursive: true });
  for (const [path, contents] of Object.entries(files)) {
    await writeFile(join(parentDir, path), contents);
  }
};

const assertNeighborViolates = async (
  options: GeneratedAppProbeOptions,
  appDir: string
): Promise<void> => {
  const report = await runCapture(
    ['bun', 'run', 'warden', '--root-dir', '../neighbor', '--lock', 'skip'],
    appDir,
    options.env
  ).catch(String);
  if (!report.includes(NEIGHBOR_FILE)) {
    throw new Error(
      `Warden no longer reports ${NEIGHBOR_FILE} when it governs that repository, so the neighbor check proves nothing. Update the fixture.\n${report}`
    );
  }
};

const installTarballs = async (
  appDir: string,
  tarballsByName: ReadonlyMap<string, string>
): Promise<void> => {
  const path = join(appDir, 'package.json');
  const manifest = await readRecord(path);
  const overrides = Object.fromEntries(
    [...tarballsByName].map(([name, tarball]) => [name, `file:${tarball}`])
  );
  for (const key of ['dependencies', 'devDependencies']) {
    const dependencies = manifest[key];
    if (isRecord(dependencies)) {
      for (const name of Object.keys(dependencies)) {
        dependencies[name] = overrides[name] ?? dependencies[name];
      }
    }
  }
  await writeFile(
    path,
    `${JSON.stringify({ ...manifest, overrides }, null, 2)}\n`
  );
};

/** Check that every installed `@ontrails/*` package has the expected version. */
const assertInstalledVersions = async (
  appDir: string,
  version: string
): Promise<void> => {
  const glob = new Bun.Glob('node_modules/@ontrails/*/package.json');
  let count = 0;
  for await (const path of glob.scan({ cwd: appDir, followSymlinks: true })) {
    const installed = await readRecord(join(appDir, path));
    if (installed['version'] !== version) {
      throw new Error(
        `${String(installed['name'])} is ${String(installed['version'])} in the generated app, expected ${version}`
      );
    }
    count += 1;
  }
  if (count === 0) {
    throw new Error('The generated app installed no @ontrails/* packages');
  }
};

/**
 * Create an app, install it, and run its CLI, typecheck, tests, compile and
 * Warden.
 * Throws when a step fails.
 */
export const probeGeneratedApp = async (
  options: GeneratedAppProbeOptions
): Promise<GeneratedAppProbeEvidence> => {
  const { parentDir, tarballsByName, trailsBin, version } = options;
  // Compile saves its database here, so it goes away with the app.
  const env = {
    ...options.env,
    TRAILS_STATE_HOME: join(parentDir, 'trails-state'),
  };
  const appDir = join(parentDir, APP_NAME);
  const commands: string[] = [];
  const run = async (cmd: readonly string[]): Promise<string> => {
    const output = await runCapture(cmd, appDir, env);
    commands.push(cmd.join(' '));
    return output;
  };

  await mkdir(parentDir, { recursive: true });
  await writeNeighbor(parentDir);
  await runCapture(
    [
      trailsBin,
      'create',
      APP_NAME,
      '--dir',
      parentDir,
      '--starter',
      'hello',
      '--surfaces',
      'cli',
      '--verify',
      '--permit',
      CREATE_PERMIT,
    ],
    parentDir,
    env
  );
  commands.push(`trails create ${APP_NAME} --starter hello --surfaces cli`);
  if (tarballsByName !== undefined) {
    await installTarballs(appDir, tarballsByName);
  }

  await run(['bun', 'install']);
  await assertInstalledVersions(appDir, version);

  const greeting = await run(['bun', 'bin/cli.ts', 'hello', '--name', 'Ada']);
  if (!greeting.includes('Hello, Ada!')) {
    throw new Error(
      `The generated app ignored "hello --name Ada". Output:\n${greeting}`
    );
  }
  await run(['bun', 'run', 'typecheck']);
  await run(['bun', 'test']);

  // The generated README compiles first, because Warden fails without a lock.
  await run(['bun', 'run', 'compile', '--permit', COMPILE_PERMIT]);
  const report = await run(['bun', 'run', 'warden']);
  if (report.includes('neighbor')) {
    throw new Error(
      `Warden reported a file outside the generated app:\n${report}`
    );
  }
  await assertNeighborViolates(options, appDir);

  return {
    commands,
    source: tarballsByName === undefined ? 'npm' : 'packed tarballs',
    version,
  };
};
