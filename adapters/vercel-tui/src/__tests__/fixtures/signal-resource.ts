import { Result, resource, topo, trail } from '@ontrails/core';
import { text } from 'tui';
import { z } from 'zod';

import { surface } from '../../surface.js';

const owned = resource('signal-owned', {
  create: () => Result.ok({ ready: true }),
  dispose: () => {
    process.stdout.write('DISPOSED\n');
  },
});
const read = trail('signal.read', {
  implementation: (_input, context) => Result.ok(owned.from(context).ready),
  input: z.object({}),
  resources: [owned],
});
const waiting = Promise.withResolvers<null>();

setTimeout(() => process.kill(process.pid, 'SIGTERM'), 20);
await surface(topo('signal-resource', { owned, read }), {
  io: {
    input: { read: () => waiting.promise },
    output: { write: () => {} },
  },
  onSignal: () => {
    process.stdout.write('USER_SIGNAL\n');
  },
  view: (frame) => text(frame, 0, 0, 'waiting'),
});
