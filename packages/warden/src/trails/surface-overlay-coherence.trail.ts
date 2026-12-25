import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { surfaceOverlayCoherence } from '../rules/surface-overlay-coherence.js';
import { wrapTopoRule } from './wrap-rule.js';

const listTrail = trail('gear.list', {
  implementation: () => Result.ok([]),
  input: z.object({}),
  output: z.array(z.string()),
});

/**
 * Warden rule trail that reports surface overlay bindings that match no trail,
 * overlap, or shadow an entry.
 *
 * It also reports terminal UI settings that name an unknown trail or a
 * shortcut that cannot be used.
 */
export const surfaceOverlayCoherenceTrail = wrapTopoRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        topo: topo('surface-overlay-coherence', { listTrail }),
      },
      name: 'Topo without a serialized surfaces overlay stays quiet',
    },
  ],
  rule: surfaceOverlayCoherence,
});
