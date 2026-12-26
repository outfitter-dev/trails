import { onReferencesExist } from '../rules/on-references-exist.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports trails whose `on` names a signal with no known
 * definition.
 */
export const onReferencesExistTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'consumer.ts',
        knownSignalIds: ['entity.created'],
        knownTrailIds: ['notify'],
        sourceCode: `trail("notify", {
  on: ["entity.created"],
  implementation: async (input, ctx) => Result.ok({}),
})`,
      },
      name: 'Resolved on: reference',
    },
  ],
  rule: onReferencesExist,
});
