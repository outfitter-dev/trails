import { env, secret } from '@ontrails/config';
import {
  ConflictError,
  queue,
  resource,
  Result,
  schedule,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import { createDeployOverlay, resolveDeployProvider } from '@ontrails/deploy';
import type { DeployHostConfig, DeployOutputReader } from '@ontrails/deploy';
import { kv } from '@ontrails/kv';
import { describe, expect, test } from 'bun:test';
import { z } from 'zod';

import { createCloudflareOverlay } from '../facts.js';
import { cloudflareEmail } from '../email/index.js';
import type { CloudflareOverlayOptions } from '../facts.js';
import { cloudflareKv } from '../kv/index.js';
import { cloudflareRateLimit } from '../rate-limit/index.js';
import { cloudflareSecretsStoreSecret } from '../secrets/index.js';
import { registerEnvBinding } from '../workers/index.js';

const flags = cloudflareKv('flags', { binding: 'FLAGS' });
const sessions = kv('sessions');
const auth = resource('auth', {
  config: z.object({ token: secret(env(z.string(), 'API_TOKEN')) }),
  create: () => Result.ok({}),
  mock: () => ({}),
});
const job = trail('job.sync', {
  implementation: () => Result.ok({}),
  input: z.object({}),
  on: [
    schedule('schedule.tick', { cron: '*/5 * * * *' }),
    queue('queue.jobs.received', { parse: z.object({}), queue: 'jobs' }),
  ],
  output: z.object({}),
  resources: [auth, flags, sessions],
});
const host = { assets: { binding: 'ASSETS' }, mcp: { path: '/mcp' } };
const bindings = { sessions: 'SESSIONS' };
const defaultOptions: CloudflareOverlayOptions = { bindings };

const resolveProvider = (
  graph = topo('worker', { auth, flags, job, sessions }),
  options = defaultOptions,
  neutralHost: DeployHostConfig = host
) =>
  resolveDeployProvider(graph, [
    createDeployOverlay(neutralHost),
    createCloudflareOverlay(host, options),
  ]).unwrap();

const check = (...input: Parameters<typeof resolveProvider>) => {
  const { provider, ...facts } = resolveProvider(...input);
  return provider
    .checkFacts(facts)
    .unwrap()
    .map(({ code, fact, severity }) => [severity, code, fact.id]);
};

/** The relevant part of a real `cf build --mode staging` output (cf 1.4.0). */
const createWorkerConfig = () => ({
  assets: { runWorkerFirst: ['/mcp'] } as {
    basePath?: string;
    htmlHandling?: string;
    notFoundHandling?: string;
    runWorkerFirst?: boolean | string[] | undefined;
  },
  compatibilityDate: '2026-12-04',
  env: {
    API_TOKEN: { type: 'secret' },
    ASSETS: { type: 'assets' },
    FLAGS: { type: 'kv' },
    SESSIONS: { type: 'kv' },
  } as Record<string, { type: string }>,
  exports: {},
  manifest: { mainModule: 'worker.js', type: 'complete' },
  name: 'worker-staging',
  triggers: [
    { schedule: '*/5 * * * *', type: 'scheduled' },
    { name: 'jobs', type: 'queue' },
  ] as { name?: string; schedule?: string; type: string }[],
  workersDev: false,
});

const createOutput = (
  worker: unknown,
  {
    assets = {},
    isPreview = false,
    mode = 'staging',
    redirects,
    versions = ['v1'],
  }: {
    assets?: Record<string, string[]>;
    isPreview?: boolean;
    mode?: string;
    redirects?: string | undefined;
    versions?: string[];
  } = {}
): DeployOutputReader => {
  const directories = new Map([
    ['.cloudflare/output', versions],
    ...Object.entries(assets).map(
      ([path, names]) =>
        [`.cloudflare/output/v1/workers/default/${path}`, names] as const
    ),
  ]);
  const files = new Map([
    [
      '.cloudflare/output/v1/config.json',
      JSON.stringify({ buildContext: { isPreview, mode } }),
    ],
    [
      '.cloudflare/output/v1/workers/default/worker.config.json',
      JSON.stringify(worker),
    ],
    ...(redirects === undefined
      ? []
      : ([
          [
            '.cloudflare/output/v1/workers/default/assets/_redirects',
            redirects,
          ],
        ] as const)),
  ]);
  return {
    isFile: (path) => {
      const nameStart = path.lastIndexOf('/') + 1;
      const siblings = directories.get(path.slice(0, nameStart - 1)) ?? [];
      return Promise.resolve(
        siblings.includes(path.slice(nameStart)) && !directories.has(path)
      );
    },
    list: (path) => Promise.resolve(directories.get(path) ?? []),
    read: (path) => Promise.resolve(files.get(path)),
  };
};

const verify = (output: DeployOutputReader, profile?: string) => {
  const { provider, ...facts } = resolveProvider();
  return provider.verifyOutput({ ...facts, output, profile });
};

const verifyChanged = async (
  change: (worker: ReturnType<typeof createWorkerConfig>) => void
) => {
  const worker = createWorkerConfig();
  change(worker);
  const verified = await verify(createOutput(worker));
  const value = verified.unwrap();
  return value.status === 'verified'
    ? value.findings.map(({ code, fact }) => [code, fact.id])
    : value.status;
};

describe('Cloudflare deploy facts', () => {
  test('passes an app Workers can run, and says what is Cloudflare-only', () => {
    expect(check()).toEqual([['info', 'resource-target-locked', 'flags']]);
  });

  test('reports a portable resource with no binding', () => {
    expect(check(undefined, {})).toContainEqual([
      'error',
      'resource-unbound',
      'sessions',
    ]);
  });

  test('reports schedules Cloudflare cannot run as declared', () => {
    const scheduled = (id: string, cron: string, timezone?: string) =>
      trail(`run.${id}`, {
        implementation: () => Result.ok({}),
        input: z.object({}),
        on: [
          schedule(`schedule.${id}`, {
            cron,
            ...(timezone ? { timezone } : {}),
          }),
        ],
        output: z.object({}),
      });
    const graph = topo('schedules', {
      paris: scheduled('paris', '0 3 * * *', 'Europe/Paris'),
      utc: scheduled('utc', '0 3 * * *', 'UTC'),
      weekly: scheduled('weekly', '0 3 * * 1'),
    });

    expect(check(graph, {})).toEqual([
      ['error', 'trigger-unrealizable', 'schedule.paris'],
      ['error', 'trigger-unrealizable', 'schedule.weekly'],
    ]);
  });

  test('reports a resource only another provider can run', () => {
    const elsewhere = { ...kv('elsewhere'), targetLocked: 'acme' };

    expect(check(topo('locked', { elsewhere }), {})).toEqual([
      ['error', 'resource-locked-elsewhere', 'elsewhere'],
    ]);
  });

  test('reports a host that is a process or that the overlays disagree about', () => {
    expect(check(topo('host', { flags }), {}, { shape: 'process' })).toEqual([
      ['error', 'host-unrealizable', 'shape'],
      ['error', 'host-mismatch', 'assets'],
      ['error', 'host-mismatch', 'mcp'],
      ['info', 'resource-target-locked', 'flags'],
    ]);
  });

  test.each([
    [undefined, 'binding-missing'],
    ['kv', 'binding-type-changed'],
    ['analytics-engine-dataset', undefined],
  ])('checks a built analytics binding of type %p', async (type, code) => {
    const analyticsHost = { analytics: { binding: 'ANALYTICS' } };
    const { provider, ...facts } = resolveDeployProvider(topo('runs', {}), [
      createDeployOverlay(analyticsHost),
      createCloudflareOverlay(analyticsHost),
    ]).unwrap();
    const worker = {
      ...createWorkerConfig(),
      env: type === undefined ? {} : { ANALYTICS: { type } },
      triggers: [],
    };

    expect(
      await provider.verifyOutput({
        ...facts,
        output: createOutput(worker),
        profile: 'staging',
      })
    ).toMatchObject({
      value: {
        findings:
          code === undefined
            ? []
            : [{ code, fact: { family: 'host', id: 'analytics' } }],
      },
    });
  });

  test('reports an analytics binding that a resource already uses', () => {
    const { provider, ...facts } = resolveDeployProvider(
      topo('runs', { flags }),
      [
        createDeployOverlay({}),
        createCloudflareOverlay({ analytics: { binding: 'FLAGS' } }),
      ]
    ).unwrap();
    expect(provider.checkFacts(facts).unwrap()).toContainEqual(
      expect.objectContaining({ code: 'binding-collision' })
    );
  });

  test('reports one binding name used twice', () => {
    expect(
      check(undefined, { bindings: { sessions: 'FLAGS' } })
    ).toContainEqual(['error', 'binding-collision', 'FLAGS']);
  });

  test('lets an app bind something Trails has no role for', () => {
    const ai = resource('ai', {
      create: () => Result.ok({}),
      mock: () => ({}),
    });
    registerEnvBinding(ai, {
      binding: 'AI',
      fromEnv: (value) => Result.ok(value ?? {}),
    });
    const ask = trail('ai.ask', {
      implementation: () => Result.ok({}),
      input: z.object({}),
      output: z.object({}),
      resources: [ai],
    });

    expect(check(topo('ai', { ai, ask }), {})).toEqual([
      ['info', 'binding-role-unknown', 'ai'],
    ]);
  });

  test('reports secrets only one overlay knows about', () => {
    expect(
      check(undefined, { bindings, secrets: { auth: [] } })
    ).toContainEqual(['error', 'secret-mismatch', 'API_TOKEN']);
  });

  test.each([
    [{ missing: 'MISSING' }, 'does not have'],
    [{ flags: 'FLAGS' }, 'already names'],
    [{ auth: 'AUTH' }, 'no infrastructure role'],
    [{ sessions: 'not a name' }, 'must be a name'],
  ])('refuses the authored binding %j', (authored, message) => {
    expect(() =>
      createCloudflareOverlay(host, { bindings: authored }).derive(
        topo('worker', { auth, flags, job, sessions })
      )
    ).toThrow(message);
  });
});

describe('Cloudflare build output', () => {
  test('passes a build that carries every fact, with extra settings', async () => {
    const worker = {
      ...createWorkerConfig(),
      observability: { enabled: true },
      placement: { mode: 'smart' },
    };
    worker.env['EXTRA'] = { type: 'ai' };
    worker.triggers.push({ schedule: '0 0 * * *', type: 'scheduled' });

    const verified = await verify(createOutput(worker), 'staging');

    expect(verified.unwrap()).toEqual({
      findings: [],
      profile: 'staging',
      status: 'verified',
    });
  });

  test.each(['FLAGS', 'SESSIONS'])(
    'names the resource behind a dropped %s binding',
    async (name) => {
      expect(
        await verifyChanged((worker) => {
          Reflect.deleteProperty(worker.env, name);
        })
      ).toEqual([['binding-missing', name.toLowerCase()]]);
    }
  );

  test('compares bindings by type', async () => {
    expect(
      await verifyChanged((worker) => {
        worker.env['FLAGS'] = { type: 'r2' };
      })
    ).toEqual([['binding-type-changed', 'flags']]);
  });

  test('checks that a Secrets Store resource is still bound to a store', async () => {
    const signing = cloudflareSecretsStoreSecret('signing', {
      binding: 'SIGNING_KEY',
      secretName: 'signing-production',
    });
    const { provider, ...facts } = resolveDeployProvider(
      topo('worker', { signing }),
      [createDeployOverlay({}), createCloudflareOverlay({})]
    ).unwrap();
    const findingsFor = async (type: string, secretName?: string) => {
      const verified = await provider.verifyOutput({
        ...facts,
        output: createOutput({
          ...createWorkerConfig(),
          env: { SIGNING_KEY: { secretName, type } },
        }),
        profile: undefined,
      });
      const value = verified.unwrap();
      return value.status === 'verified'
        ? value.findings.map(({ code, fact }) => [code, fact.id])
        : value.status;
    };

    expect(provider.checkFacts(facts).unwrap()).toEqual([]);
    expect(
      await findingsFor('secrets-store-secret', 'signing-production')
    ).toEqual([]);
    for (const other of ['signing-staging', undefined]) {
      expect(await findingsFor('secrets-store-secret', other)).toEqual([
        ['binding-secret-changed', 'signing'],
      ]);
    }
    expect(await findingsFor('secret')).toEqual([
      ['binding-type-changed', 'signing'],
    ]);
  });

  test('checks that an email binding keeps the addresses the app allows', async () => {
    const mail = cloudflareEmail('mail', {
      allowedSenderAddresses: ['a@example.com', 'b@example.com'],
      binding: 'EMAIL',
    });
    const { provider, ...facts } = resolveDeployProvider(
      topo('worker', { mail }),
      [createDeployOverlay({}), createCloudflareOverlay({})]
    ).unwrap();
    const codesFor = async (binding: Record<string, unknown>) => {
      const verified = await provider.verifyOutput({
        ...facts,
        output: createOutput({
          ...createWorkerConfig(),
          env: { EMAIL: { type: 'send-email', ...binding } },
        }),
        profile: undefined,
      });
      const value = verified.unwrap();
      return value.status === 'verified'
        ? value.findings.map(({ code }) => code)
        : value.status;
    };
    const allowedSenderAddresses = ['b@example.com', 'a@example.com'];

    expect(provider.checkFacts(facts).unwrap()).toEqual([]);
    expect(await codesFor({ allowedSenderAddresses })).toEqual([]);
    for (const binding of [
      {},
      { allowedSenderAddresses: ['a@example.com'] },
      {
        allowedDestinationAddresses: ['c@example.com'],
        allowedSenderAddresses,
      },
      { allowedSenderAddresses, destinationAddress: 'c@example.com' },
    ]) {
      expect(await codesFor(binding)).toEqual(['binding-addresses-changed']);
    }
    expect(await codesFor({ type: 'kv' })).toEqual(['binding-type-changed']);
  });

  test('treats one fixed email recipient as a list with one address', async () => {
    const mail = cloudflareEmail('mail', {
      allowedDestinationAddresses: ['c@example.com'],
      binding: 'EMAIL',
    });
    const { provider, ...facts } = resolveDeployProvider(
      topo('worker', { mail }),
      [createDeployOverlay({}), createCloudflareOverlay({})]
    ).unwrap();
    const verifyWith = async (destinationAddress: string) => {
      const verified = await provider.verifyOutput({
        ...facts,
        output: createOutput({
          ...createWorkerConfig(),
          env: { EMAIL: { destinationAddress, type: 'send-email' } },
        }),
        profile: undefined,
      });
      return verified.unwrap();
    };

    expect(await verifyWith('c@example.com')).toMatchObject({ findings: [] });
    expect(await verifyWith('d@example.com')).toMatchObject({
      findings: [{ code: 'binding-addresses-changed' }],
    });
  });

  test('checks that a rate limiter keeps the limit the app declares', async () => {
    const searches = cloudflareRateLimit('searches', {
      binding: 'SEARCH_LIMIT',
      limit: 20,
      period: 60,
    });
    const { provider, ...facts } = resolveDeployProvider(
      topo('worker', { searches }),
      [createDeployOverlay({}), createCloudflareOverlay({})]
    ).unwrap();
    const codesFor = async (binding: Record<string, unknown>) => {
      const verified = await provider.verifyOutput({
        ...facts,
        output: createOutput({
          ...createWorkerConfig(),
          env: { SEARCH_LIMIT: binding },
        }),
        profile: undefined,
      });
      const value = verified.unwrap();
      return value.status === 'verified'
        ? value.findings.map(({ code }) => code)
        : value.status;
    };
    const type = 'rate-limit';

    expect(provider.checkFacts(facts).unwrap()).toEqual([]);
    expect(await codesFor({ simple: { limit: 20, period: 60 }, type })).toEqual(
      []
    );
    for (const simple of [
      { limit: 200, period: 60 },
      { limit: 20, period: 10 },
      undefined,
    ]) {
      expect(await codesFor({ simple, type })).toEqual([
        'binding-limit-changed',
      ]);
    }
    expect(await codesFor({ type: 'kv' })).toEqual(['binding-type-changed']);
  });

  test('refuses a missing secret, or one stored as plain text', async () => {
    expect(
      await verifyChanged((worker) => {
        Reflect.deleteProperty(worker.env, 'API_TOKEN');
      })
    ).toEqual([['secret-missing', 'API_TOKEN']]);
    expect(
      await verifyChanged((worker) => {
        worker.env['API_TOKEN'] = { type: 'text' };
      })
    ).toEqual([['binding-type-changed', 'API_TOKEN']]);
  });

  test('names a dropped cron and a dropped queue consumer', async () => {
    expect(
      await verifyChanged((worker) => {
        worker.triggers = [{ schedule: '*/6 * * * *', type: 'scheduled' }];
      })
    ).toEqual([
      ['schedule-missing', 'schedule.tick'],
      ['queue-consumer-missing', 'queue.jobs.received'],
    ]);
  });

  test.each([
    ['mcp', true],
    ['mcp.html', false],
  ])(
    'with HTML handling off, %s answers the MCP path: %p',
    async (file, behind) => {
      const worker = createWorkerConfig();
      worker.assets = { htmlHandling: 'none' };

      const verified = await verify(
        createOutput(worker, { assets: { assets: [file] } })
      );

      expect(verified.unwrap()).toMatchObject({
        findings: behind ? [{ code: 'mcp-behind-assets' }] : [],
      });
    }
  );

  test.each<[string, Record<string, string[]>, string | undefined, boolean]>([
    ['no files', {}, undefined, false],
    ['other files', { assets: ['logo.svg', 'index.html'] }, undefined, false],
    ['a file', { assets: ['mcp'] }, undefined, true],
    ['a page', { assets: ['mcp.html'] }, undefined, true],
    [
      'a directory page',
      { assets: ['mcp'], 'assets/mcp': ['index.html'] },
      undefined,
      true,
    ],
    [
      'a directory without a page',
      { assets: ['mcp'], 'assets/mcp': ['logo.svg'] },
      undefined,
      false,
    ],
    [
      'an empty directory',
      { assets: ['mcp'], 'assets/mcp': [] },
      undefined,
      false,
    ],
    ['another base path', { assets: ['mcp'] }, '/docs', false],
  ])(
    'with %s in the assets, checks the MCP path',
    async (_label, assets, basePath, behind) => {
      const worker = createWorkerConfig();
      worker.assets = basePath === undefined ? {} : { basePath };

      const verified = await verify(createOutput(worker, { assets }));

      expect(verified.unwrap()).toMatchObject({
        findings: behind ? [{ code: 'mcp-behind-assets' }] : [],
      });
    }
  );

  /** Whether `files` answer MCP at `path` before the Worker does. */
  const isBehind = async (
    path: string,
    files: Record<string, string[]>,
    assets: ReturnType<typeof createWorkerConfig>['assets'] = {},
    redirects?: string
  ): Promise<boolean> => {
    const mcp = { path };
    const { provider, ...facts } = resolveDeployProvider(
      topo('mcp-path', { flags }),
      [createDeployOverlay({ mcp }), createCloudflareOverlay({ mcp })]
    ).unwrap();
    const verified = await provider.verifyOutput({
      ...facts,
      output: createOutput(
        { ...createWorkerConfig(), assets },
        { assets: files, redirects }
      ),
    });
    const { findings } = z
      .object({ findings: z.array(z.object({ code: z.string() })) })
      .parse(verified.unwrap());
    return findings.some(({ code }) => code === 'mcp-behind-assets');
  };

  test.each([
    // Only a list of routes puts the fallback page before the Worker.
    [undefined, true],
    [false, true],
    [[], false],
    [['/api/*'], false],
    [['/*', '!/mcp'], false],
    [true, true],
    [['/m*'], true],
    [['/*', '!/docs/*'], true],
  ])('with runWorkerFirst %j, MCP is reachable: %p', async (setting, ok) => {
    const files = { assets: ['index.html'] };

    expect(
      await isBehind('/mcp', files, {
        notFoundHandling: 'single-page-application',
        runWorkerFirst: setting,
      })
    ).toBe(!ok);
  });

  test('an excluded route never reaches the Worker, even without assets', async () => {
    const runWorkerFirst = ['/*', '!/mcp'];

    expect(await isBehind('/mcp', {}, { runWorkerFirst })).toBe(true);
    expect(await isBehind('/other', {}, { runWorkerFirst })).toBe(false);
  });

  test.each([
    ['/mcp /elsewhere', true],
    ['mcp /elsewhere 301', true],
    ['# moved\n/mcp https://example.com/mcp 308 # note', true],
    ['/mcp /missing 200', true],
    ['/* / 200', true],
    ['/:page /elsewhere', true],
    ['', false],
    ['# /mcp /elsewhere', false],
    ['/mcp/ /elsewhere', false],
    ['/mcp/* /elsewhere', false],
    ['/m.p /elsewhere', false],
    ['/mcp /elsewhere 404', false],
    ['/mcp https://example.com/mcp 200', false],
    ['/mcp', false],
    // Cloudflare drops this common rule because it would loop.
    ['/* /index.html 200', false],
  ])('with the redirect %j, MCP is behind assets: %p', async (rule, behind) => {
    expect(await isBehind('/mcp', {}, {}, rule)).toBe(behind);
    expect(await isBehind('/mcp', {}, { runWorkerFirst: true }, rule)).toBe(
      false
    );
  });

  test('finds an asset whose name the MCP path encodes', async () => {
    expect(await isBehind('/a%20b', { assets: ['a b.html'] })).toBe(true);
  });

  test.each(['/foo', '/foo/', '/foo.html', '/foo/index', '/foo/index.html'])(
    'finds the page that answers or redirects %s',
    async (path) => {
      const directory = { assets: ['foo'], 'assets/foo': ['index.html'] };

      expect(await isBehind(path, { assets: ['foo.html'] })).toBe(true);
      expect(await isBehind(path, directory)).toBe(true);
      expect(await isBehind(path, { assets: ['foo2.html'] })).toBe(false);
    }
  );

  test('applies a not-found setting only when its page was built', async () => {
    const runWorkerFirst = ['/other'];
    const spa = { notFoundHandling: 'single-page-application', runWorkerFirst };
    const notFound = { notFoundHandling: '404-page', runWorkerFirst };
    const root = { assets: ['404.html', 'index.html'] };
    const nested = { assets: ['api'], 'assets/api': ['404.html'] };

    expect(await isBehind('/api/mcp', root, spa)).toBe(true);
    expect(await isBehind('/api/mcp', { assets: ['404.html'] }, spa)).toBe(
      false
    );
    expect(await isBehind('/api/mcp', root, notFound)).toBe(true);
    expect(await isBehind('/api/mcp', nested, notFound)).toBe(true);
    expect(await isBehind('/mcp', nested, notFound)).toBe(false);
    expect(await isBehind('/mcp', {}, notFound)).toBe(false);
    // Assets never see a path outside their base path.
    expect(
      await isBehind('/mcp', root, { ...notFound, basePath: '/docs' })
    ).toBe(false);
  });

  test('says when nothing has been built', async () => {
    const verified = await verify(createOutput({}, { versions: [] }));

    expect(verified.unwrap()).toEqual({ status: 'absent' });
  });

  test.each([[['v2']], [['v1', 'v2']], [['v2-beta']]])(
    'refuses build output versions %j',
    async (versions) => {
      const verified = await verify(
        createOutput(createWorkerConfig(), { versions })
      );

      expect(verified.isErr() && verified.error).toBeInstanceOf(
        ValidationError
      );
    }
  );

  test.each([
    ['env', [{ name: 'FLAGS' }]],
    ['name', undefined],
    ['compatibilityDate', undefined],
  ])('refuses a Worker config with %s set to %j', async (field, value) => {
    const verified = await verify(
      createOutput({ ...createWorkerConfig(), [field]: value })
    );

    expect(verified.isErr() && verified.error).toBeInstanceOf(ValidationError);
  });

  test('reads a Worker without env as one that lost its bindings', async () => {
    const { env: _env, ...worker } = createWorkerConfig();
    const verified = await verify(createOutput(worker));

    expect(verified.unwrap()).toMatchObject({
      findings: [
        { code: 'binding-missing' },
        { code: 'binding-missing' },
        { code: 'secret-missing' },
        { code: 'binding-missing' },
      ],
    });
  });

  test('refuses a build that does not say whether it is a preview', async () => {
    const output = createOutput(createWorkerConfig());
    const verified = await verify({
      ...output,
      read: (path) =>
        path.endsWith('v1/config.json')
          ? Promise.resolve('{"buildContext":{"mode":"staging"}}')
          : output.read(path),
    });

    expect(verified.isErr() && verified.error).toBeInstanceOf(ValidationError);
  });

  test('refuses a preview build', async () => {
    const verified = await verify(
      createOutput(createWorkerConfig(), { isPreview: true })
    );

    expect(verified.isErr() && verified.error).toBeInstanceOf(ConflictError);
  });

  test('refuses a build for another profile', async () => {
    const verified = await verify(
      createOutput(createWorkerConfig()),
      'production'
    );

    expect(verified.isErr() && verified.error).toBeInstanceOf(ConflictError);
  });
});
