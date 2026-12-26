import {
  NotFoundError,
  Result,
  registerTraceSink,
  topo,
  trail,
} from '@ontrails/core';
import { createWorkersTraceSink } from '@ontrails/observability/workers';
import { tracing } from 'cloudflare:workers';
import { z } from 'zod';

import { cloudflareKv } from '../../kv/index.js';
import { createWorkersHandler } from '../../workers/index.js';

registerTraceSink(createWorkersTraceSink(tracing));

const notes = cloudflareKv('notes', { binding: 'NOTES' });

const show = trail('note.show', {
  implementation: async ({ id }, ctx) => {
    const note = await ctx.trace('lookup', () => notes.from(ctx).get(id));
    return note === null
      ? Result.err(new NotFoundError(`No note "${id}"`))
      : Result.ok({ note });
  },
  input: z.object({ id: z.string() }),
  intent: 'read',
  output: z.object({ note: z.string() }),
  permit: 'public',
  resources: [notes],
});

export default createWorkersHandler(topo('tracing-worker', { notes, show }));
