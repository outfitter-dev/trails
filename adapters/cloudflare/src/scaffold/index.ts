import { posix } from 'node:path';

import type { DeployScaffold, DeployScaffoldApp } from '@ontrails/deploy';

import { cloudflareDeployProvider } from '../deploy-provider/index.js';

const COMPATIBILITY_DATE = '2026-12-04';
const CONFIG_FILE = 'cloudflare.config.ts';
const WORKER_FILE = 'src/worker.ts';

/** The Worker entry gets another name when the app itself is `src/worker.ts`. */
const deriveWorkerFile = ({ module }: DeployScaffoldApp): string =>
  module.path === WORKER_FILE ? 'src/cloudflare-worker.ts' : WORKER_FILE;

/**
 * A Worker name becomes a hostname label: fewer characters, and 63 at most.
 *
 * @see https://developers.cloudflare.com/workers/configuration/routing/workers-dev/#limitations
 */
const deriveWorkerName = (name: string): string =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .slice(0, 63)
    .replaceAll(/^-|-$/g, '');

const generateConfig = (
  app: DeployScaffoldApp
): string => `import { fromTrailsLock } from '@ontrails/cloudflare/deploy';
import { defineConfig } from 'cf/config';

// Cloudflare finds a Worker by its name, so a deploy replaces any Worker in
// your account that already has this one. Databases, buckets and queues are
// named after it too, so a new name starts with empty ones.
const name = '${deriveWorkerName(app.name)}';

// This file is yours. Trails wrote it once and never changes it.
// Bindings, triggers and secrets come from trails.lock, so run
// \`trails compile\` after you change them in the app.
export default defineConfig(({ mode }) => ({
  worker: {
    ...fromTrailsLock({ name, profile: mode }),
    compatibilityDate: '${COMPATIBILITY_DATE}',
    entrypoint: './${deriveWorkerFile(app)}',
    name: mode === undefined ? name : \`\${name}-\${mode}\`,
  },
}));
`;

const generateAppImport = ({ module }: DeployScaffoldApp): string => {
  const path = posix.relative(posix.dirname(WORKER_FILE), module.path);
  const specifier = (path.startsWith('.') ? path : `./${path}`).replace(
    /\.([cm]?)tsx?$/,
    '.$1js'
  );
  const { exportName } = module;
  if (exportName === 'default') {
    return `import app from '${specifier}';`;
  }
  const binding = exportName === 'app' ? 'app' : `${exportName} as app`;
  return `import { ${binding} } from '${specifier}';`;
};

const LINE_WIDTH = 80;

const generateWorker = (app: DeployScaffoldApp): string => {
  const imports = `import { createWorkersHandler } from '@ontrails/cloudflare/workers';

${generateAppImport(app)}
`;
  if (app.protectedTrails.length === 0) {
    return `${imports}
export default createWorkersHandler(app);
`;
  }
  const ids = app.protectedTrails.map((id) => `'${id}'`);
  const line = `  exclude: [${ids.join(', ')}],`;
  const exclude =
    line.length <= LINE_WIDTH
      ? line
      : ['  exclude: [', ...ids.map((id) => `    ${id},`), '  ],'].join('\n');
  return `${imports}
// These trails need a permit. Pass \`resolvePermit\` to check one before you
// serve them.
export default createWorkersHandler(app, {
${exclude}
});
`;
};

const generateWorkerTest = (
  app: DeployScaffoldApp
): string => `import { afterAll, beforeAll, expect, test } from 'bun:test';

import { Miniflare } from 'miniflare';

let runtime: Miniflare;

beforeAll(async () => {
  const build = await Bun.build({
    entrypoints: [Bun.resolveSync('../${deriveWorkerFile(app)}', import.meta.dir)],
    format: 'esm',
    target: 'browser',
  });
  const [bundle] = build.outputs;
  if (bundle === undefined) {
    throw new Error('The Worker bundle is empty.');
  }
  runtime = new Miniflare({
    workers: [
      {
        config: {
          compatibilityDate: '${COMPATIBILITY_DATE}',
          // Add a local binding here for each one the app uses, such as
          // \`FLAGS: { id: 'FLAGS', type: 'kv' }\`.
          env: {},
          manifest: {
            mainModule: 'worker.mjs',
            modules: {
              'worker.mjs': { contents: await bundle.text(), type: 'esm' },
            },
          },
          name: 'worker',
        },
      },
    ],
  });
  await runtime.ready;
}, 60_000);

afterAll(async () => {
  await runtime.dispose();
});

test('the Worker answers in the Workers runtime', async () => {
  const response = await fetch(new URL('${app.probe.path}', await runtime.ready));
  expect(response.status).toBe(${app.probe.status});
});
`;

/**
 * What `trails create --deploy cloudflare` and `trails add deploy cloudflare`
 * add to an app: the Worker entry, a `cloudflare.config.ts` the app owns, and a
 * test that runs the Worker in Miniflare.
 *
 * @example
 * ```ts
 * import { cloudflareScaffold } from '@ontrails/cloudflare/scaffold';
 *
 * const files = cloudflareScaffold.files({
 *   module: { exportName: 'app', path: 'src/app.ts' },
 *   name: 'my-app',
 *   probe: { path: '/hello', status: 200 },
 *   protectedTrails: [],
 * });
 * ```
 */
export const cloudflareScaffold: DeployScaffold = {
  configFile: CONFIG_FILE,
  deriveConfigFollowUp: (source) =>
    source.includes('fromTrailsLock(')
      ? undefined
      : `Trails does not edit ${CONFIG_FILE}. Take bindings, triggers and secrets from trails.lock with \`...fromTrailsLock({ name, profile: mode })\` from @ontrails/cloudflare/deploy, where \`name\` is the Worker name, and make sure its entrypoint serves the app with \`createWorkersHandler\` from @ontrails/cloudflare/workers.`,
  // `cf build` bundles through Wrangler, which it expects the app to install.
  devDependencies: { cf: '^1.4.0', wrangler: '^4.171.0' },
  files: (app) => ({
    [CONFIG_FILE]: generateConfig(app),
    [deriveWorkerFile(app)]: generateWorker(app),
  }),
  // Build output, `cf dev` state, and the files `cf dev` reads secrets from.
  gitignore: [
    '.cloudflare/',
    '.wrangler/',
    '.dev.vars*',
    '!.dev.vars.example',
    '.env*',
    '!.env.example',
  ],
  migration: {
    args: ['migrate', '--force'],
    configFiles: ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml'],
  },
  overlay: { from: '@ontrails/cloudflare', name: 'cloudflareOverlay' },
  packages: ['@ontrails/cloudflare', '@ontrails/http'],
  provider: cloudflareDeployProvider,
  tests: {
    devDependencies: { miniflare: '^5.20261208.1' },
    files: (app) => ({ '__tests__/worker.test.ts': generateWorkerTest(app) }),
  },
};
