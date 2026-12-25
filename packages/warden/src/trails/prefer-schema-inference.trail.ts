import { preferSchemaInference } from '../rules/prefer-schema-inference.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports field overrides that only repeat what the
 * input schema already says.
 */
export const preferSchemaInferenceTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `trail("entity.show", {
  input: z.object({ name: z.string() }),
  implementation: async (input, ctx) => {
    return Result.ok({ name: input.name });
  }
})`,
      },
      name: 'Trail without redundant field overrides',
    },
  ],
  rule: preferSchemaInference,
});
