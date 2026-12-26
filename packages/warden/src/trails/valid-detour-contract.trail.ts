import { ConflictError, Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { validDetourContract } from '../rules/valid-detour-contract.js';
import { wrapTopoRule } from './wrap-rule.js';

const validTrail = trail('entity.save', {
  detours: [
    {
      on: ConflictError,
      recover: async () => {
        const result = await Promise.resolve(Result.ok({ ok: true }));
        return result;
      },
    },
  ],
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
});

const invalidContractTrail = {
  ...validTrail,
  detours: [
    {
      on: 'ConflictError',
      recover: 'not a function',
    },
  ],
} as unknown as typeof validTrail;

/**
 * Warden rule trail that reports detours without an error class in `on` or a
 * callable `recover`.
 */
export const validDetourContractTrail = wrapTopoRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        topo: topo('trl-380-valid-detour-contract', { validTrail }),
      },
      name: 'Detours with an error constructor and recover function stay clean',
    },
    {
      expected: {
        diagnostics: [
          {
            filePath: '<topo>',
            line: 1,
            message:
              'Trail "entity.save" detour[0] must declare an error constructor in on:. Received ConflictError. Pass the error class itself, such as on: TimeoutError — not an error instance, a string name, or an error category.',
            rule: 'valid-detour-contract',
            severity: 'error',
          },
          {
            filePath: '<topo>',
            line: 1,
            message:
              'Trail "entity.save" detour[0] must declare a callable recover function. Expected recover: (attempt, ctx) => Promise<Result<...>>; inspect attempt.error for the matched error and return Result.err(...) for unrecoverable cases.',
            rule: 'valid-detour-contract',
            severity: 'error',
          },
        ],
      },
      input: {
        topo: topo('trl-380-invalid-detour-contract', {
          invalidContractTrail,
        } as Record<string, unknown>),
      },
      name: 'Malformed detour contracts emit diagnostics',
    },
  ],
  rule: validDetourContract,
});
