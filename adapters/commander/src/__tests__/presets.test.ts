import { expect, test } from 'bun:test';
import {
  defaultOnResult,
  deriveCliCommands,
  outputModePreset,
  tokenPreset,
  tracePreset,
  watchPreset,
} from '@ontrails/cli';
import {
  CancelledError,
  createTrailContext,
  getTraceSink,
  resource,
  Result,
  topo,
  trail,
  ValidationError,
} from '@ontrails/core';
import type { BasePermit, TraceRecord } from '@ontrails/core';
import { getPermit } from '@ontrails/permits';
import type { Permit } from '@ontrails/permits';
import { z } from 'zod';

import { createProgram } from '../index.js';
import { runCommand } from '../presets.js';

const capture = async (action: () => Promise<unknown>) => {
  const out: string[] = [];
  const err: string[] = [];
  const original = {
    code: process.exitCode,
    err: process.stderr.write,
    out: process.stdout.write,
  };
  try {
    process.stdout.write = ((chunk: string) => {
      out.push(chunk);
      return true;
    }) as typeof process.stdout.write;
    process.stderr.write = ((chunk: string) => {
      err.push(chunk);
      return true;
    }) as typeof process.stderr.write;
    process.exitCode = 0;
    await action();
    return { code: process.exitCode, err: err.join(''), out: out.join('') };
  } finally {
    process.stdout.write = original.out;
    process.stderr.write = original.err;
    process.exitCode = original.code ?? 0;
  }
};

const presets = [outputModePreset(), tracePreset(), watchPreset()];
const read = trail('read', {
  implementation: async ({ fail }, ctx) => {
    ctx.progress?.({
      message: 'Started',
      ts: new Date().toISOString(),
      type: 'start',
    });
    ctx.progress?.({
      current: 1,
      total: 2,
      ts: new Date().toISOString(),
      type: 'progress',
    });
    await ctx.trace?.('lookup', async () => await Promise.resolve());
    return fail
      ? Result.err(new ValidationError('bad request'))
      : Result.ok('done');
  },
  input: z.object({ fail: z.boolean().optional() }),
  intent: 'read',
  output: z.string(),
});
const app = topo('tasks', { read });
const invoke = (flags: string[]) =>
  capture(() =>
    createProgram(app, { presets }).parseAsync(['read', ...flags], {
      from: 'user',
    })
  );

test('trace mode prints a tree on stderr and leaves the host sink in place', async () => {
  const prior = getTraceSink();
  const result = await invoke(['--trace']);
  expect(result.out).toBe('done\n');
  expect(result.err).toContain('lookup');
  expect(result.err).toContain('read');
  expect(getTraceSink()).toBe(prior);
});

test('traces use a single JSON envelope with the right exit code', async () => {
  const first = await invoke(['--trace', '--json']);
  expect(first.err).toContain('lookup');
  const envelope = JSON.parse(first.out);
  expect(envelope).toMatchObject({ ok: true, value: 'done' });
  expect(envelope.tracing.map((record: TraceRecord) => record.name)).toContain(
    'lookup'
  );
  const failure = await invoke(['--trace', '--fail', '-o', 'json']);
  expect(failure.err).toContain('lookup');
  expect(JSON.parse(failure.out)).toMatchObject({
    error: { message: 'bad request', name: 'ValidationError' },
    ok: false,
  });
  expect(failure.code).toBe(1);
});

test('progress is human-only, respects an explicit context and keeps structured streams intact', async () => {
  const text = await invoke([]);
  expect(text.err).toBe('Started\n1/2\n');
  for (const flag of ['--quiet', '--json', '--jsonl']) {
    const result = await invoke([flag]);
    expect(result.err).toBe('');
  }
  const lines = await invoke(['--trace', '--jsonl']);
  expect(lines.out).toBe('"done"\n');
  expect(lines.err).not.toContain('Started');
  const received: string[] = [];
  const program = createProgram(app, {
    createContext: () =>
      createTrailContext({
        progress: (event) => {
          received.push(event.type);
        },
      }),
    presets,
  });
  const custom = await capture(() =>
    program.parseAsync(['read'], { from: 'user' })
  );
  expect(custom.err).toBe('');
  expect(received).toEqual(['start', 'progress']);
});

test('host launch credentials and the asserted-kinds policy reach the command', async () => {
  let observed: readonly string[] | undefined;
  const guarded = trail('guarded', {
    implementation: (_input, ctx) => {
      observed = ctx.permit?.scopes;
      return Result.ok('done');
    },
    input: z.object({}),
    intent: 'read',
    output: z.string(),
    permit: { scopes: ['record:read'] },
  });
  const program = createProgram(topo('launch', { guarded }), {
    assertedKinds: { allow: true, maxScopes: ['record:read'] },
    launchCredentials: {
      permit: {
        actors: [],
        id: 'operator',
        scopes: ['record:read', 'record:write'],
      },
    },
  });
  await capture(() => program.parseAsync(['guarded'], { from: 'user' }));
  expect(observed).toEqual(['record:read']);
});

test('gives a trail every field of the launch permit', async () => {
  const roles = trail('roles', {
    implementation: (_input, ctx) => Result.ok(getPermit(ctx)?.roles ?? []),
    input: z.object({}),
    intent: 'read',
    output: z.array(z.string()).readonly(),
    permit: { scopes: ['record:read'] },
  });
  const permit: Permit = {
    actors: [],
    id: 'operator',
    roles: ['owner'],
    scopes: ['record:read'],
  };
  const [command] = deriveCliCommands(topo('launch', { roles }), {
    launchCredentials: { permit },
  }).unwrap();

  const result = await command?.execute({}, {});
  expect(result?.unwrap()).toEqual(['owner']);
});

test.each([
  ['without actors', { id: 'operator', scopes: ['record:read'] }, 'done'],
  [
    'without an id',
    { scopes: ['record:read'] },
    'launchCredentials.permit does not match the permit shape',
  ],
])('checks a launch permit %s', async (_name, permit, expected) => {
  const guarded = trail('guarded', {
    implementation: () => Result.ok('done'),
    input: z.object({}),
    intent: 'read',
    output: z.string(),
    permit: { scopes: ['record:read'] },
  });
  const [command] = deriveCliCommands(topo('launch', { guarded }), {
    // A plain JavaScript host can pass a permit that the types reject.
    launchCredentials: { permit: permit as BasePermit },
  }).unwrap();
  const result = await command?.execute({}, {});

  expect(result?.isErr() ? result.error.message : result?.value).toContain(
    expected
  );
});

test('watch executes the parsed command twice with fresh contexts and trace records', async () => {
  const traces: (readonly TraceRecord[])[] = [];
  let hooks = 0;
  let contexts = 0;
  const program = createProgram(app, {
    createContext: () => {
      contexts += 1;
      return createTrailContext();
    },
    onResult: (ctx) => {
      traces.push(ctx.tracing ?? []);
      return Promise.resolve();
    },
    presets,
    watch: async ({ command, execute, flags }) => {
      hooks += 1;
      expect(command.trail.id).toBe('read');
      expect(flags['watch']).toBe(true);
      await execute();
      await execute();
    },
  });
  await capture(() =>
    program.parseAsync(['read', '--watch', '--trace'], { from: 'user' })
  );
  expect([hooks, contexts]).toEqual([1, 2]);
  expect(traces.map((records) => records.length)).toEqual([2, 2]);
  expect(traces[0]?.[0]?.traceId).not.toBe(traces[1]?.[0]?.traceId);
});

test('trail-owned trace and watch fields do not enable preset behavior', async () => {
  const update = trail('update', {
    implementation: (input) => Result.ok(input),
    input: z.object({ trace: z.boolean(), watch: z.boolean() }),
  });
  const program = createProgram(topo('tasks', { update }), {
    presets,
    watch: () => {
      throw new Error('must not watch');
    },
  });
  const result = await capture(() =>
    program.parseAsync(['update', '--trace', '--watch', '--json'], {
      from: 'user',
    })
  );
  expect(JSON.parse(result.out)).toEqual({ trace: true, watch: true });
  expect(result.err).toBe('');
});

test('token preset verifies a credential against the registered auth resource without a CLI resolver', async () => {
  const auth = resource('auth', {
    create: () =>
      Result.ok({
        authenticate: ({
          bearerToken,
          surface,
        }: {
          bearerToken?: string;
          surface: string;
        }) =>
          Promise.resolve(
            Result.ok(
              bearerToken === 'fixture' && surface === 'cli'
                ? { actors: [], id: 'reader', scopes: ['items:read'] }
                : null
            )
          ),
      }),
  });
  const items = trail('items', {
    implementation: (_input, ctx) => Result.ok(ctx.permit?.id),
    input: z.object({}),
    intent: 'read',
    permit: { scopes: ['items:read'] },
  });
  const program = createProgram(topo('tasks', { auth, items }), {
    presets: [tokenPreset()],
  });
  const result = await capture(() =>
    program.parseAsync(['items', '--token', 'fixture'], { from: 'user' })
  );
  expect(result.out).toBe('reader\n');
  expect(result.err).toBe('');
});

test('executable ancestors cannot hide explicit trace and watch flags behind child defaults', async () => {
  const parent = trail('job', {
    implementation: () => Result.ok('parent'),
    input: z.object({}),
  });
  const child = trail('job.inspect', {
    implementation: () => Result.ok('child'),
    input: z.object({}),
  });
  const seen: string[] = [];
  const program = createProgram(topo('tasks', { child, parent }), {
    presets,
    watch: async ({ command, execute }) => {
      seen.push(command.trail.id);
      await execute();
    },
  });
  const result = await capture(() =>
    program.parseAsync(['job', 'inspect', '--watch', '--trace', '--json'], {
      from: 'user',
    })
  );
  expect(seen).toEqual(['job.inspect']);
  expect(JSON.parse(result.out)).toMatchObject({
    ok: true,
    tracing: [{ trailId: 'job.inspect' }],
    value: 'child',
  });
  expect(result.err).toContain('job.inspect');
});

test('watch reports a failed iteration and allows the next save to succeed', async () => {
  let count = 0;
  const check = trail('check', {
    implementation: () => {
      count += 1;
      return count === 1
        ? Result.err(new ValidationError('first save'))
        : Result.ok('recovered');
    },
    input: z.object({}),
  });
  const statuses: unknown[] = [];
  const program = createProgram(topo('tasks', { check }), {
    presets,
    watch: async ({ execute }) => {
      await execute();
      statuses.push(process.exitCode);
      await execute();
      statuses.push(process.exitCode);
    },
  });
  const result = await capture(() =>
    program.parseAsync(['check', '--watch'], { from: 'user' })
  );
  expect(statuses).toEqual([1, 0]);
  expect(result.err).toBe('Error: first save\n');
  expect(result.out).toBe('recovered\n');
});

test.each([1, 2])(
  'watched JSON traces deliver cancellation on attempt %i after rendering it once',
  async (cancelAt) => {
    let attempts = 0;
    let completed = 0;
    let caught: unknown;
    const cancellation = new CancelledError('cancelled input');
    const program = createProgram(app, {
      presets,
      resolveInput: async () => {
        attempts += 1;
        if (attempts === cancelAt) {
          throw cancellation;
        }
        return {};
      },
      watch: async ({ execute }) => {
        try {
          await execute();
          completed += 1;
          await execute();
          completed += 1;
        } catch (error) {
          caught = error;
        }
      },
    });
    const result = await capture(() =>
      program.parseAsync(['read', '--watch', '--trace', '--json'], {
        from: 'user',
      })
    );
    expect(caught).toBe(cancellation);
    expect(attempts).toBe(cancelAt);
    expect(completed).toBe(cancelAt - 1);
    expect(result.code).toBe(130);
    expect(result.out.match(/"ok":/g)).toHaveLength(cancelAt);
    expect(result.out.match(/"CancelledError"/g)).toHaveLength(1);
    expect(result.err).not.toContain('cancelled input');
  }
);

test.each([false, true])(
  'a forwarding watch host stops after one cancellation report with tracing %s',
  async (trace) => {
    const cancellation = new CancelledError('cancelled input');
    const [command] = deriveCliCommands(app, {
      onResult: defaultOnResult,
      presets,
      resolveInput: () => Promise.reject(cancellation),
    }).unwrap();
    if (!command) {
      throw new Error('missing read command');
    }
    let watcherStarted = false;
    let reports = 0;
    const result = await capture(() =>
      runCommand(
        {
          args: {},
          command,
          flags: { json: true, trace, watch: true },
          reportError: (error) => {
            expect(error).toBe(cancellation);
            reports += 1;
            return 130;
          },
          topoName: 'tasks',
          userSuppliedFlagKeys: new Set(['watch', 'json', 'trace']),
        },
        async ({ execute }) => {
          await execute();
          watcherStarted = true;
        }
      )
    );
    expect(watcherStarted).toBe(false);
    expect(result.code).toBe(130);
    expect(reports).toBe(trace ? 0 : 1);
    if (trace) {
      expect(JSON.parse(result.out)).toMatchObject({
        error: { name: 'CancelledError' },
        ok: false,
        tracing: [],
      });
    } else {
      expect(result.out).toBe('');
    }
  }
);

test('separate parses reset tracing and preserve structured input on reruns', async () => {
  const echo = trail('echo', {
    implementation: (input) => Result.ok(input),
    input: z.object({ limit: z.number().default(1) }),
  });
  const program = createProgram(topo('tasks', { echo }), {
    presets: [...presets, tracePreset()],
    watch: async ({ execute }) => {
      await execute();
      await execute();
    },
  });
  const first = await capture(() =>
    program.parseAsync(['echo', '--trace', '--json'], { from: 'user' })
  );
  expect(JSON.parse(first.out)).toHaveProperty('tracing');
  const second = await capture(() =>
    program.parseAsync(
      ['echo', '--watch', '--jsonl', '--input-json', '{"limit":4}'],
      { from: 'user' }
    )
  );
  expect(second.err).toBe('');
  expect(second.out).toBe('{"limit":4}\n{"limit":4}\n');
});

test('traced JSON masks internal failures and uses the CLI failure status', async () => {
  const check = trail('check', {
    implementation: () => Result.err(new Error('private fixture detail')),
    input: z.object({}),
  });
  const program = createProgram(topo('tasks', { check }), { presets });
  const result = await capture(() =>
    program.parseAsync(['check', '--trace', '--json'], { from: 'user' })
  );
  expect(result.code).not.toBe(0);
  expect(result.out + result.err).not.toContain('private fixture detail');
  expect(JSON.parse(result.out)).toMatchObject({
    error: { message: 'Internal error' },
    ok: false,
    tracing: [{ status: 'err' }],
  });
});
