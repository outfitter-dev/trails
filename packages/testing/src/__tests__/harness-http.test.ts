import { describe, expect, test } from 'bun:test';

import { resource, Result, topo, trail, webhook } from '@ontrails/core';
import { z } from 'zod';

import { createHttpHarness } from '../harness-http.js';

describe('createHttpHarness', () => {
  test('executes read trails through query input', async () => {
    const show = trail('entity.show', {
      implementation: (input: { name: string }) =>
        Result.ok({ greeting: `Hello, ${input.name}!` }),
      input: z.object({ name: z.string() }),
      intent: 'read',
      output: z.object({ greeting: z.string() }),
    });
    const harness = createHttpHarness({
      graph: topo('test-app', { show }),
    });

    const result = await harness.get('/entity/show', { name: 'Trails' });

    expect(result.status).toBe(200);
    expect(result.ok).toBe(true);
    expect(result.data).toEqual({ greeting: 'Hello, Trails!' });
    expect(result.body).toEqual({ data: { greeting: 'Hello, Trails!' } });
  });

  test('executes write trails through body input', async () => {
    const create = trail('entity.create', {
      implementation: (input: { name: string }) =>
        Result.ok({ id: '1', ...input }),
      input: z.object({ name: z.string() }),
      intent: 'write',
      output: z.object({ id: z.string(), name: z.string() }),
    });
    const harness = createHttpHarness({
      graph: topo('test-app', { create }),
    });

    const result = await harness.post('/entity/create', { name: 'Alpha' });

    expect(result.status).toBe(200);
    expect(result.data).toEqual({ id: '1', name: 'Alpha' });
  });

  test('does not treat non-webhook body input as a parse Result', async () => {
    const create = trail('entity.create', {
      implementation: (input: { isErr: boolean; name: string }) =>
        Result.ok(input),
      input: z.object({ isErr: z.boolean(), name: z.string() }),
      intent: 'write',
      output: z.object({ isErr: z.boolean(), name: z.string() }),
    });
    const harness = createHttpHarness({
      graph: topo('test-app', { create }),
    });

    const result = await harness.post('/entity/create', {
      isErr: false,
      name: 'Alpha',
    });

    expect(result.status).toBe(200);
    expect(result.data).toEqual({ isErr: false, name: 'Alpha' });
  });

  test('executes PATCH webhook routes through the convenience helper', async () => {
    const source = webhook('webhook.payment.received', {
      method: 'PATCH',
      parse: z.object({ paymentId: z.string() }),
      path: '/webhooks/payment',
    });
    const receiver = trail('payment.receive', {
      implementation: (input: { paymentId: string }) => Result.ok(input),
      input: z.object({ paymentId: z.string() }),
      on: [source],
      output: z.object({ paymentId: z.string() }),
    });
    const harness = createHttpHarness({
      graph: topo('test-app', { receiver }),
    });

    const result = await harness.patch('/webhooks/payment', {
      paymentId: 'pay_1',
    });

    expect(result.status).toBe(200);
    expect(result.data).toEqual({ paymentId: 'pay_1' });
  });

  test('maps validation errors to the HTTP error envelope', async () => {
    const show = trail('entity.show', {
      implementation: (input: { name: string }) =>
        Result.ok({ name: input.name }),
      input: z.object({ name: z.string() }),
      intent: 'read',
      output: z.object({ name: z.string() }),
    });
    const harness = createHttpHarness({
      graph: topo('test-app', { show }),
    });

    const result = await harness.get('/entity/show');

    expect(result.status).toBe(400);
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('ValidationError');
  });

  test('threads resource overrides through HTTP rendering options', async () => {
    const dbResource = resource('db.main', {
      create: () => Result.ok({ source: 'factory' }),
    });
    const readResource = trail('resource.read', {
      implementation: (_input, ctx) =>
        Result.ok({ source: dbResource.from(ctx).source as string }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ source: z.string() }),
      resources: [dbResource],
    });
    const harness = createHttpHarness({
      graph: topo('test-app', { dbResource, readResource }),
      resources: {
        'db.main': { source: 'override' },
      },
    });

    const result = await harness.get('/resource/read');

    expect(result.status).toBe(200);
    expect(result.data).toEqual({ source: 'override' });
  });

  describe('dry run', () => {
    const setup = () => {
      const saved: string[] = [];
      const notes = resource('notes', {
        create: () => Result.ok({ add: (note: string) => saved.push(note) }),
        dryRun: () => Result.ok({ instance: { add: () => 1 } }),
      });
      const contract = {
        input: z.object({ note: z.string() }),
        output: z.object({ count: z.number() }),
      };
      const add = trail('note.add', {
        ...contract,
        implementation: ({ note }, ctx) =>
          Result.ok({ count: notes.from(ctx).add(note) }),
        intent: 'write',
        resources: [notes],
      });
      const send = trail('note.send', {
        ...contract,
        implementation: ({ note }) => Result.ok({ count: saved.push(note) }),
        intent: 'write',
      });
      const search = trail('note.search', {
        implementation: (query) => Result.ok(query),
        input: z.object({ dryRun: z.string() }),
        intent: 'read',
        output: z.object({ dryRun: z.string() }),
      });
      const move = trail('note.move', {
        implementation: () => Result.ok({ dryRun: 'field' }),
        input: z.object({ dryRun: z.string() }),
        intent: 'read',
        output: z.object({ dryRun: z.string() }),
        version: 2,
        versions: {
          1: {
            implementation: (_, ctx) =>
              Result.ok({ dryRun: `surface ${ctx.dryRun}` }),
            input: z.object({ note: z.string() }),
            output: z.object({ dryRun: z.string() }),
          },
        },
      });
      const rename = trail('note.rename', {
        implementation: (input) => Result.ok(input),
        input: z.object({ note: z.string() }),
        intent: 'read',
        output: z.object({ note: z.string() }),
        version: 2,
        versions: {
          1: {
            implementation: (input) => Result.ok(input),
            input: z.object({ dryRun: z.string() }),
            output: z.object({ dryRun: z.string() }),
          },
        },
      });
      return {
        harness: createHttpHarness({
          graph: topo('test-app', { add, move, notes, rename, search, send }),
        }),
        saved,
      };
    };

    test('reads the parameter from the path or the query option', async () => {
      const { harness, saved } = setup();

      const results = [
        await harness.post('/note/add?dryRun=true', { note: 'a' }),
        await harness.post(
          '/note/add',
          { note: 'a' },
          { query: { dryRun: true } }
        ),
      ];

      expect(results.map((result) => result.data)).toEqual([
        { count: 1 },
        { count: 1 },
      ]);
      expect(saved).toEqual([]);
    });

    test('refuses it where the trail has none, and a value that is not a boolean', async () => {
      const { harness, saved } = setup();

      for (const path of ['/note/send?dryRun=true', '/note/add?dryRun=yes']) {
        const result = await harness.post(path, { note: 'a' });
        expect(result.error?.category).toBe('validation');
      }
      expect(saved).toEqual([]);
    });

    test("leaves a trail's own query field alone", async () => {
      const { harness } = setup();

      const result = await harness.get('/note/search', { dryRun: 'mine' });

      expect(result.data).toEqual({ dryRun: 'mine' });
    });

    test('asks the selected version whether the field is its own', async () => {
      const { harness } = setup();

      for (const result of [
        await harness.get('/note/rename?trailVersion=1&dryRun=mine'),
        await harness.get('/note/rename', { dryRun: 'mine', trailVersion: 1 }),
        await harness.get('/note/rename?trailVersion=2', {
          dryRun: 'mine',
          trailVersion: 1,
        }),
      ]) {
        expect(result.data).toEqual({ dryRun: 'mine' });
      }

      const moved = await harness.get('/note/move?dryRun=true', {
        note: 'a',
        trailVersion: 1,
      });
      expect(moved.data).toEqual({ dryRun: 'surface true' });
    });
  });
});
