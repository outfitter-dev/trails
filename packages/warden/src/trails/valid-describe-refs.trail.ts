import { validDescribeRefs } from '../rules/valid-describe-refs.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports `@see` references in schema descriptions that
 * name no known trail.
 */
export const validDescribeRefsTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `const schema = z.object({
  name: z.string().describe("User display name"),
});`,
      },
      name: 'Describe without @see refs',
    },
  ],
  rule: validDescribeRefs,
});
