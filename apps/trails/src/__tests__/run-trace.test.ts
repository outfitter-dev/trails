import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../../bin/trails.ts', import.meta.url));
const permit = {
  actors: [
    { id: 'client', issuer: 'actor-namespace', kind: 'client', verified: true },
  ],
  id: 'subject',
  issuer: 'attester',
  scopes: ['trails:run'],
};

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'trails-trace-'));
  writeFileSync(
    join(root, 'app.ts'),
    `
    import { Result, topo, trail } from '${import.meta.resolve('@ontrails/core')}';
    import { z } from '${import.meta.resolve('zod')}';
    const greet = trail('greet', {
      examples: [{ name: 'hello', input: {}, expected: { greeting: 'hey' } }],
      implementation: async (_input, ctx) => {
        const greeting = await ctx.trace('format', () => Promise.resolve('hey'));
        return Result.ok({ greeting });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ greeting: z.string() }),
    });
    export default topo('example', { greet });
  `
  );
});

afterAll(() => {
  rmSync(root, { force: true, recursive: true });
});

const invoke = (...args: string[]) => {
  const processResult = Bun.spawnSync({
    cmd: [
      process.execPath,
      bin,
      'run',
      ...args,
      '--module',
      './app.ts',
      '--permit',
      JSON.stringify(permit),
      '--trace',
      '--json',
    ],
    cwd: root,
    stderr: 'pipe',
    stdout: 'pipe',
  });
  const stderr = processResult.stderr.toString();
  expect(processResult.exitCode).toBe(0);
  return {
    json: JSON.parse(processResult.stdout.toString()) as unknown,
    stderr,
  };
};

test('operator tracing observes the loaded trail and keeps actor evidence in one JSON document', () => {
  const { json, stderr } = invoke('greet', '--input-json', '{"input":{}}');
  expect(stderr).toContain('format');
  expect(json).toMatchObject({
    ok: true,
    tracing: expect.arrayContaining([
      expect.objectContaining({ name: 'format' }),
      expect.objectContaining({ name: 'run', surface: 'cli' }),
      expect.objectContaining({
        kind: 'trail',
        name: 'greet',
        // An inline permit is asserted. It cannot certify its own actor.
        permit: {
          actors: [{ ...permit.actors[0], verified: false }],
          id: permit.id,
          issuer: permit.issuer,
        },
        status: 'ok',
        trailId: 'greet',
      }),
    ]),
    value: { value: { greeting: 'hey' } },
  });
}, 15_000);

test('quiet tracing leaves the bare value on stdout', () => {
  const { json, stderr } = invoke(
    'greet',
    '--input-json',
    '{"input":{}}',
    '--quiet'
  );
  expect(json).toEqual({ greeting: 'hey' });
  expect(stderr).toContain('greet');
}, 15_000);

test('trace preserves the comparison envelope for an executable child command', () => {
  const { json, stderr } = invoke('example', 'greet', 'hello');
  expect(json).toMatchObject({ exampleName: 'hello', match: true });
  expect(json).not.toHaveProperty('tracing');
  expect(stderr).toContain('run.example');
}, 15_000);

test('trace preserves the examples listing', () => {
  const { json, stderr } = invoke('examples', 'greet');
  expect(json).toHaveProperty('examples');
  expect(json).not.toHaveProperty('tracing');
  expect(stderr).toContain('run.examples');
}, 15_000);
