import { noDirectImplementationCall } from '../rules/no-direct-implementation-call.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports direct calls to a trail's `.implementation()`.
 */
export const noDirectImplementationCallTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `const data = await ctx.compose("entity.show", { id: "1" });`,
      },
      name: 'Clean code using ctx.compose instead of .implementation()',
    },
  ],
  rule: noDirectImplementationCall,
});
