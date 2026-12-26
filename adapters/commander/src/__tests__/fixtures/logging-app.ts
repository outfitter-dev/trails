import { outputModePreset } from '@ontrails/cli';
import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { surface } from '../../surface.js';

const greet = trail('greet', {
  implementation: (_input, ctx) => {
    ctx.logger?.trace('greet trace');
    ctx.logger?.debug('greet debug');
    ctx.logger?.info('greet info');
    ctx.logger?.warn('greet warn');
    ctx.logger?.error('greet error');
    ctx.logger?.fatal('greet fatal');
    return Result.ok({ greeting: 'hello' });
  },
  input: z.object({}),
  intent: 'read',
  output: z.object({ greeting: z.string() }),
});

await surface(topo('logging-app', { greet }), {
  presets: [outputModePreset()],
});
