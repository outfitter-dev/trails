import { topo } from '@ontrails/core';
import { deriveTopoGraph } from '@ontrails/topography';

import { deprecationWithoutGuidance } from '../rules/trail-versioning-topo.js';
import { wrapTopoRule } from './wrap-rule.js';

const emptyTopo = topo('deprecation-without-guidance-clean', {});

/**
 * Warden rule trail that reports deprecated trail versions with no successor,
 * migration, or note.
 */
export const deprecationWithoutGuidanceTrail = wrapTopoRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        graph: deriveTopoGraph(emptyTopo),
        topo: emptyTopo,
      },
      name: 'No deprecated version entries passes',
    },
  ],
  rule: deprecationWithoutGuidance,
});
