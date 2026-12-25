import { noSyncResultAssumption } from '../rules/no-sync-result-assumption.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports uses of an `.implementation()` result before
 * it is awaited.
 */
export const noSyncResultAssumptionTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `const result = await myTrail.implementation(input, ctx);
if (result.isOk()) {
  console.log(result.value);
}`,
      },
      name: 'Properly awaited .implementation() call',
    },
  ],
  rule: noSyncResultAssumption,
});
