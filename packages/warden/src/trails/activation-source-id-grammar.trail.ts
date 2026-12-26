import type { ActivationSource } from '@ontrails/core';
import { Result, schedule, signal, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { activationSourceIdGrammar } from '../rules/activation-source-id-grammar.js';
import { wrapTopoRule } from './wrap-rule.js';

// `schedule()` rejects this id at compile time, so the source is written out.
const unprefixedSchedule: ActivationSource = {
  cron: '0 3 * * *',
  id: 'nightly.close',
  kind: 'schedule',
};

const unprefixedConsumer = trail('invoice.close', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  on: [unprefixedSchedule],
  output: z.object({ ok: z.boolean() }),
});

const invoicePaid = signal('invoice.paid', {
  from: ['stripe.webhook'],
  payload: z.object({ invoiceId: z.string() }),
});

const scheduledConsumer = trail('invoice.close', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  on: [schedule('schedule.nightly.close', { cron: '0 3 * * *' })],
  output: z.object({ ok: z.boolean() }),
});

/**
 * Warden rule trail that checks schedule, webhook, queue and signal ids.
 *
 * The first three start with their kind. A signal id names the event alone.
 */
export const activationSourceIdGrammarTrail = wrapTopoRule({
  examples: [
    {
      expected: {
        diagnostics: [
          {
            filePath: '<topo>',
            line: 1,
            message:
              'Activation source id "nightly.close" must start with "schedule.". Rename it to "schedule.nightly.close". An id carries the kind of a delivery mechanism, such as a schedule, and a signal is named after the event. See "Activation source IDs" in the lexicon.',
            rule: 'activation-source-id-grammar',
            severity: 'error',
          },
        ],
      },
      input: {
        topo: topo('activation-source-id-unprefixed', { unprefixedConsumer }),
      },
      name: 'A schedule id without its kind is reported',
    },
    {
      expected: { diagnostics: [] },
      input: {
        topo: topo('activation-source-id-clean', {
          invoicePaid,
          scheduledConsumer,
        }),
      },
      name: 'A prefixed schedule and a plain signal are accepted',
    },
  ],
  rule: activationSourceIdGrammar,
});
