import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { cloudflareScaffold } from '@ontrails/cloudflare/scaffold';
import { z } from 'zod';

import { compileTrail } from '../trails/compile.js';
import { createTrail } from '../trails/create.js';
import { deployCheckTrail } from '../trails/deploy-check.js';
import { runTrail } from './run-trail.fixture.js';

const repoRoot = resolve(import.meta.dir, '../../../..');

let parent: string;

beforeEach(() => {
  parent = mkdtempSync(join(tmpdir(), 'trails-create-deploy-'));
});

afterEach(() => {
  rmSync(parent, { force: true, recursive: true });
});

interface CreateOverrides {
  readonly name?: string;
  readonly starter?: 'empty' | 'entity' | 'hello';
  readonly verify?: boolean;
  readonly workspace?: boolean;
}

const create = async (overrides: CreateOverrides = {}) => {
  const created = await runTrail(createTrail, {
    deploy: 'cloudflare',
    dir: parent,
    name: 'my-app',
    starter: 'hello',
    surfaces: ['cli'],
    verify: true,
    workspace: false,
    ...overrides,
  });
  return created.unwrap();
};

/** Link this checkout's packages where an install would put them. */
const install = (appDir: string): void => {
  const target = join(appDir, 'node_modules');
  mkdirSync(join(target, '@ontrails'), { recursive: true });
  for (const group of ['packages', 'adapters']) {
    for (const name of readdirSync(join(repoRoot, group))) {
      const source = join(repoRoot, group, name);
      if (existsSync(join(source, 'package.json'))) {
        symlinkSync(source, join(target, '@ontrails', name), 'dir');
      }
    }
  }
  const adapterModules = join(repoRoot, 'adapters/cloudflare/node_modules');
  symlinkSync(
    dirname(Bun.resolveSync('miniflare/package.json', adapterModules)),
    join(target, 'miniflare'),
    'dir'
  );
  symlinkSync(
    dirname(Bun.resolveSync('zod/package.json', import.meta.dir)),
    join(target, 'zod'),
    'dir'
  );
};

const manifestSchema = z.object({
  dependencies: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
  scripts: z.record(z.string(), z.string()).optional(),
});

const readManifest = (directory: string) =>
  manifestSchema.parse(
    JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
  );

describe('trails create --deploy cloudflare', () => {
  test('creates an app that passes the deploy check', async () => {
    const { appDir, guidance } = await create();
    install(appDir);
    const target = { module: 'src/app.ts', rootDir: appDir };

    const compiled = await runTrail(compileTrail, target);
    const checked = await runTrail(deployCheckTrail, {
      ...target,
      provider: 'cloudflare',
    });

    expect(compiled.isOk()).toBe(true);
    expect(checked.unwrap()).toMatchObject({ findings: [], passed: true });
    expect(readFileSync(join(appDir, '.gitignore'), 'utf8')).toContain(
      '\n.cloudflare/\n'
    );
    expect(readManifest(appDir).scripts?.['deploy']).toBe('trails deploy');
    expect(guidance.at(-1)).toContain('`bunx cf auth login`');
    expect(guidance.at(-1)).toContain('`bun run deploy --permit');
  });

  test.each(['hello', 'entity', 'empty'] as const)(
    'serves the %s starter from a Worker',
    async (starter) => {
      const { appDir } = await create({ starter });
      install(appDir);

      const { exitCode, stderr } = Bun.spawnSync({
        cmd: [process.execPath, 'test', '__tests__/worker.test.ts'],
        cwd: appDir,
        stderr: 'pipe',
        stdout: 'pipe',
      });

      expect(stderr.toString()).toContain('1 pass');
      expect(exitCode).toBe(0);
    },
    60_000
  );

  test('puts the deploy files in the app of a workspace', async () => {
    const { appDir, created, guidance, nextCommands } = await create({
      workspace: true,
    });
    const root = join(parent, 'my-app');

    expect(created).toContain('apps/my-app/cloudflare.config.ts');
    expect(created).toContain('apps/my-app/src/worker.ts');
    expect(readManifest(appDir).devDependencies).toHaveProperty('cf');
    expect(guidance.at(-1)).toContain('`bunx trails deploy --app my-app ');
    expect(nextCommands).toMatchObject([
      { command: 'bun install', cwd: root, needsPerson: false },
      {
        command: expect.stringContaining('bunx trails compile --app my-app '),
        cwd: root,
        needsPerson: false,
      },
      { command: 'bunx cf auth login', cwd: appDir, needsPerson: true },
      {
        command: expect.stringContaining('bunx trails deploy --app my-app '),
        cwd: root,
        needsPerson: true,
      },
    ]);
  });

  test('leaves out the Worker test without verification', async () => {
    const { appDir, created } = await create({ verify: false });

    expect(created).toContain('src/worker.ts');
    expect(created).not.toContain('__tests__/worker.test.ts');
    expect(readManifest(appDir).devDependencies).not.toHaveProperty(
      'miniflare'
    );
  });

  test('keeps files the owner already has, and says what they need', async () => {
    const appDir = join(parent, 'my-app');
    mkdirSync(join(appDir, 'src'), { recursive: true });
    const app =
      "import { topo } from '@ontrails/core';\nexport const app = topo('my-app');\n";
    writeFileSync(join(appDir, 'src/app.ts'), app);
    writeFileSync(join(appDir, '.gitignore'), 'dist/\n');
    writeFileSync(join(appDir, 'cloudflare.config.ts'), '// mine\n');

    const { guidance } = await create();

    expect(readFileSync(join(appDir, 'src/app.ts'), 'utf8')).toBe(app);
    expect(readFileSync(join(appDir, 'cloudflare.config.ts'), 'utf8')).toBe(
      '// mine\n'
    );
    expect(guidance.join('\n')).toContain('src/app.ts was kept as it was');
    expect(guidance.join('\n')).toContain('.gitignore was kept as it was');
  });

  test('has nothing to add when a rerun finds its own files', async () => {
    const first = await create();
    const second = await create();

    expect(second.guidance).toEqual(first.guidance);
    expect(second.guidance.join('\n')).not.toContain('was kept as it was');
  });

  test.each([
    ['my_app.v2-', 'my-app-v2'],
    [`${'a'.repeat(62)}-b`, 'a'.repeat(62)],
  ])('gives the Worker a name Cloudflare accepts: %s', async (name, worker) => {
    const { appDir } = await create({ name });

    expect(
      readFileSync(join(appDir, 'cloudflare.config.ts'), 'utf8')
    ).toContain(`const name = '${worker}';`);
  });

  test('installs the versions this checkout is tested with', () => {
    const { devDependencies } = readManifest(
      join(repoRoot, 'adapters/cloudflare')
    );
    const scaffolded = {
      ...cloudflareScaffold.devDependencies,
      ...cloudflareScaffold.tests.devDependencies,
    };

    for (const [name, range] of Object.entries(scaffolded)) {
      expect([name, range.replace('^', '')]).toEqual([
        name,
        devDependencies[name]?.replace('^', '') ?? '',
      ]);
    }
  });
});
