import { describe, expect, spyOn, test } from 'bun:test';
import { z } from 'zod';

import type { ActivationProvenance } from '../activation-provenance.js';
import type { Layer } from '../layer.js';
import type {
  ScheduleCronFactory,
  ScheduleCronHandler,
  ScheduleCronJob,
  ScheduleCronOptions,
  ScheduleRuntimeRunRecord,
} from '../schedule-runtime.js';
import { createTrailContext } from '../context.js';
import { ValidationError } from '../errors.js';
import { clearTraceSink, registerTraceSink } from '../tracing.js';
import type { TraceRecord, TraceSink } from '../tracing.js';
import { Result } from '../result.js';
import { resource } from '../resource.js';
import { createScheduleRuntime } from '../schedule-runtime.js';
import { schedule } from '../schedule.js';
import { topo } from '../topo.js';
import { trail } from '../trail.js';

interface FakeCronEntry extends ScheduleCronJob {
  readonly handler: ScheduleCronHandler;
  readonly stopped: boolean;
  readonly unrefCalls: number;
  trigger(): Promise<void>;
}

const createFakeCron = (): {
  readonly entries: FakeCronEntry[];
  readonly factory: ScheduleCronFactory;
} => {
  const entries: FakeCronEntry[] = [];
  const factory: ScheduleCronFactory = (cron, handler) => {
    let stopped = false;
    let unrefCalls = 0;
    const entry: FakeCronEntry = {
      cron,
      handler,
      stop() {
        stopped = true;
        return entry;
      },
      get stopped() {
        return stopped;
      },
      async trigger() {
        await handler();
      },
      unref() {
        unrefCalls += 1;
        return entry;
      },
      get unrefCalls() {
        return unrefCalls;
      },
    };
    entries.push(entry);
    return entry;
  };
  return { entries, factory };
};

const scheduleRuntimeId = (name: string): string =>
  `schedule.runtime.${name}.${Bun.randomUUIDv7()}`;

const createCapturingSink = (records: TraceRecord[]): TraceSink => ({
  write(record) {
    records.push(record);
  },
});

const findTraceRecord = (
  records: readonly TraceRecord[],
  predicate: (record: TraceRecord) => boolean,
  label: string
): TraceRecord => {
  const record = records.find(predicate);
  if (record === undefined) {
    throw new Error(`Expected ${label} trace record`);
  }
  return record;
};

describe('createScheduleRuntime()', () => {
  test('keeps topo construction and runtime creation inert until start', async () => {
    const fakeCron = createFakeCron();
    const worker = trail('billing.close', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({ olderThanDays: z.number() }),
      on: [
        schedule('schedule.billing.close', {
          cron: '0 2 * * *',
          input: { olderThanDays: 90 },
        }),
      ],
      output: z.object({ ok: z.boolean() }),
    });

    const graph = topo('billing', { worker });
    const runtime = createScheduleRuntime(graph, { cron: fakeCron.factory });

    expect(fakeCron.entries).toHaveLength(0);

    const started = await runtime.start();

    expect(started.isOk()).toBe(true);
    expect(started.unwrap()).toEqual({
      registered: [
        {
          cron: '0 2 * * *',
          sourceId: 'schedule.billing.close',
          trailId: 'billing.close',
        },
      ],
      warnings: [],
    });
    expect(fakeCron.entries).toHaveLength(1);
    expect(fakeCron.entries[0]?.cron).toBe('0 2 * * *');
  });

  test('manual fake ticks run the target trail with source input', async () => {
    const fakeCron = createFakeCron();
    const seenInputs: unknown[] = [];
    const worker = trail('data.archive-old', {
      implementation: (input) => {
        seenInputs.push(input);
        return Result.ok({ archived: true });
      },
      input: z.object({ olderThanDays: z.number() }),
      on: [
        schedule('schedule.data.archive-old', {
          cron: '0 2 * * *',
          input: { olderThanDays: 90 },
        }),
      ],
      output: z.object({ archived: z.boolean() }),
    });
    const graph = topo('archive', { worker });
    const runtime = createScheduleRuntime(graph, { cron: fakeCron.factory });

    await runtime.start();
    await fakeCron.entries[0]?.trigger();

    expect(seenInputs).toEqual([{ olderThanDays: 90 }]);
  });

  test('scheduled runs seed activation provenance on context and run records', async () => {
    const fakeCron = createFakeCron();
    const activations: ActivationProvenance[] = [];
    const records: ScheduleRuntimeRunRecord[] = [];
    const worker = trail('provenance.run', {
      implementation: (_input, ctx) => {
        if (ctx.activation !== undefined) {
          activations.push(ctx.activation);
        }
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [
        schedule('schedule.provenance', {
          cron: '0 3 * * *',
          timezone: 'UTC',
        }),
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('schedule-provenance', { worker });
    const runtime = createScheduleRuntime(graph, {
      cron: fakeCron.factory,
      onRun: (record) => {
        records.push(record);
      },
    });

    await runtime.start();
    await fakeCron.entries[0]?.trigger();

    expect(activations).toHaveLength(1);
    expect(records).toHaveLength(1);
    const [activation] = activations;
    const [record] = records;
    expect(activation?.fireId).toBeString();
    expect(activation?.parentFireId).toBeUndefined();
    expect(activation?.rootFireId).toBe(activation?.fireId);
    expect(activation?.source).toEqual({
      cron: '0 3 * * *',
      id: 'schedule.provenance',
      kind: 'schedule',
      timezone: 'UTC',
    });
    expect(record?.activation).toEqual(activation);
    expect(record).toMatchObject({
      sourceId: 'schedule.provenance',
      status: 'ok',
      trailId: 'provenance.run',
    });
  });

  test('scheduled runs emit activation trace records parented to trail execution', async () => {
    const fakeCron = createFakeCron();
    const records: TraceRecord[] = [];
    const worker = trail('provenance.trace', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [
        schedule('schedule.provenance.trace', {
          cron: '0 3 * * *',
          timezone: 'UTC',
        }),
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('schedule-provenance-trace', { worker });
    const runtime = createScheduleRuntime(graph, { cron: fakeCron.factory });
    registerTraceSink(createCapturingSink(records));

    try {
      await runtime.start();
      await fakeCron.entries[0]?.trigger();

      const activation = findTraceRecord(
        records,
        (entry) =>
          entry.kind === 'activation' && entry.name === 'activation.scheduled',
        'activation.scheduled'
      );
      const trailRecord = findTraceRecord(
        records,
        (entry) =>
          entry.kind === 'trail' && entry.trailId === 'provenance.trace',
        'provenance.trace'
      );
      expect(trailRecord.parentId).toBe(activation.id);
      expect(trailRecord.traceId).toBe(activation.traceId);
      expect(trailRecord.rootId).toBe(activation.rootId);
      expect(activation.attrs).toMatchObject({
        'trails.activation.source.cron': '0 3 * * *',
        'trails.activation.source.id': 'schedule.provenance.trace',
        'trails.activation.source.kind': 'schedule',
        'trails.activation.source.timezone': 'UTC',
        'trails.activation.target_trail.id': 'provenance.trace',
      });
      expect(trailRecord.attrs['trails.activation.fire_id']).toBe(
        activation.attrs['trails.activation.fire_id']
      );
    } finally {
      clearTraceSink();
    }
  });

  test('stop cancels cron handles and ignores ticks after stop', async () => {
    const fakeCron = createFakeCron();
    const seenInputs: unknown[] = [];
    const worker = trail('heartbeat.run', {
      implementation: (input) => {
        seenInputs.push(input);
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [schedule('schedule.heartbeat', { cron: '*/5 * * * *' })],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('heartbeat', { worker });
    const runtime = createScheduleRuntime(graph, { cron: fakeCron.factory });

    await runtime.start();
    const stopped = await runtime.stop();
    await fakeCron.entries[0]?.trigger();

    expect(stopped.isOk()).toBe(true);
    expect(stopped.unwrap().stopped).toEqual([
      {
        cron: '*/5 * * * *',
        sourceId: 'schedule.heartbeat',
        trailId: 'heartbeat.run',
      },
    ]);
    expect(fakeCron.entries[0]?.stopped).toBe(true);
    expect(seenInputs).toEqual([]);
  });

  test('stop waits for in-flight scheduled trails before draining resources', async () => {
    const fakeCron = createFakeCron();
    const canFinish = Promise.withResolvers<undefined>();
    const startedRun = Promise.withResolvers<undefined>();
    const events: string[] = [];
    const db = resource(scheduleRuntimeId('db'), {
      create: () => {
        events.push('create');
        return Result.ok({ label: 'db' });
      },
      dispose: (instance) => {
        events.push(`dispose:${instance.label}`);
      },
    });
    const worker = trail('resource.cleanup', {
      implementation: async (_input, ctx) => {
        db.from(ctx);
        events.push('run:start');
        startedRun.resolve();
        await canFinish.promise;
        events.push('run:end');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [schedule('schedule.resource.cleanup', { cron: '0 * * * *' })],
      output: z.object({ ok: z.boolean() }),
      resources: [db],
    });
    const graph = topo('resource-cleanup', { db, worker });
    const runtime = createScheduleRuntime(graph, { cron: fakeCron.factory });

    await runtime.start();
    const tick = fakeCron.entries[0]?.trigger();
    await startedRun.promise;
    const stopping = runtime.stop();

    expect(fakeCron.entries[0]?.stopped).toBe(true);
    expect(events).toEqual(['create', 'run:start']);

    canFinish.resolve();
    const stopped = await stopping;
    await tick;

    expect(stopped.isOk()).toBe(true);
    expect(stopped.unwrap()).toMatchObject({
      resources: { disposed: [db.id], evicted: [db.id] },
      settledRuns: 1,
    });
    expect(events).toEqual(['create', 'run:start', 'run:end', 'dispose:db']);
  });

  test('stop reports drain context failures without getting stuck stopping', async () => {
    const fakeCron = createFakeCron();
    const worker = trail('drain-context.run', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [schedule('schedule.drain-context', { cron: '0 * * * *' })],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('drain-context', { worker });
    const runtime = createScheduleRuntime(graph, {
      createContext: () => {
        throw new Error('drain context failed');
      },
      cron: fakeCron.factory,
    });

    const started = await runtime.start();
    const stopped = await runtime.stop();
    const stoppedAgain = await runtime.stop();

    expect(started.isOk()).toBe(true);
    expect(stopped.isErr()).toBe(true);
    if (!stopped.isErr()) {
      return;
    }
    expect(stopped.error.message).toBe('Schedule runtime stop failed');
    expect(stopped.error.cause).toBeInstanceOf(Error);
    expect((stopped.error.cause as Error | undefined)?.message).toBe(
      'drain context failed'
    );
    expect(runtime.state()).toBe('stopped');
    expect(fakeCron.entries[0]?.stopped).toBe(true);
    expect(stoppedAgain.isOk()).toBe(true);
  });

  test('failed scheduled trail results are reported and later ticks continue', async () => {
    const fakeCron = createFakeCron();
    const records: ScheduleRuntimeRunRecord[] = [];
    let calls = 0;
    const worker = trail('flaky.run', {
      implementation: () => {
        calls += 1;
        return calls === 1
          ? Result.err(new ValidationError('first run failed'))
          : Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [schedule('schedule.flaky', { cron: '* * * * *' })],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('flaky', { worker });
    const runtime = createScheduleRuntime(graph, {
      cron: fakeCron.factory,
      onRun: (record) => {
        records.push(record);
      },
    });

    await runtime.start();
    await fakeCron.entries[0]?.trigger();
    await fakeCron.entries[0]?.trigger();

    expect(calls).toBe(2);
    expect(records.map((record) => record.status)).toEqual(['err', 'ok']);
    expect(records[0]?.result?.isErr()).toBe(true);
    expect(records[1]?.result?.isOk()).toBe(true);
  });

  test('multiple trails using the same schedule source each register and run', async () => {
    const fakeCron = createFakeCron();
    const runs: string[] = [];
    const sharedSchedule = schedule('schedule.shared', {
      cron: '*/15 * * * *',
    });
    const first = trail('shared.first', {
      implementation: () => {
        runs.push('first');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [sharedSchedule],
      output: z.object({ ok: z.boolean() }),
    });
    const second = trail('shared.second', {
      implementation: () => {
        runs.push('second');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [sharedSchedule],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('shared', { first, second });
    const runtime = createScheduleRuntime(graph, { cron: fakeCron.factory });

    const started = await runtime.start();
    await fakeCron.entries[0]?.trigger();
    await fakeCron.entries[1]?.trigger();

    expect(started.unwrap().registered).toEqual([
      {
        cron: '*/15 * * * *',
        sourceId: 'schedule.shared',
        trailId: 'shared.first',
      },
      {
        cron: '*/15 * * * *',
        sourceId: 'schedule.shared',
        trailId: 'shared.second',
      },
    ]);
    expect(runs).toEqual(['first', 'second']);
  });

  test('warns when a custom cron factory cannot take the schedule timezone', async () => {
    const fakeCron = createFakeCron();
    const warnings: unknown[] = [];
    const worker = trail('timezone.run', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [
        schedule('schedule.timezone', {
          cron: '0 9 * * *',
          timezone: 'America/New_York',
        }),
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('timezone', { worker });
    const runtime = createScheduleRuntime(graph, {
      cron: fakeCron.factory,
      logger: {
        debug: () => {},
        error: () => {},
        warn: (_message, fields) => {
          warnings.push(fields);
        },
      },
    });

    const started = await runtime.start();

    expect(started.isOk()).toBe(true);
    expect(started.unwrap().warnings).toEqual([
      {
        code: 'schedule_timezone_metadata_only',
        message:
          'This cron factory takes no options argument, so it cannot apply the schedule timezone. Add the third parameter and use its timezone.',
        sourceId: 'schedule.timezone',
        timezone: 'America/New_York',
        trailId: 'timezone.run',
      },
    ]);
    expect(warnings).toEqual([
      {
        code: 'schedule_timezone_metadata_only',
        sourceId: 'schedule.timezone',
        timezone: 'America/New_York',
        trailId: 'timezone.run',
      },
    ]);
  });

  const timezoneGraph = (name: string) => {
    const input = z.object({});
    const output = z.object({ ok: z.boolean() });
    const implementation = () => Result.ok({ ok: true });
    return topo(name, {
      local: trail('timezone.local', {
        implementation,
        input,
        on: [schedule('schedule.local', { cron: '0 9 * * *' })],
        output,
      }),
      newYork: trail('timezone.new-york', {
        implementation,
        input,
        on: [
          schedule('schedule.new-york', {
            cron: '0 9 * * *',
            timezone: 'America/New_York',
          }),
        ],
        output,
      }),
      utc: trail('timezone.utc', {
        implementation,
        input,
        on: [schedule('schedule.utc', { cron: '0 9 * * *', timezone: 'UTC' })],
        output,
      }),
    });
  };

  test('gives a custom cron factory each schedule timezone', async () => {
    const received: ScheduleCronOptions[] = [];
    const runtime = createScheduleRuntime(timezoneGraph('timezone-custom'), {
      cron: (_cron, _handler, options) => {
        received.push(options);
        return { stop: () => {} };
      },
    });

    const started = await runtime.start();

    expect(received).toEqual([
      {},
      { timezone: 'America/New_York' },
      { timezone: 'UTC' },
    ]);
    expect(started.unwrap().warnings).toEqual([]);
  });

  test('Bun.cron fires in the schedule timezone, or the system timezone', async () => {
    const realCron = Bun.cron;
    const from = Date.UTC(2026, 0, 15);
    const next: (Date | null)[] = [];
    // Registers each job with the real Bun.cron and records when the same
    // arguments fire next.
    const cron = spyOn(Bun, 'cron').mockImplementation(((
      expression: string,
      handler: () => void,
      options?: Bun.CronOptions
    ) => {
      next.push(realCron.parse(expression, from, options));
      return realCron(expression, handler, options);
    }) as typeof Bun.cron);

    try {
      const runtime = createScheduleRuntime(timezoneGraph('timezone-bun'), {
        unref: true,
      });
      const started = await runtime.start();
      expect(started.unwrap().warnings).toEqual([]);
      expect(next).toEqual([
        realCron.parse('0 9 * * *', from),
        new Date('2026-01-15T14:00:00Z'),
        new Date('2026-01-15T09:00:00Z'),
      ]);
      const stopped = await runtime.stop();
      expect(stopped.isOk()).toBe(true);
    } finally {
      cron.mockRestore();
    }
  });

  // The runtime leaves daylight saving to Bun. These pin the behavior that the
  // schedule docs promise.
  test.each([
    {
      expected: ['2026-03-07T07:30:00Z', '2026-03-08T07:30:00Z'],
      from: '2026-03-07T00:00:00-05:00',
      name: 'runs a skipped spring time an hour later',
    },
    {
      cron: '30 1 * * *',
      expected: ['2026-11-01T05:30:00Z', '2026-11-02T06:30:00Z'],
      from: '2026-11-01T00:00:00-04:00',
      name: 'runs a repeated autumn time once',
    },
  ])('Bun.cron $name', ({ cron = '30 2 * * *', expected, from }) => {
    const options = { tz: 'America/New_York' };
    const first = Bun.cron.parse(cron, new Date(from), options);
    const second = Bun.cron.parse(cron, first ?? undefined, options);
    expect([first, second]).toEqual(expected.map((time) => new Date(time)));
  });

  test('an invalid timezone stops the start before any job registers', async () => {
    const fakeCron = createFakeCron();
    const worker = trail('timezone.invalid', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [
        {
          cron: '0 9 * * *',
          id: 'schedule.invalid',
          input: {},
          kind: 'schedule',
          timezone: 'Not/A_Zone',
        },
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const runtime = createScheduleRuntime(topo('timezone-bad', { worker }), {
      cron: fakeCron.factory,
    });

    const started = await runtime.start();

    expect(started.isErr() && started.error).toBeInstanceOf(ValidationError);
    expect(fakeCron.entries).toEqual([]);
    expect(runtime.state()).toBe('idle');
  });

  test('Bun.cron accepts a padded timezone from an inline source', async () => {
    const worker = trail('timezone.padded', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [
        {
          cron: '0 9 * * *',
          id: 'schedule.padded',
          input: {},
          kind: 'schedule',
          timezone: ' America/New_York ',
        },
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const runtime = createScheduleRuntime(topo('timezone-padded', { worker }), {
      unref: true,
    });

    const started = await runtime.start();

    expect(started.unwrap().registered[0]?.timezone).toBe('America/New_York');
    await runtime.stop();
  });

  test('schedule where predicates can skip without crashing the runtime', async () => {
    const fakeCron = createFakeCron();
    const records: ScheduleRuntimeRunRecord[] = [];
    const runs: string[] = [];
    const skipped = trail('where.skipped', {
      implementation: () => {
        runs.push('skipped');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [
        {
          source: schedule('schedule.where.false', { cron: '* * * * *' }),
          where: () => false,
        },
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const broken = trail('where.broken', {
      implementation: () => {
        runs.push('broken');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [
        {
          source: schedule('schedule.where.error', { cron: '* * * * *' }),
          where: () => {
            throw new Error('where exploded');
          },
        },
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('where', { broken, skipped });
    const runtime = createScheduleRuntime(graph, {
      cron: fakeCron.factory,
      onRun: (record) => {
        records.push(record);
      },
    });

    await runtime.start();
    await fakeCron.entries[0]?.trigger();
    await fakeCron.entries[1]?.trigger();

    expect(runs).toEqual([]);
    expect(records.map((record) => record.skipReason)).toEqual([
      'where_error',
      'where_false',
    ]);
  });

  test('does not emit activation.scheduled trace when where predicate skips the run', async () => {
    const fakeCron = createFakeCron();
    const records: TraceRecord[] = [];
    const skipped = trail('where.trace.skipped', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [
        {
          source: schedule('schedule.where.trace.false', { cron: '* * * * *' }),
          where: () => false,
        },
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const broken = trail('where.trace.broken', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      on: [
        {
          source: schedule('schedule.where.trace.error', { cron: '* * * * *' }),
          where: () => {
            throw new Error('where exploded');
          },
        },
      ],
      output: z.object({ ok: z.boolean() }),
    });
    const graph = topo('where-trace', { broken, skipped });
    const runtime = createScheduleRuntime(graph, { cron: fakeCron.factory });
    registerTraceSink(createCapturingSink(records));

    try {
      await runtime.start();
      await fakeCron.entries[0]?.trigger();
      await fakeCron.entries[1]?.trigger();

      const activationTraces = records.filter(
        (entry) =>
          entry.kind === 'activation' && entry.name === 'activation.scheduled'
      );
      expect(activationTraces).toHaveLength(0);
    } finally {
      clearTraceSink();
    }
  });

  test('passes execution options through the normal run pipeline', async () => {
    const fakeCron = createFakeCron();
    const events: string[] = [];
    const configured = resource(scheduleRuntimeId('configured'), {
      config: z.object({ label: z.string() }),
      create: (ctx) => Result.ok({ label: ctx.config.label }),
    });
    const layer: Layer = {
      name: 'test-layer',
      wrap: (_trail, implementation) => async (input, ctx) => {
        events.push('layer');
        return await implementation(input, ctx);
      },
    };
    const worker = trail('options.run', {
      implementation: (_input, ctx) => {
        events.push(
          `${configured.from(ctx).label}:${ctx.requestId}:${String(ctx.extensions?.['marker'])}`
        );
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      on: [schedule('schedule.options', { cron: '0 * * * *' })],
      output: z.object({ ok: z.boolean() }),
      resources: [configured],
    });
    const graph = topo('options', { configured, worker });
    const runtime = createScheduleRuntime(graph, {
      configValues: { [configured.id]: { label: 'configured' } },
      createContext: () =>
        createTrailContext({
          extensions: { marker: 'ctx' },
          requestId: 'scheduled-request',
        }),
      cron: fakeCron.factory,
      layers: [layer],
      unref: true,
    });

    const started = await runtime.start();
    await fakeCron.entries[0]?.trigger();

    expect(started.isOk()).toBe(true);
    expect(fakeCron.entries[0]?.unrefCalls).toBe(1);
    expect(events).toEqual(['layer', 'configured:scheduled-request:ctx']);
  });
});
