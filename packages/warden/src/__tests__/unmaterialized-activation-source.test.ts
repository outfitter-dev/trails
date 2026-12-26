import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  Result,
  queue,
  schedule,
  signal,
  topo,
  trail,
  webhook,
} from '@ontrails/core';
import { z } from 'zod';

import type { DeployProviderOverlay } from '@ontrails/deploy';

import { runWarden } from '../cli.js';
import { unmaterializedActivationSource } from '../rules/unmaterialized-activation-source.js';
import { runTopoAwareWardenTrails } from '../trails/run.js';

const webhookSource = webhook('webhook.invoice.paid', {
  parse: z.object({ invoiceId: z.string() }),
  path: '/webhooks/invoice/paid',
});

const webhookConsumer = trail('invoice.audit-webhook', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ invoiceId: z.string() }),
  on: [webhookSource],
  output: z.object({ ok: z.boolean() }),
});

const created = signal('invoice.created', {
  from: ['invoice.create'],
  payload: z.object({ invoiceId: z.string() }),
});

const signalProducer = trail('invoice.create', {
  fires: [created],
  implementation: () => Result.ok({ invoiceId: 'inv_1' }),
  input: z.object({}),
  output: z.object({ invoiceId: z.string() }),
});

const signalConsumer = trail('invoice.index', {
  implementation: () => Result.ok({ ok: true }),
  input: z.object({ invoiceId: z.string() }),
  on: [created],
  output: z.object({ ok: z.boolean() }),
});

/** A provider that runs every schedule in UTC, as Cloudflare does. */
const utcOnlyOverlay: DeployProviderOverlay = {
  deployProvider: {
    checkFacts: ({ facts }) =>
      Result.ok(
        facts.triggers.schedules
          .filter(({ timezone }) => timezone !== undefined)
          .map(({ sourceId, timezone }) => ({
            code: 'trigger-unrealizable',
            fact: { family: 'trigger', id: sourceId },
            message: `Schedule "${sourceId}" uses timezone "${timezone}".`,
            severity: 'error',
          }))
      ),
    engine: {
      bin: 'ship',
      build: () => ['build'],
      deploy: () => ['deploy'],
      installSpec: 'ship@1',
      outputDirectory: 'dist',
      outputFile: 'dist/output.json',
      signIn: ['login'],
    },
    id: 'acme',
    verifyOutput: () => Promise.resolve(Result.ok({ status: 'absent' })),
  },
  derive: () => ({}),
  namespace: 'deploy.acme',
  schema: z.object({}),
};

const scheduledTopo = (timezone?: string) => {
  const source = schedule('schedule.nightly', { cron: '0 3 * * *', timezone });
  const contract = {
    implementation: () => Result.ok({}),
    input: z.object({}),
    on: [source],
    output: z.object({}),
  };
  return topo('scheduled-app', {
    archive: trail('invoice.archive', contract),
    reconcile: trail('invoice.reconcile', contract),
  });
};

describe('unmaterialized-activation-source', () => {
  test('reports a schedule the deploy provider cannot run, once per source', async () => {
    const rootDir = mkdtempSync(join(tmpdir(), 'warden-provider-schedule-'));
    const check = async (
      timezone: string | undefined,
      overlays: readonly DeployProviderOverlay[]
    ) => {
      const report = await runWarden({
        rootDir,
        topos: [{ overlays, topo: scheduledTopo(timezone) }],
      });
      return report.diagnostics.filter(
        ({ rule }) => rule === 'unmaterialized-activation-source'
      );
    };

    try {
      const found = await check('Europe/Paris', [utcOnlyOverlay]);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({
        message: expect.stringMatching(/Europe\/Paris.*deploys to "acme"/),
        severity: 'warn',
      });

      // The same app is fine without that provider, or in a zone it can run.
      expect(await check('Europe/Paris', [])).toEqual([]);
      expect(await check(undefined, [utcOnlyOverlay])).toEqual([]);
    } finally {
      rmSync(rootDir, { force: true, recursive: true });
    }
  });

  test('the rule trails ask the deploy provider too', async () => {
    const find = async (overlays?: readonly DeployProviderOverlay[]) => {
      const diagnostics = await runTopoAwareWardenTrails(
        scheduledTopo('Europe/Paris'),
        { overlays }
      );
      return diagnostics.filter(
        ({ rule }) => rule === 'unmaterialized-activation-source'
      );
    };

    expect(await find([utcOnlyOverlay])).toHaveLength(1);
    expect(await find()).toEqual([]);
  });

  test('the rule trails report a provider check that could not run', async () => {
    const diagnostics = await runTopoAwareWardenTrails(scheduledTopo(), {
      overlays: [
        {
          ...utcOnlyOverlay,
          derive: () => {
            throw new Error('no facts');
          },
        },
      ],
    });

    expect(
      diagnostics.filter(
        ({ rule }) => rule === 'unmaterialized-activation-source'
      )
    ).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('no facts'),
        severity: 'error',
      }),
    ]);
  });

  test('stays quiet for webhook sources now that HTTP materializes them', async () => {
    const notifyConsumer = trail('invoice.notify-webhook', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ invoiceId: z.string() }),
      on: [
        {
          source: webhookSource,
          where: (payload) => payload.invoiceId.startsWith('inv_'),
        },
      ],
      output: z.object({ ok: z.boolean() }),
    });

    const diagnostics = await unmaterializedActivationSource.checkTopo(
      topo('unmaterialized-webhook', {
        notifyConsumer,
        webhookConsumer,
      })
    );

    expect(diagnostics).toEqual([]);
  });

  test('stays quiet for queue, schedule, signal, and webhook activation sources', async () => {
    const queueConsumer = trail('invoice.queue-consume', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ invoiceId: z.string() }),
      on: [
        queue('queue.invoice.paid', {
          parse: z.object({ invoiceId: z.string() }),
          queue: 'invoice-paid',
        }),
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const scheduleConsumer = trail('invoice.reconcile', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [schedule('schedule.invoice.reconcile', { cron: '0 * * * *' })],
      output: z.object({ ok: z.boolean() }),
    });

    const diagnostics = await unmaterializedActivationSource.checkTopo(
      topo('materialized-sources', {
        created,
        queueConsumer,
        scheduleConsumer,
        signalConsumer,
        signalProducer,
        webhookConsumer,
      })
    );

    expect(diagnostics).toEqual([]);
  });

  test('keeps source kind in the materialization key', async () => {
    const sameIdWebhook = webhook('webhook.shared.source', {
      parse: z.object({ id: z.string() }),
      path: '/webhooks/shared',
    });
    const sameIdSignal = signal('webhook.shared.source', {
      from: ['shared.producer'],
      payload: z.object({ id: z.string() }),
    });
    const webhookTrail = trail('shared.webhook-consumer', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ id: z.string() }),
      on: [sameIdWebhook],
      output: z.object({ ok: z.boolean() }),
    });
    const signalTrail = trail('shared.signal-consumer', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ id: z.string() }),
      on: [sameIdSignal],
      output: z.object({ ok: z.boolean() }),
    });
    const producer = trail('shared.producer', {
      fires: [sameIdSignal],
      implementation: () => Result.ok({ id: 's1' }),
      input: z.object({}),
      output: z.object({ id: z.string() }),
    });

    const diagnostics = await unmaterializedActivationSource.checkTopo(
      topo('materialization-source-kinds', {
        producer,
        sameIdSignal,
        signalTrail,
        webhookTrail,
      })
    );

    expect(diagnostics).toEqual([]);
  });

  test('runWarden does not warn for webhook sources once materialized', async () => {
    const rootDir = mkdtempSync(
      join(tmpdir(), 'warden-unmaterialized-source-')
    );

    try {
      const report = await runWarden({
        rootDir,
        topo: topo('unmaterialized-webhook', { webhookConsumer }),
      });

      expect(
        report.diagnostics.some(
          (diagnostic) => diagnostic.rule === 'unmaterialized-activation-source'
        )
      ).toBe(false);
      expect(report.warnCount).toBe(
        report.diagnostics.filter(
          (diagnostic) => diagnostic.severity === 'warn'
        ).length
      );
    } finally {
      rmSync(rootDir, { force: true, recursive: true });
    }
  });

  test('runWarden source-only runs skip topo-aware materializer checks', async () => {
    const rootDir = mkdtempSync(
      join(tmpdir(), 'warden-unmaterialized-source-only-')
    );

    try {
      const report = await runWarden({ rootDir });

      expect(
        report.diagnostics.some(
          (diagnostic) => diagnostic.rule === 'unmaterialized-activation-source'
        )
      ).toBe(false);
    } finally {
      rmSync(rootDir, { force: true, recursive: true });
    }
  });
});
