import { Result, topo, trail, webhook } from '@ontrails/core';
import { z } from 'zod';

import { webhookRouteCollision } from '../rules/webhook-route-collision.js';
import { wrapTopoRule } from './wrap-rule.js';

const paymentWebhook = webhook('webhook.payment.received', {
  parse: z.object({ paymentId: z.string() }),
  path: '/webhooks/payment',
});

const paymentReceiver = trail('payment.receive', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ paymentId: z.string() }),
  on: [paymentWebhook],
  output: z.object({ ok: z.boolean() }),
});

const directRoute = trail('webhooks.payment', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
});

/**
 * Warden rule trail that reports webhook routes that collide with each other or
 * with a trail route.
 */
export const webhookRouteCollisionTrail = wrapTopoRule({
  examples: [
    {
      expected: {
        diagnostics: [
          {
            filePath: '<topo>',
            line: 1,
            message:
              'HTTP webhook route collision on POST /webhooks/payment: derived trail route "webhooks.payment", webhook source "webhook.payment.received" on trail "payment.receive". Give each webhook source a distinct method/path pair; if a derived trail route is part of the collision, change the webhook path or rename the trail so its derived route differs.',
            rule: 'webhook-route-collision',
            severity: 'error',
          },
        ],
      },
      input: {
        topo: topo('trl-461-webhook-route-collision', {
          directRoute,
          paymentReceiver,
        }),
      },
      name: 'Webhook route colliding with a derived direct HTTP route',
    },
  ],
  rule: webhookRouteCollision,
});
