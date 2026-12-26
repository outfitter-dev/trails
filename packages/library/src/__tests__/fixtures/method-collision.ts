import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export { check, diagnose, get, ping } from './trails.js';

export const requireMethod = trail('require.method', {
  description: 'A public name that matches the generated method lookup.',
  implementation: () => Result.ok('method'),
  input: z.object({}),
  intent: 'read',
  output: z.string(),
});

export const requireMethod_ = trail('require.method_', {
  description: 'A public name that also occupies the first lookup alias.',
  implementation: () => Result.ok('method alias'),
  input: z.object({}),
  intent: 'read',
  output: z.string(),
});
