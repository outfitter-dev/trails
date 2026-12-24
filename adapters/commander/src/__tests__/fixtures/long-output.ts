import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { surface } from '../../surface.js';

const show = trail('show', {
  implementation: () => Result.ok({ text: 'x'.repeat(5_000_000) }),
  input: z.object({}),
  output: z.object({ text: z.string() }),
});

await surface(topo('long-output', { show }));
