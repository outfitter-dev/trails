import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from 'miniflare';

import { dispatchMiniflareFetch } from './miniflare-fetch.js';

test('native assets binding serves only dispatcher misses with Worker-first routing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'trails-assets-test-'));
  let runtime: Miniflare | undefined;
  try {
    await writeFile(join(directory, 'index.html'), '<h1>Static site</h1>');
    // These files would hide the authored routes if assets ran first.
    await writeFile(join(directory, 'ping'), 'wrong static ping');
    await writeFile(join(directory, 'missing'), 'wrong static missing');
    await writeFile(join(directory, 'mcp'), 'wrong static MCP');
    const build = await Bun.build({
      entrypoints: [
        new URL('fixtures/assets-worker.ts', import.meta.url).pathname,
      ],
      format: 'esm',
      target: 'browser',
    });
    expect(build.success).toBe(true);
    const [output] = build.outputs;
    if (output === undefined) {
      throw new Error('Missing Worker bundle');
    }
    runtime = new Miniflare({
      workers: [
        {
          config: {
            assets: {
              directory,
              hasUserWorker: true,
              runWorkerFirst: true,
            },
            compatibilityDate: '2026-12-04',
            env: {
              ASSETS: { type: 'assets' },
            },
            manifest: {
              mainModule: 'worker.mjs',
              modules: {
                'worker.mjs': { contents: await output.text(), type: 'esm' },
              },
            },
            name: 'assets-worker',
          },
        },
      ],
    });
    await runtime.ready;
    const asset = await dispatchMiniflareFetch(runtime, 'http://localhost/');
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe('<h1>Static site</h1>');
    const ping = await dispatchMiniflareFetch(runtime, 'http://localhost/ping');
    expect(await ping.json()).toEqual({ data: { reply: 'pong' } });
    const missing = await dispatchMiniflareFetch(
      runtime,
      'http://localhost/missing'
    );
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain('authored missing');
    const mcp = await dispatchMiniflareFetch(runtime, 'http://localhost/mcp');
    expect(mcp.status).toBe(404);
    expect(await mcp.text()).toBe('MCP test double');
    const absent = await dispatchMiniflareFetch(
      runtime,
      'http://localhost/not-an-asset'
    );
    expect(absent.status).toBe(404);
  } finally {
    await runtime?.dispose();
    await rm(directory, { force: true, recursive: true });
  }
}, 120_000);
