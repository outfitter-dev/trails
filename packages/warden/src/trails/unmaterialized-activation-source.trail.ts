import { Result, schedule, signal, topo, trail, webhook } from '@ontrails/core';
import { z } from 'zod';

import { unmaterializedActivationSource } from '../rules/unmaterialized-activation-source.js';
import { wrapTopoRule } from './wrap-rule.js';

const invoicePaidWebhook = webhook('webhook.invoice.paid', {
  parse: z.object({ invoiceId: z.string() }),
  path: '/webhooks/invoice/paid',
});

const webhookConsumer = trail('invoice.audit-webhook', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ invoiceId: z.string() }),
  on: [invoicePaidWebhook],
  output: z.object({ ok: z.boolean() }),
});

const invoiceCreated = signal('invoice.created', {
  from: ['invoice.create'],
  payload: z.object({ invoiceId: z.string() }),
});

const signalProducer = trail('invoice.create', {
  fires: [invoiceCreated],
  implementation: async (_input, ctx) => {
    await ctx.fire?.(invoiceCreated, { invoiceId: 'inv_1' });
    return Result.ok({ invoiceId: 'inv_1' });
  },
  input: z.object({}),
  output: z.object({ invoiceId: z.string() }),
});

const signalConsumer = trail('invoice.index', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ invoiceId: z.string() }),
  on: [invoiceCreated],
  output: z.object({ ok: z.boolean() }),
});

const scheduleConsumer = trail('invoice.reconcile', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  on: [schedule('schedule.invoice.reconcile', { cron: '0 * * * *' })],
  output: z.object({ ok: z.boolean() }),
});

/**
 * Warden rule trail that reports activation sources that cannot be delivered.
 *
 * Trails can deliver every source kind, so a finding comes from one of the
 * app's deploy providers, such as Cloudflare for a schedule outside UTC.
 */
export const unmaterializedActivationSourceTrail = wrapTopoRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        topo: topo('trl-461-webhook-materialized', { webhookConsumer }),
      },
      name: 'Webhook activation sources are materialized by HTTP',
    },
    {
      expected: { diagnostics: [] },
      input: {
        topo: topo('trl-496-materialized-sources', {
          invoiceCreated,
          scheduleConsumer,
          signalConsumer,
          signalProducer,
          webhookConsumer,
        }),
      },
      name: 'Signal, schedule, and webhook activation sources are materialized',
    },
  ],
  rule: unmaterializedActivationSource,
});
