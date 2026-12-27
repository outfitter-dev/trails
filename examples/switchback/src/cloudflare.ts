/**
 * What switchback needs from Cloudflare: where the flags live, which path
 * serves MCP, and the deploy facts `trails compile` records in `trails.lock`.
 */

import { createCloudflareOverlay } from '@ontrails/cloudflare';
import { createCloudflareKvBinding } from '@ontrails/cloudflare/kv';
import { registerEnvBinding } from '@ontrails/cloudflare/workers';
import type { WorkersHostConfig } from '@ontrails/cloudflare/workers';
import { InternalError, Result } from '@ontrails/core';
import { createDeployOverlay } from '@ontrails/deploy';

import { createKvFlagStore } from './resources/flags-kv.js';
import { flagsResource } from './resources/flags.js';

const FLAGS_BINDING = 'FLAGS';

export const workerHost = {
  mcp: { path: '/mcp' },
} satisfies WorkersHostConfig;

// oxlint-disable-next-line require-hook -- registers the binding once, when the app loads
registerEnvBinding(flagsResource, {
  binding: FLAGS_BINDING,
  fromEnv: (value) => {
    try {
      return Result.ok(createKvFlagStore(createCloudflareKvBinding(value)));
    } catch (error) {
      return Result.err(
        new InternalError(`"${FLAGS_BINDING}" is not a KV namespace`, {
          cause: error instanceof Error ? error : new Error(String(error)),
        })
      );
    }
  },
});

export const trailsOverlays = [
  createDeployOverlay(workerHost),
  createCloudflareOverlay(workerHost),
];
