import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { surface } from '../../surface.js';

const status = trail('status', {
  implementation: () => Result.ok({ ready: true }),
  input: z.object({}),
  intent: 'read',
  output: z.object({ ready: z.boolean() }),
});

interface ChannelNotifications {
  'notifications/acme/channel': { content: string };
}

const initialized = Promise.withResolvers<true>();
const running = await surface<ChannelNotifications>(
  topo('extensions', { status }),
  {
    capabilities: {
      experimental: { 'acme/channel': {} },
      resources: { listChanged: true },
      tools: { listChanged: true },
    },
    enableDiscover: false,
    onInitialized: () => initialized.resolve(true),
  }
);
await initialized.promise;
await running.sendNotification('notifications/acme/channel', {
  content: 'ready',
});
