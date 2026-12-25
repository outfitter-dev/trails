import { wardenExportSymmetry } from '../rules/warden-export-symmetry.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports Warden rules and exported rule trails that do
 * not match up.
 */
export const wardenExportSymmetryTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'packages/other-pkg/src/index.ts',
        sourceCode: `export { somethingElse } from './other.js';\n`,
      },
      name: 'Ignores files outside the warden barrel',
    },
  ],
  rule: wardenExportSymmetry,
});
