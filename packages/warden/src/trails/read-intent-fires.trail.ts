import { readIntentFires } from '../rules/read-intent-fires.js';
import { wrapRule } from './wrap-rule.js';

/** Warden rule trail that reports read trails that declare `fires`. */
export const readIntentFiresTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `const entityLoaded = signal('entity.loaded', { payload: z.object({}) });
trail('entity.read', {
  intent: 'read',
  implementation: async () => Result.ok({}),
});`,
      },
      name: 'Read trails without fires stay quiet',
    },
  ],
  rule: readIntentFires,
});
