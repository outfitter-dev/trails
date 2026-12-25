import { noThrowInImplementation } from '../rules/no-throw-in-implementation.js';
import { wrapRule } from './wrap-rule.js';

/** Warden rule trail that reports `throw` statements in implementations. */
export const noThrowInImplementationTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `trail("entity.show", {
  implementation: async (input, ctx) => {
    return Result.ok({ name: "test" });
  }
})`,
      },
      name: 'Clean implementation without throw',
    },
  ],
  rule: noThrowInImplementation,
});
