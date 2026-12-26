// Compile-time checks: `tsc` covers this file, because the package typecheck
// leaves `*.test.ts` files out.
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { blob } from './resource.js';

const declared = blob('files');

export const typeCheckDeclaredResource = trail('type-check.declared', {
  implementation: (_input, ctx) => {
    declared.from(ctx);
    return Result.ok({});
  },
  input: z.object({}),
  output: z.object({}),
  resources: [declared],
});
