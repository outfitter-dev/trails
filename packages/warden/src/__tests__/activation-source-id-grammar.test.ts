import { describe, expect, test } from 'bun:test';

import {
  queue,
  resource,
  Result,
  schedule,
  signal,
  topo,
  trail,
  webhook,
} from '@ontrails/core';
import type { ActivationSource } from '@ontrails/core';
import { store } from '@ontrails/store';
import { jsonFile } from '@ontrails/store/jsonfile';
import { z } from 'zod';

import { activationSourceIdGrammar } from '../rules/activation-source-id-grammar.js';

const payload = z.object({ id: z.string() });

const consumerOf = (id: string, source: ActivationSource) =>
  trail(id, {
    implementation: () => Result.ok({ ok: true }),
    input: z.object({}),
    on: [source],
    output: z.object({ ok: z.boolean() }),
  });

const messagesFor = async (
  modules: Parameters<typeof topo>[1]
): Promise<readonly string[]> => {
  const diagnostics = await activationSourceIdGrammar.checkTopo(
    topo('id-grammar', modules)
  );
  return diagnostics.map((diagnostic) => diagnostic.message);
};

describe('activation-source-id-grammar', () => {
  test('accepts prefixed delivery sources and a plain signal', async () => {
    expect(
      await messagesFor({
        paid: signal('invoice.paid', { payload }),
        queued: consumerOf('invoice.queue', {
          ...queue('queue.invoices', { parse: payload }),
        }),
        scheduled: consumerOf(
          'invoice.schedule',
          schedule('schedule.invoices', { cron: '0 3 * * *' })
        ),
        webhooked: consumerOf(
          'invoice.webhook',
          webhook('webhook.invoices', { parse: payload, path: '/invoices' })
        ),
      })
    ).toEqual([]);
  });

  test('reports a schedule, webhook or queue id without its kind', async () => {
    const messages = await messagesFor({
      queued: consumerOf('invoice.queue', {
        ...queue('queue.invoices', { parse: payload }),
        id: 'invoices.queued',
      }),
      scheduled: consumerOf('invoice.schedule', {
        ...schedule('schedule.invoices', { cron: '0 3 * * *' }),
        id: 'invoices.nightly',
      }),
      webhooked: consumerOf('invoice.webhook', {
        ...webhook('webhook.invoices', { parse: payload, path: '/invoices' }),
        id: 'invoices.received',
      }),
    });

    expect(messages).toHaveLength(3);
    expect(messages[0]).toContain('"schedule.invoices.nightly"');
    expect(messages[1]).toContain('"queue.invoices.queued"');
    expect(messages[2]).toContain('"webhook.invoices.received"');
  });

  test('reports a signal id that starts with signal', async () => {
    // A computed id is a plain string, so the builder's type cannot see it.
    const id = ['signal', 'invoice', 'paid'].join('.');
    const messages = await messagesFor({ paid: signal(id, { payload }) });

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Rename it to "invoice.paid"');
  });

  test('accepts the signals of a store whose resource id starts with signal', async () => {
    const audit = jsonFile(
      store({
        entries: {
          generated: ['id'],
          identity: 'id',
          schema: z.object({ id: z.string(), title: z.string() }),
        },
      }),
      { dir: '/unused', id: 'signal.audit' }
    );
    const app = topo('id-grammar', { audit });

    expect(app.listSignals().map(({ id }) => id)).toContain(
      'signal.audit:entries.created'
    );
    expect(await messagesFor({ audit })).toEqual([]);
    expect(
      await messagesFor({
        audit,
        paid: signal('signal.audit:paid', { payload }),
      })
    ).toHaveLength(1);
  });

  test('reports a hand-written signal that a resource owns', async () => {
    const audit = resource('signal.audit', {
      create: () => Result.ok({}),
      signals: [signal('signal.audit:entries.created', { payload })],
    });

    expect(await messagesFor({ audit })).toHaveLength(1);
  });

  test('reports a source once when several trails share it', async () => {
    const shared = {
      ...schedule('schedule.invoices', { cron: '0 3 * * *' }),
      id: 'invoices.nightly',
    };

    expect(
      await messagesFor({
        close: consumerOf('invoice.close', shared),
        remind: consumerOf('invoice.remind', shared),
      })
    ).toHaveLength(1);
  });
});
