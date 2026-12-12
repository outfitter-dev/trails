import { Result, resource, topo, trail } from '@ontrails/core';
import { text } from 'tui';
import { z } from 'zod';

import { surface } from '../../surface.js';

const startup = process.argv.includes('startup');

const owned = resource('signal-owned', {
  create: async () => {
    if (startup) {
      process.stdout.write('STARTING\n');
      process.kill(process.pid, 'SIGTERM');
      await Bun.sleep(40);
    }
    return Result.ok({ ready: true });
  },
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

if (!startup) {
  setTimeout(() => process.kill(process.pid, 'SIGTERM'), 20);
}
const result = await surface(topo('signal-resource', { owned, read }), {
  io: {
    input: { read: () => waiting.promise },
    output: { write: () => {} },
  },
  onSignal: () => {
    process.stdout.write('USER_SIGNAL\n');
  },
  view: (frame) => {
    if (startup) {
      process.stdout.write('MOUNTED\n');
    }
    return text(frame, 0, 0, 'waiting');
  },
});
if (result.isErr()) {
  throw result.error;
}
