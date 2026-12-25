import { contextNoSurfaceTypes } from '../rules/context-no-surface-types.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports trail files that import surface-specific
 * modules or types.
 */
export const contextNoSurfaceTypesTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `import { trail, Result } from "@ontrails/core";
trail("entity.show", {
  implementation: async (input, ctx) => {
    return Result.ok({ name: "test" });
  }
})`,
      },
      name: 'Clean trail without surface imports',
    },
  ],
  rule: contextNoSurfaceTypes,
});
