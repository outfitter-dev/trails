import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { duplicatePublicContract } from '../rules/duplicate-public-contract.js';
import { wrapTopoRule } from './wrap-rule.js';

const sharedInput = z.object({ target: z.string() });
const sharedOutput = z.object({ ok: z.boolean() });

const canonicalTrail = trail('survey.diff', {
  implementation: () => Result.ok({ ok: true }),
  input: sharedInput,
  output: sharedOutput,
});

const duplicateTrail = trail('diff', {
  implementation: () => Result.ok({ ok: true }),
  input: sharedInput,
  output: sharedOutput,
});

/**
 * Warden rule trail that reports public trails that share the same contract
 * under different ids.
 */
export const duplicatePublicContractTrail = wrapTopoRule({
  examples: [
    {
      expected: {
        diagnostics: [
          {
            filePath: '<topo>',
            line: 1,
            message:
              'Likely duplicate public trail contracts "diff", "survey.diff" share the same input, output, intent, permits, resources, entities, composes, signals, detours, and authored meta. Keep one contract with aliases/input mappings, compose a distinct wrapper, or declare real semantic facts in meta (for example, correspondenceFact: "read" versus "ack") when these public contracts are distinct.',
            rule: 'duplicate-public-contract',
            severity: 'warn',
          },
        ],
      },
      input: {
        topo: topo('duplicate-public-contract', {
          canonicalTrail,
          duplicateTrail,
        }),
      },
      name: 'Duplicate public surface contracts are coached',
    },
  ],
  rule: duplicatePublicContract,
});
