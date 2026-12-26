import type { DeployScaffold, DeployScaffoldApp } from '@ontrails/deploy';

import { cloudflareDeployProvider } from '../deploy-provider/index.js';

const COMPATIBILITY_DATE = '2026-12-04';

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
    entrypoint: './src/worker.ts',
    name: mode === undefined ? name : \`\${name}-\${mode}\`,
  },
}));
`;

const generateWorker = ({ hasProtectedTrails }: DeployScaffoldApp): string =>
  hasProtectedTrails
    ? `import { createWorkersHandler } from '@ontrails/cloudflare/workers';

import { app } from './app.js';

// Only trails that read are served. The others need a permit, so pass
// \`resolvePermit\` to check one before you remove \`intent\`.
export default createWorkersHandler(app, { intent: ['read'] });
`
    : `import { createWorkersHandler } from '@ontrails/cloudflare/workers';

import { app } from './app.js';

export default createWorkersHandler(app);
`;

const generateWorkerTest = ({
  probe,
}: DeployScaffoldApp): string => `import { afterAll, beforeAll, expect, test } from 'bun:test';

import { Miniflare } from 'miniflare';

let runtime: Miniflare;

beforeAll(async () => {
  const build = await Bun.build({
    entrypoints: [Bun.resolveSync('../src/worker.ts', import.meta.dir)],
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
  const response = await fetch(new URL('${probe.path}', await runtime.ready));
  expect(response.status).toBe(${probe.status});
});
`;

/**
 * What `trails create --deploy cloudflare` adds to a new app: the Worker entry,
 * a `cloudflare.config.ts` the app owns, and a test that runs the Worker in
 * Miniflare.
 *
 * @example
 * ```ts
 * import { cloudflareScaffold } from '@ontrails/cloudflare/scaffold';
 *
 * const files = cloudflareScaffold.files({
 *   hasProtectedTrails: false,
 *   name: 'my-app',
 *   probe: { path: '/hello', status: 200 },
 * });
 * ```
 */
export const cloudflareScaffold: DeployScaffold = {
  // `cf build` bundles through Wrangler, which it expects the app to install.
  devDependencies: { cf: '^1.4.0', wrangler: '^4.171.0' },
  files: (app) => ({
    'cloudflare.config.ts': generateConfig(app),
    'src/worker.ts': generateWorker(app),
  }),
  gitignore: ['.cloudflare/'],
  overlay: { from: '@ontrails/cloudflare', name: 'cloudflareOverlay' },
  packages: ['@ontrails/cloudflare', '@ontrails/http'],
  provider: cloudflareDeployProvider,
  tests: {
    devDependencies: { miniflare: '^5.20261208.1' },
    files: (app) => ({ '__tests__/worker.test.ts': generateWorkerTest(app) }),
  },
};
