import { draftVisibleDebt } from '../rules/draft-visible-debt.js';
import { wrapRule } from './wrap-rule.js';

/** Warden rule trail that reports draft ids that remain in source. */
export const draftVisibleDebtTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'clean.ts',
        sourceCode: `export const id = "notes.list";`,
      },
      name: 'File without draft ids emits no visible-debt diagnostics',
    },
  ],
  rule: draftVisibleDebt,
});
