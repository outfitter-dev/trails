import { test } from 'bun:test';
import { createKvContractCases } from '@ontrails/kv/testing';
import { Miniflare } from 'miniflare';

import { createCloudflareKvBinding } from '../index.js';

for (const example of createKvContractCases({
  createSubject: async () => {
    const runtime = new Miniflare({
      workers: [
        {
          config: {
            compatibilityDate: '2026-12-04',
            env: {
              FLAGS: { id: 'FLAGS', type: 'kv' },
            },
            manifest: {
              mainModule: 'worker.mjs',
              modules: {
                'worker.mjs': {
                  contents:
                    'export default { fetch() { return new Response("ok"); } };',
                  type: 'esm',
                },
              },
            },
            name: 'kv-binding-fixture',
          },
        },
      ],
    });
    try {
      const native = await runtime.getKVNamespace('FLAGS');
      // Every subject is its own namespace, so each one has its own name.
      const binding = `FLAGS_${crypto.randomUUID()}`;
      return {
        advanceTime: async (milliseconds: number) => {
          // Real expiry, including the native store's whole-second boundary.
          await Bun.sleep(milliseconds + 1000);
        },
        client: createCloudflareKvBinding(native, { binding }),
        dispose: () => runtime.dispose(),
        reopen: () => createCloudflareKvBinding(native, { binding }),
      };
    } catch (error) {
      await runtime.dispose();
      throw error;
    }
  },
})) {
  // Each case owns its runtime, so the two that wait out a real expiry overlap.
  // The package's test script allows two concurrent cases for this.
  test.concurrent(`native Cloudflare ${example.name}`, example.check, 120_000);
}
