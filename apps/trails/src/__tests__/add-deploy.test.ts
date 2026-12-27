import { describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { Result, ValidationError } from '@ontrails/core';

import { deployEngine } from '../deploy-engine.js';
import type { DeployEngine } from '../deploy-engine.js';
import { addDeploy } from '../trails/add-deploy.js';
import { deployCheckTrail } from '../trails/deploy-check.js';
import { trailsPackageVersion } from '../versions.js';
import {
  compile,
  deployAppModule,
  deployAppRoot,
  useDeployApp,
} from './deploy-app.fixture.js';
import { runTrail } from './run-trail.fixture.js';

useDeployApp();

const MANIFEST = `{
    "name": "existing",
    "scripts": {
        "test": "bun test",
        "build": "tsc"
    },
    "dependencies": {
        "@ontrails/core": "^${trailsPackageVersion}"
    },
    "devDependencies": {
        "wrangler": "^4.100.0"
    }
}
`;

const read = (path: string): string =>
  readFileSync(join(deployAppRoot(), path), 'utf8');

const write = (path: string, content: string): void =>
  writeFileSync(join(deployAppRoot(), path), content);

const has = (path: string): boolean => existsSync(join(deployAppRoot(), path));

/** An app without any deploy setup, with `extra` source after it. */
const writePlainApp = (extra = ''): void => {
  write('package.json', MANIFEST);
  write(
    'src/app.ts',
    `import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

const list = trail('note.list', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  intent: 'read',
  output: z.object({}),
});
const remove = trail('note.remove', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  intent: 'destroy',
  output: z.object({}),
  permit: { scopes: ['note:write'] },
});

export const graph = topo('existing', { list, remove });
${extra}`
  );
};

/** An engine that records its commands and does `effect` for each. */
const createEngine = (effect = () => {}, isInstalled = true) => {
  const commands: string[] = [];
  const engine: DeployEngine = {
    execute: ({ args, cwd, interactive }) => {
      expect(cwd).toBe(deployAppRoot());
      expect(interactive).toBe(false);
      commands.push(args.join(' '));
      effect();
      return Promise.resolve(Result.ok());
    },
    locate: () => (isInstalled ? 'cf' : undefined),
  };
  return { commands, engine };
};

const add = (
  engine = createEngine().engine,
  dryRun = false,
  module = deployAppModule
) =>
  runTrail(
    addDeploy,
    {
      module,
      provider: 'cloudflare',
      rootDir: deployAppRoot(),
    },
    { cwd: deployAppRoot(), dryRun, resources: { [deployEngine.id]: engine } }
  );

/** Add deploy, and fail the test when it is an error. */
const addOk = async (...args: Parameters<typeof add>) => {
  const added = await add(...args);
  return added.unwrap();
};

describe('an app without a provider config', () => {
  test('gets the files, packages and overlays, and then compiles', async () => {
    writePlainApp();
    const { commands, engine } = createEngine();

    const added = await addOk(engine);

    expect(added).toMatchObject({
      created: [
        'cloudflare.config.ts',
        'src/worker.ts',
        '__tests__/worker.test.ts',
        '.gitignore',
      ],
      guidance: [],
      status: 'added',
      updated: ['package.json', 'src/app.ts'],
    });
    expect(added.nextCommands.map(({ command }) => command)).toEqual([
      'bun install',
      expect.stringContaining('trails compile'),
      'bunx cf auth login',
      expect.stringContaining('trails deploy'),
    ]);
    expect(commands).toEqual([]);
    expect(read('src/worker.ts')).toContain(
      "import { graph as app } from './app.js';"
    );

    await compile();
    const checked = await runTrail(
      deployCheckTrail,
      { module: deployAppModule, rootDir: deployAppRoot() },
      { cwd: deployAppRoot() }
    );
    expect(checked.unwrap()).toMatchObject({ provider: 'cloudflare' });
  });

  test('does not serve a trail that needs a permit', async () => {
    writePlainApp();

    await addOk();

    expect(read('src/worker.ts')).toContain("exclude: ['note.remove']");
  });

  test('keeps an explicit root in the commands that follow', async () => {
    writePlainApp();

    const added = await runTrail(
      addDeploy,
      {
        module: deployAppModule,
        provider: 'cloudflare',
        rootDir: basename(deployAppRoot()),
      },
      { cwd: dirname(deployAppRoot()) }
    );

    const commands = added.unwrap().nextCommands.map(({ command }) => command);
    expect(commands.filter((command) => command.includes('trails '))).toEqual([
      expect.stringContaining(`compile --root-dir ${deployAppRoot()} `),
      expect.stringContaining(`deploy --root-dir ${deployAppRoot()} `),
    ]);
  });

  test('keeps the order, indentation and versions of package.json', async () => {
    writePlainApp();

    await addOk();

    const source = read('package.json');
    expect(source).toContain('\n    "name": "existing"');
    expect(JSON.parse(source)).toMatchObject({
      dependencies: {
        '@ontrails/cloudflare': `^${trailsPackageVersion}`,
        '@ontrails/core': `^${trailsPackageVersion}`,
        '@ontrails/deploy': `^${trailsPackageVersion}`,
      },
      devDependencies: {
        '@ontrails/trails': `^${trailsPackageVersion}`,
        cf: expect.any(String),
        wrangler: '^4.100.0',
      },
    });
    expect(source).toMatch(
      /"test".*\n.*"build".*\n.*"deploy": "trails deploy"/
    );
  });

  test('moves a development package the Worker needs, with its range', async () => {
    writePlainApp();
    const range = `~${trailsPackageVersion}`;
    write(
      'package.json',
      JSON.stringify({
        dependencies: { '@ontrails/core': range },
        devDependencies: { '@ontrails/http': range, wrangler: '^4.100.0' },
      })
    );

    await addOk();

    const manifest = JSON.parse(read('package.json'));
    expect(manifest.dependencies['@ontrails/http']).toBe(range);
    expect(manifest.devDependencies).not.toHaveProperty('@ontrails/http');
    expect(manifest.devDependencies.wrangler).toBe('^4.100.0');
  });

  test.each(['@ontrails/core', '@ontrails/trails'])(
    'asks for an update when %s is from an older release',
    async (name) => {
      writePlainApp();
      const manifest = JSON.stringify({ dependencies: { [name]: '^0.1.0' } });
      write('package.json', manifest);

      const added = await add();

      expect(added.isErr() && added.error).toBeInstanceOf(ValidationError);
      expect(added.isErr() && added.error.message).toContain(`Update ${name}`);
      expect(read('package.json')).toBe(manifest);
      expect(has('cloudflare.config.ts')).toBe(false);
    }
  );

  test('edits the .ts file that a .js module path stands for', async () => {
    writePlainApp();

    const added = await addOk(undefined, false, './src/app.js');

    expect(added.guidance).toEqual([]);
    expect(read('src/app.ts')).toContain('trailsOverlays');
  });

  test('gives the Worker its own file when the app is src/worker.ts', async () => {
    writePlainApp();
    renameSync(
      join(deployAppRoot(), 'src/app.ts'),
      join(deployAppRoot(), 'src/worker.ts')
    );

    await addOk(undefined, false, './src/worker.ts');

    expect(read('src/cloudflare-worker.ts')).toContain("from './worker.js'");
    expect(read('cloudflare.config.ts')).toContain(
      "entrypoint: './src/cloudflare-worker.ts'"
    );
    expect(read('__tests__/worker.test.ts')).toContain(
      "'../src/cloudflare-worker.ts'"
    );
  });

  test('changes nothing the second time', async () => {
    writePlainApp();
    await addOk();
    const paths = ['package.json', 'src/app.ts', '.gitignore', 'src/worker.ts'];
    const before = paths.map(read);

    const again = await addOk();

    expect(again).toMatchObject({
      created: [],
      status: 'unchanged',
      updated: [],
    });
    expect(paths.map(read)).toEqual(before);
  });

  test('ignores secret files but not their example', async () => {
    writePlainApp();
    write('.gitignore', '.env.*\n!.env.example\n');

    await addOk();

    // A Git hook sets variables that would point these commands at this repo.
    const env = { HOME: deployAppRoot(), PATH: process.env['PATH'] };
    const cwd = deployAppRoot();
    Bun.spawnSync(['git', 'init', '-q'], { cwd, env });
    const { stdout } = Bun.spawnSync(
      ['git', 'check-ignore', '--no-index', '.env', '.env.example'],
      { cwd, env }
    );
    expect(stdout.toString()).toBe('.env\n');
  });

  test('keeps files, scripts and overlays it cannot replace', async () => {
    writePlainApp(
      'const overlays = () => [];\nexport const trailsOverlays = overlays();\n'
    );
    write(
      'package.json',
      '{ "name": "existing", "scripts": { "deploy": "x" } }'
    );
    write('src/worker.ts', '// mine\n');

    const added = await addOk();

    expect(read('src/worker.ts')).toBe('// mine\n');
    expect(read('package.json')).toContain('"deploy": "x"');
    expect(added.updated).toEqual(['package.json']);
    expect(added.guidance).toEqual([
      expect.stringContaining('src/worker.ts was kept'),
      expect.stringContaining('already has a `deploy` script'),
      expect.stringContaining('src/app.ts has a `trailsOverlays`'),
    ]);
  });

  test('writes nothing in a dry run', async () => {
    writePlainApp();
    const before = read('src/app.ts');

    const planned = await addOk(undefined, true);

    expect(planned.status).toBe('planned');
    expect(planned.created).toContain('cloudflare.config.ts');
    expect(has('cloudflare.config.ts')).toBe(false);
    expect(read('package.json')).toBe(MANIFEST);
    expect(read('src/app.ts')).toBe(before);
  });

  test('is refused without a package.json', async () => {
    writePlainApp();
    const engine = createEngine();
    await Bun.file(join(deployAppRoot(), 'package.json')).delete();

    const added = await add(engine.engine);

    expect(added.isErr() && added.error.message).toContain('no package.json');
    expect(has('cloudflare.config.ts')).toBe(false);
  });
});

test('leaves an existing provider config and its entry alone', async () => {
  writePlainApp();
  write('cloudflare.config.ts', '// mine\n');
  write('wrangler.jsonc', '{}');
  const { commands, engine } = createEngine();

  const added = await addOk(engine);

  expect(commands).toEqual([]);
  expect(added.created).toEqual(['.gitignore']);
  expect(read('cloudflare.config.ts')).toBe('// mine\n');
  expect(has('src/worker.ts')).toBe(false);
  expect(added.guidance).toEqual([expect.stringContaining('fromTrailsLock')]);
});

test('has nothing to add about a config that reads the lock', async () => {
  writePlainApp();
  await addOk();

  const again = await addOk();

  expect(again.status).toBe('unchanged');
  expect(again.guidance).toEqual([]);
});

describe('a Wrangler project', () => {
  test('is converted first, and keeps what the conversion wrote', async () => {
    writePlainApp();
    write('wrangler.jsonc', '{}');
    const { commands, engine } = createEngine(() => {
      write('cloudflare.config.ts', '// converted\n');
      write('package.json', MANIFEST.replace('"tsc"', '"cf build"'));
    });

    const added = await addOk(engine);

    expect(commands).toEqual(['migrate --force']);
    expect(added).toMatchObject({
      migratedFrom: 'wrangler.jsonc',
      status: 'added',
    });
    expect(read('cloudflare.config.ts')).toBe('// converted\n');
    expect(read('package.json')).toContain('"build": "cf build"');
    expect(added.guidance).toEqual([
      expect.stringContaining('fromTrailsLock'),
      expect.stringContaining('wrangler.jsonc was left in place'),
    ]);
  });

  test('is handed back untouched when cf is not installed', async () => {
    writePlainApp();
    write('wrangler.toml', 'name = "a"\n');
    const { commands, engine } = createEngine(undefined, false);

    const added = await addOk(engine);

    expect(commands).toEqual([]);
    expect(added.status).toBe('handoff');
    expect(added.nextCommands.map(({ command }) => command)).toEqual([
      expect.stringContaining('bun add --dev'),
      expect.stringMatching(
        /^bunx @ontrails\/trails@\S+ add deploy cloudflare/
      ),
    ]);
    expect(read('package.json')).toBe(MANIFEST);
  });

  test('is an error when the conversion wrote no config', async () => {
    writePlainApp();
    write('wrangler.json', '{}');

    const added = await add();

    expect(added.isErr() && added.error.message).toContain(
      'without writing cloudflare.config.ts'
    );
    expect(read('package.json')).toBe(MANIFEST);
  });
});

test.each([
  ['a new setup', false, false, ['compile', 'deploy']],
  ['a new setup with a shared CLI', false, true, ['compile', 'deploy']],
  ['a handed-off conversion', true, false, ['add deploy cloudflare']],
] as const)(
  'after %s, names the workspace app and runs where the CLI is installed',
  async (_name, hasWrangler, hasSharedCli, expected) => {
    writePlainApp();
    const appRoot = join(deployAppRoot(), 'apps/existing');
    mkdirSync(appRoot, { recursive: true });
    // A repository of its own keeps this workspace apart from the Trails one.
    Bun.spawnSync({ cmd: ['git', 'init', '--quiet', deployAppRoot()] });
    for (const path of ['src', 'package.json']) {
      renameSync(join(deployAppRoot(), path), join(appRoot, path));
    }
    write(
      'trails.config.json',
      JSON.stringify({
        workspace: { apps: { existing: { root: 'apps/existing' } } },
      })
    );
    write(
      'package.json',
      JSON.stringify({
        devDependencies: hasSharedCli ? { '@ontrails/trails': '*' } : {},
        name: 'workspace',
      })
    );
    if (hasWrangler) {
      write('apps/existing/wrangler.toml', 'name = "a"\n');
    }

    const added = await runTrail(
      addDeploy,
      { provider: 'cloudflare' },
      {
        cwd: appRoot,
        resources: { [deployEngine.id]: createEngine(undefined, false).engine },
      }
    );

    const commands = added
      .unwrap()
      .nextCommands.filter(({ command }) => command.includes('--app'));
    const root = hasSharedCli ? '' : `--root-dir ${deployAppRoot()} `;
    expect(commands).toMatchObject(
      expected.map((command) => ({
        command: expect.stringContaining(`${command} ${root}--app existing `),
        cwd: hasSharedCli ? deployAppRoot() : appRoot,
      }))
    );
  }
);
