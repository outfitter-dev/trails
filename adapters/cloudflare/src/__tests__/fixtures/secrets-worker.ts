import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { cloudflareSecretsStoreSecret } from '../../secrets/index.js';
import { createWorkersHandler } from '../../workers/index.js';

const signing = cloudflareSecretsStoreSecret('signing', {
  binding: 'SIGNING_KEY',
  secretName: 'shared-signing-key',
});

/** Answers with a digest, as an app that signs something would. */
const sign = trail('message.sign', {
  implementation: async (input, ctx) => {
    const key = await signing.from(ctx).get();
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${key}:${input.message}`)
    );
    return Result.ok({ digest: new Uint8Array(digest).toHex() });
  },
  input: z.object({ message: z.string() }),
  intent: 'read',
  output: z.object({ digest: z.string() }),
  resources: [signing],
});

export default createWorkersHandler(topo('secrets-worker', { sign, signing }));
