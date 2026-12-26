import { staticResourceAccessorPreference } from '../rules/static-resource-accessor-preference.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports `ctx.resource()` lookups that could use
 * `resource.from(ctx)`.
 *
 * It also reports external clients constructed inside an implementation.
 */
export const staticResourceAccessorPreferenceTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `const db = resource("db.main", {
  create: () => Result.ok({ source: "factory" }),
});

trail("entity.show", {
  resources: [db],
  implementation: async (_input, ctx) => {
    return Result.ok(db.from(ctx));
  }
})`,
      },
      name: 'Static resource helper access',
    },
  ],
  rule: staticResourceAccessorPreference,
});
