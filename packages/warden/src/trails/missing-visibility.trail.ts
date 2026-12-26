import { missingVisibility } from '../rules/missing-visibility.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports public trails that only work when another
 * trail composes them.
 */
export const missingVisibilityTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        composeTargetTrailIds: ['entity.resolve'],
        filePath: 'clean.ts',
        knownTrailIds: ['entity.resolve'],
        sourceCode: `trail('entity.resolve', {
  visibility: 'internal',
  composeInput: z.object({ forkedFrom: z.string() }),
  implementation: async () => Result.ok({}),
});`,
      },
      name: 'Composition-only trails stay quiet when already internal',
    },
  ],
  rule: missingVisibility,
});
