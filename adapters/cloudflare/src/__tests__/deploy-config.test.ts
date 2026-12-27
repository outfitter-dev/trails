import { afterAll, beforeAll, expect, test } from 'bun:test';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bindings } from 'cf/config';
import { resolveDeployProvider } from '@ontrails/deploy';
import {
  deriveTopoGraph,
  deriveTopoGraphHash,
  writeTrailsLock,
} from '@ontrails/topography';
import {
  nodeEntryPath,
  renderNodeEntry,
} from '../../scripts/deploy-node-entry.js';
import { fromTrailsLock } from '../deploy/index.js';
import { app, trailsOverlays } from './fixtures/deploy/app.js';

const adapterRoot = resolve(import.meta.dir, '../..');
let fixture: string;
beforeAll(async () => {
  const tempRoot = join(adapterRoot, '.tmp-tests');
  await mkdir(tempRoot, { recursive: true });
  fixture = await mkdtemp(join(tempRoot, 'typed-config-'));
  await cp(join(import.meta.dir, 'fixtures/deploy'), fixture, {
    filter: (path) =>
      !path.includes('/node_modules') &&
      !path.includes('/.cloudflare') &&
      !path.endsWith('/trails.lock'),
    recursive: true,
  });
  // Copied, not linked: Node refuses TypeScript only when the real path is
  // inside node_modules, as it is in an installed app.
  const installed = join(fixture, 'node_modules/@ontrails/cloudflare');
  await mkdir(installed, { recursive: true });
  await cp(join(adapterRoot, 'package.json'), join(installed, 'package.json'));
  await cp(join(adapterRoot, 'src'), join(installed, 'src'), {
    filter: (path) => !path.includes('__tests__'),
    recursive: true,
  });
  const buildDependencies = {
    cf: join(adapterRoot, 'node_modules/cf'),
    wrangler: dirname(
      fileURLToPath(import.meta.resolve('wrangler/package.json'))
    ),
  };
  for (const [dependency, dependencyRoot] of Object.entries(
    buildDependencies
  )) {
    await symlink(
      dependencyRoot,
      join(fixture, 'node_modules', dependency),
      'dir'
    );
  }
  const topoGraph = deriveTopoGraph(app, { overlays: trailsOverlays });
  const count = (kind: string) =>
    topoGraph.entries.filter((entry) => entry.kind === kind).length;
  await writeTrailsLock(
    {
      scope: { app: app.name },
      summary: {
        entities: count('entity'),
        resources: count('resource'),
        signals: count('signal'),
        trails: count('trail'),
      },
      topoGraph,
      topoGraphHash: deriveTopoGraphHash(topoGraph),
      version: 5,
    },
    { dir: fixture }
  );
});
afterAll(async () => {
  await rm(fixture, { force: true, recursive: true });
});

test('renders exact native binding shapes and preserves authored queue identity', () => {
  const staging = fromTrailsLock({
    path: join(fixture, 'trails.lock'),
    profile: 'staging',
  });
  expect(staging.env['FLAGS']).toEqual({ type: 'kv' });
  expect(staging.env['SESSIONS']).toEqual({ type: 'kv' });
  expect(staging.env['JOBS']).toEqual({ name: 'jobs', type: 'queue' });
  expect(staging.env['API_TOKEN']).toEqual({ type: 'secret' });
  expect(staging.env['ASSETS']).toEqual({ type: 'assets' });
  expect(staging.assets?.runWorkerFirst).toEqual(['/mcp']);
  expect(staging.triggers).toEqual([
    { schedule: '*/5 * * * *', type: 'scheduled' },
    { name: 'jobs', type: 'queue' },
  ]);
  expect(
    fromTrailsLock({
      path: join(fixture, 'trails.lock'),
      profile: 'production',
    }).env['DB']
  ).not.toEqual(staging.env['DB']);
  expect(
    fromTrailsLock({ path: join(fixture, 'trails.lock'), profile: 'staging' })
  ).toEqual(staging);
});

test('names keep the resources of two apps apart', () => {
  const path = join(fixture, 'trails.lock');
  const envFor = (name?: string) =>
    fromTrailsLock({ name, path, profile: 'staging' }).env;
  for (const binding of ['DB', 'FILES']) {
    expect(envFor('one')[binding]).toEqual(envFor('one')[binding]);
    expect(envFor('one')[binding]).not.toEqual(envFor('two')[binding]);
    expect(envFor('one')[binding]).not.toEqual(envFor()[binding]);
    expect(envFor('one')[binding]).toHaveProperty(
      'name',
      expect.stringMatching(/^one-staging-[a-z\d-]+-[a-f\d]{10}$/)
    );
  }
  // A queue the app consumes keeps the name the app gave it.
  expect(envFor('one')['JOBS']).toEqual({ name: 'jobs', type: 'queue' });
});

test('keeps non-queue resources profile-scoped when their IDs match a consumed queue', async () => {
  const source = JSON.parse(
    await readFile(join(fixture, 'trails.lock'), 'utf8')
  );
  for (const binding of source.topoGraph.overlays['deploy.cloudflare']
    .bindings) {
    if (
      binding.role === 'blob' ||
      (binding.role === 'store' && binding.resourceId === 'notes')
    ) {
      binding.resourceId = 'jobs';
    }
  }
  const path = join(fixture, 'shared-resource-id.json');
  await writeFile(path, JSON.stringify(source));
  const staging = fromTrailsLock({ path, profile: 'staging' });
  const production = fromTrailsLock({ path, profile: 'production' });
  for (const binding of ['FILES', 'DB']) {
    expect(staging.env[binding]).not.toHaveProperty('name', 'jobs');
    expect(staging.env[binding]).not.toEqual(production.env[binding]);
  }
  expect(staging.env['JOBS']).toEqual({ name: 'jobs', type: 'queue' });
});

test('keeps a shared D1 database stable as logical stores are added or removed', async () => {
  const source = JSON.parse(
    await readFile(join(fixture, 'trails.lock'), 'utf8')
  );
  const path = join(fixture, 'shared-d1.json');
  const shared = fromTrailsLock({
    path: join(fixture, 'trails.lock'),
    profile: 'staging',
  });
  source.topoGraph.overlays['deploy.cloudflare'].bindings =
    source.topoGraph.overlays['deploy.cloudflare'].bindings.filter(
      (binding: { resourceId: string }) => binding.resourceId !== 'notes'
    );
  await writeFile(path, JSON.stringify(source));
  expect(fromTrailsLock({ path, profile: 'staging' }).env['DB']).toEqual(
    shared.env['DB']
  );
  source.topoGraph.overlays['deploy.cloudflare'].bindings.push({
    binding: 'DB',
    resourceId: 'wrong-role',
    role: 'blob',
    targetLocked: true,
  });
  await writeFile(path, JSON.stringify(source));
  expect(() => fromTrailsLock({ path })).toThrow(
    'Duplicate Cloudflare binding'
  );
});

test('rejects unrenderable lock facts before returning native configuration', async () => {
  const source = JSON.parse(
    await readFile(join(fixture, 'trails.lock'), 'utf8')
  );
  const path = join(fixture, 'invalid-lock.json');
  const future = { ...source, version: 6 };
  await writeFile(path, JSON.stringify(future));
  expect(() => fromTrailsLock({ path })).toThrow();
  const zone = structuredClone(source);
  zone.topoGraph.overlays['deploy.cloudflare'].schedules[0].timezone =
    'America/Chicago';
  await writeFile(path, JSON.stringify(zone));
  expect(() => fromTrailsLock({ path })).toThrow('UTC');
  const weekday = structuredClone(source);
  weekday.topoGraph.overlays['deploy.cloudflare'].schedules[0].cron =
    '0 3 * * 1';
  await writeFile(path, JSON.stringify(weekday));
  expect(() => fromTrailsLock({ path })).toThrow('day-of-week');
  const utc = structuredClone(source);
  utc.topoGraph.overlays['deploy.cloudflare'].schedules[0].timezone = 'Etc/UTC';
  await writeFile(path, JSON.stringify(utc));
  expect(() => fromTrailsLock({ path })).not.toThrow();
  const custom = structuredClone(source);
  delete custom.topoGraph.overlays['deploy.cloudflare'].bindings[0].role;
  await writeFile(path, JSON.stringify(custom));
  expect(() => fromTrailsLock({ path })).toThrow('no supported deploy role');
  const duplicate = structuredClone(source);
  duplicate.topoGraph.overlays['deploy.cloudflare'].bindings.push(
    duplicate.topoGraph.overlays['deploy.cloudflare'].bindings[0]
  );
  await writeFile(path, JSON.stringify(duplicate));
  expect(() => fromTrailsLock({ path })).toThrow(
    'Duplicate Cloudflare binding'
  );
});

test('renders a Secrets Store binding with the store the config names', async () => {
  const source = JSON.parse(
    await readFile(join(fixture, 'trails.lock'), 'utf8')
  );
  source.topoGraph.overlays['deploy.cloudflare'].bindings.push({
    binding: 'SIGNING_KEY',
    resourceId: 'signing',
    secretName: 'shared-signing-key',
    targetLocked: true,
  });
  const path = join(fixture, 'secrets-store.json');
  await writeFile(path, JSON.stringify(source));
  const rendered = fromTrailsLock({ path, secretsStoreId: 'store-1' });
  expect(rendered.env['SIGNING_KEY']).toEqual(
    bindings.secretsStoreSecret({
      secretName: 'shared-signing-key',
      storeId: 'store-1',
    })
  );
  for (const secretsStoreId of [undefined, '']) {
    expect(() => fromTrailsLock({ path, secretsStoreId })).toThrow(
      'Resource "signing" reads from Cloudflare Secrets Store'
    );
  }
});

test('renders a rate limit with a namespace of its own', async () => {
  const source = JSON.parse(
    await readFile(join(fixture, 'trails.lock'), 'utf8')
  );
  const rateLimit = { limit: 20, period: 60 } as const;
  source.topoGraph.overlays['deploy.cloudflare'].bindings.push(
    ...['searches', 'uploads'].map((resourceId) => ({
      binding: resourceId.toUpperCase(),
      rateLimit,
      resourceId,
      targetLocked: true,
    }))
  );
  const path = join(fixture, 'rate-limit.json');
  await writeFile(path, JSON.stringify(source));
  const render = (name: string, profile?: string) => {
    const { env } = fromTrailsLock({ name, path, profile });
    return [env['SEARCHES'], env['UPLOADS']].map((binding) => {
      if (binding?.type !== 'rate-limit') {
        throw new Error('Expected a rate limit binding');
      }
      const { namespace } = binding;
      expect(binding).toEqual(
        bindings.rateLimit({ namespace, simple: rateLimit })
      );
      expect(namespace).toMatch(/^[1-9]\d*$/);
      return namespace;
    });
  };

  const namespaces = [
    ...render('gear'),
    ...render('trips'),
    ...render('gear', 'staging'),
    ...render('gear', 'default'),
  ];
  expect(new Set(namespaces).size).toBe(8);
  expect(render('gear')).toEqual(namespaces.slice(0, 2));
});

test('renders an email binding with the addresses it allows', async () => {
  const source = JSON.parse(
    await readFile(join(fixture, 'trails.lock'), 'utf8')
  );
  source.topoGraph.overlays['deploy.cloudflare'].bindings.push(
    { binding: 'ANYONE', email: {}, resourceId: 'any', targetLocked: true },
    {
      binding: 'TEAM',
      email: {
        allowedDestinationAddresses: ['ada@example.com'],
        allowedSenderAddresses: ['trips@example.com'],
      },
      resourceId: 'team',
      targetLocked: true,
    }
  );
  const path = join(fixture, 'email.json');
  await writeFile(path, JSON.stringify(source));

  const { env } = fromTrailsLock({ name: 'gear', path });

  expect(env['ANYONE']).toEqual(bindings.sendEmail());
  expect(env['TEAM']).toEqual(
    bindings.sendEmail({
      allowedDestinationAddresses: ['ada@example.com'],
      allowedSenderAddresses: ['trips@example.com'],
    })
  );
});

test('gives Node an up-to-date JavaScript copy of the helper', async () => {
  // Run `bun run deploy:node` in adapters/cloudflare when this fails.
  expect(await readFile(nodeEntryPath, 'utf8')).toBe(await renderNodeEntry());
});

test.each([
  ['its deploy overlays', 'deploy-overlays-app.ts'],
  ['`env` and `secret` on a resource', 'config-secrets-app.ts'],
])('bundles an app module with %s for a Worker', async (_name, file) => {
  // Wrangler leaves Node modules as imports, which fail without `nodejs_compat`.
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, 'fixtures', file)],
    external: ['node:*'],
    target: 'browser',
  });
  expect(build.success).toBe(true);
  expect(await build.outputs[0]?.text()).not.toMatch(/["']node:/);
});

test('typechecks and builds a consumer-owned config under Node with mode-resolved Build Output', async () => {
  const config = await readFile(join(fixture, 'cloudflare.config.ts'), 'utf8');
  const typecheck = Bun.spawnSync(
    [
      'node',
      resolve(adapterRoot, '../../node_modules/typescript/bin/tsc'),
      '-p',
      join(fixture, 'tsconfig.json'),
    ],
    { cwd: fixture }
  );
  expect(
    typecheck.exitCode,
    typecheck.stdout.toString() + typecheck.stderr.toString()
  ).toBe(0);
  const build = Bun.spawnSync(
    [
      'node',
      join(adapterRoot, 'node_modules/cf/bin/cf'),
      'build',
      '--mode',
      'staging',
    ],
    { cwd: fixture }
  );
  expect(
    build.exitCode,
    build.stdout.toString() + build.stderr.toString()
  ).toBe(0);
  const output = JSON.parse(
    await readFile(
      join(fixture, '.cloudflare/output/v1/workers/default/worker.config.json'),
      'utf8'
    )
  );
  const root = JSON.parse(
    await readFile(join(fixture, '.cloudflare/output/v1/config.json'), 'utf8')
  );
  const expected = fromTrailsLock({
    path: join(fixture, 'trails.lock'),
    profile: 'staging',
  });
  expect(root.buildContext.mode).toBe('staging');
  expect(output).toMatchObject({
    ...expected,
    name: 'trails-config-staging',
    workersDev: false,
  });
  const { provider, ...facts } = resolveDeployProvider(
    app,
    trailsOverlays,
    'cloudflare'
  ).unwrap();
  const verified = await provider.verifyOutput({
    ...facts,
    output: {
      isFile: async (path) => {
        const stats = await stat(join(fixture, path));
        return stats.isFile();
      },
      list: (path) => readdir(join(fixture, path)),
      read: (path) => readFile(join(fixture, path), 'utf8'),
    },
    profile: 'staging',
  });
  expect(verified.unwrap()).toEqual({
    findings: [],
    profile: 'staging',
    status: 'verified',
  });
  expect(await readFile(join(fixture, 'cloudflare.config.ts'), 'utf8')).toBe(
    config
  );
}, 60_000);
