import { governedVocabularyPermutationWatch } from '../rules/governed-vocabulary-permutation-watch.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports unclassified forms of a retired term found in
 * Regrade history.
 */
export const governedVocabularyPermutationWatchTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'packages/example/src/trails/play.ts',
        sourceCode: 'const entityId = "track";\n',
      },
      name: 'Project history watch runs at the project boundary',
    },
  ],
  rule: governedVocabularyPermutationWatch,
});
