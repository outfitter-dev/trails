import { noThrowInDetourRecover } from '../rules/no-throw-in-detour-recover.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports `throw` statements in detour `recover`
 * functions.
 */
export const noThrowInDetourRecoverTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `trail("entity.save", {
  detours: [
    {
      on: ConflictError,
      recover: async () => Result.ok({ recovered: true }),
    },
  ],
  implementation: () => Result.err(new ConflictError("conflict")),
})`,
      },
      name: 'Detour recover without throw',
    },
  ],
  rule: noThrowInDetourRecover,
});
