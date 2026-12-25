import { exampleValid } from '../rules/example-valid.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports entity examples that do not match the entity
 * schema.
 */
export const exampleValidTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'entities.ts',
        sourceCode: `const user = entity("user", {
  id: z.string().uuid(),
  name: z.string(),
}, {
  examples: [{
    id: "550e8400-e29b-41d4-a716-446655440000",
    name: "Ada",
  }],
  identity: "id",
});`,
      },
      name: 'Entity examples validate against their schema',
    },
  ],
  rule: exampleValid,
});
