import { intentPropagation } from '../rules/intent-propagation.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports read trails that compose a write or destroy
 * trail.
 */
export const intentPropagationTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        knownTrailIds: ['entity.read', 'entity.lookup'],
        sourceCode: `trail('entity.read', {
  intent: 'read',
  composes: ['entity.lookup'],
  implementation: async (_input, ctx) => ctx.compose('entity.lookup', {}),
});

trail('entity.lookup', {
  intent: 'read',
  implementation: async () => Result.ok({}),
});`,
        trailIntentsById: {
          'entity.lookup': 'read',
          'entity.read': 'read',
        },
      },
      name: 'Read trails may compose other read trails',
    },
  ],
  rule: intentPropagation,
});
