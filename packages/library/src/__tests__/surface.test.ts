import { describe, expect, test } from 'bun:test';
import {
  NotFoundError,
  Result,
  topo,
  trail as defineTrail,
} from '@ontrails/core';
import { z } from 'zod';

import { LibraryError, LibraryNotFoundError } from '../errors.js';
import { runLibraryResult, surface } from '../surface.js';
import type {
  LibraryClient,
  LibraryMethod,
  LibraryResultMethod,
} from '../surface.js';
import { fixtureApp } from './fixtures/app.js';

// The fixture's write trail declares a permit; the in-memory surface owns the
// runtime context, so parity runs with a permit covering the fixture's scopes.
const surfaceOptions = {
  ctx: { permit: { actors: [], id: 'test-permit', scopes: ['widget:write'] } },
};

const requireMethod = (lib: LibraryClient, name: string): LibraryMethod => {
  const method = lib.call[name];
  if (!method) {
    throw new Error(`expected library export "${name}"`);
  }
  return method;
};

const requireResultMethod = (
  lib: LibraryClient,
  name: string
): LibraryResultMethod => {
  const method = lib.result[name];
  if (!method) {
    throw new Error(`expected library result export "${name}"`);
  }
  return method;
};

describe('library surface', () => {
  test('exposes one callable method per rendered export', async () => {
    const lib = await surface(fixtureApp, surfaceOptions);
    expect(Object.keys(lib.call).toSorted()).toEqual([
      'widgetAdd',
      'widgetAudited',
      'widgetCheck',
      'widgetGet',
      'widgetGreet',
      'widgetPing',
    ]);
    expect(Object.keys(lib.result).toSorted()).toEqual(
      Object.keys(lib.call).toSorted()
    );
  });

  test('the client call maps are frozen', async () => {
    const lib = await surface(fixtureApp, surfaceOptions);
    expect(Object.isFrozen(lib.call)).toBe(true);
    expect(Object.isFrozen(lib.result)).toBe(true);
  });

  test('unwraps Result.ok to a return value', async () => {
    const lib = await surface(fixtureApp, surfaceOptions);
    expect(await requireMethod(lib, 'widgetPing')({ message: 'hi' })).toEqual({
      echo: 'hi',
    });
    expect(await requireMethod(lib, 'widgetGet')({ id: '1' })).toEqual({
      id: '1',
      name: 'Example',
    });
  });

  test('throws the typed error on Result.err (root API mapping)', async () => {
    const lib = await surface(fixtureApp, surfaceOptions);
    await expect(
      requireMethod(lib, 'widgetGet')({ id: 'missing' })
    ).rejects.toThrow('not found');
    await expect(
      requireMethod(lib, 'widgetGet')({ id: 'missing' })
    ).rejects.toBeInstanceOf(LibraryNotFoundError);
  });

  test('exposes a no-throw result lane', async () => {
    const lib = await surface(fixtureApp, surfaceOptions);

    const ok = await requireResultMethod(lib, 'widgetPing')({ message: 'hi' });
    expect(ok.isOk()).toBe(true);
    expect(ok.value).toEqual({ echo: 'hi' });

    const err = await requireResultMethod(lib, 'widgetGet')({ id: 'missing' });
    expect(err.isErr()).toBe(true);
    expect(err.error.name).toBe('LibraryNotFoundError');
    expect(err.error.originalName).toBe('NotFoundError');
  });

  test('domain-negative output is a returned value, not a throw', async () => {
    const lib = await surface(fixtureApp, surfaceOptions);
    expect(await requireMethod(lib, 'widgetCheck')({ name: '' })).toEqual({
      issues: ['name is empty'],
      status: 'fail',
    });
  });

  test('renders and routes typed layer inputs through the library call', async () => {
    const lib = await surface(fixtureApp, surfaceOptions);

    await expect(
      requireMethod(
        lib,
        'widgetAudited'
      )({
        auditMessage: 42,
        auditToken: 'secret',
        message: 'hello',
      })
    ).rejects.toThrow('Invalid input');

    await expect(
      requireMethod(
        lib,
        'widgetAudited'
      )({
        auditMessage: 'logged',
        auditToken: 'secret',
        message: 'hello',
      })
    ).resolves.toEqual({
      auditMessage: 'logged',
      auditToken: 'secret',
      message: 'hello',
    });
  });

  test('direct Result helper applies the same layer input rendering', async () => {
    const result = await runLibraryResult(fixtureApp, 'widget.audited', {
      auditMessage: 'logged',
      auditToken: 'secret',
      message: 'hello',
    });

    expect(result.isOk()).toBe(true);
    expect(result.value).toEqual({
      auditMessage: 'logged',
      auditToken: 'secret',
      message: 'hello',
    });
  });

  // `abortSignal` is a thin pass-through (surface -> kernel -> run options).
  // Abort *semantics* are core's contract, tested in core's execute suite; a
  // trivial implementation completes before any abort check, so asserting abort behavior
  // here would test core through the library rather than the forwarding itself.
  test('accepts an abort signal without breaking normal execution', async () => {
    const lib = await surface(fixtureApp, {
      ...surfaceOptions,
      abortSignal: new AbortController().signal,
    });
    expect(await requireMethod(lib, 'widgetPing')({ message: 'hi' })).toEqual({
      echo: 'hi',
    });
  });

  test('runLibraryResult rejects trails whose allowedSurfaces exclude library', async () => {
    const executed: string[] = [];
    const authStatus = defineTrail('auth.status', {
      allowedSurfaces: ['cli'],
      implementation: () => {
        executed.push('auth.status');
        return Result.ok({ authenticated: false });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ authenticated: z.boolean() }),
      surfaces: ['library'],
    });
    const authLogout = defineTrail('auth.logout', {
      allowedSurfaces: ['cli'],
      implementation: () => {
        executed.push('auth.logout');
        return Result.ok({ cleared: true });
      },
      input: z.object({}),
      intent: 'write',
      output: z.object({ cleared: z.boolean() }),
    });
    const httpOnly = defineTrail('webhook.receive', {
      allowedSurfaces: ['http'],
      implementation: () => {
        executed.push('webhook.receive');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      intent: 'write',
      output: z.object({ ok: z.boolean() }),
    });
    const libraryAllowed = defineTrail('account.summary', {
      allowedSurfaces: ['cli', 'library'],
      implementation: () => {
        executed.push('account.summary');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
    });
    const explicitLibraryOnly = defineTrail('account.library-only', {
      allowedSurfaces: ['library'],
      implementation: () => {
        executed.push('account.library-only');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
    });
    const unrestricted = defineTrail('account.open', {
      allowedSurfaces: [],
      implementation: () => {
        executed.push('account.open');
        return Result.ok({ ok: true });
      },
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
    });

    const app = topo('surface-restriction-app', {
      authLogout,
      authStatus,
      explicitLibraryOnly,
      httpOnly,
      libraryAllowed,
      unrestricted,
    });

    const client = await surface(app);
    expect(Object.keys(client.call).toSorted()).toEqual([
      'accountLibraryOnly',
      'accountOpen',
      'accountSummary',
    ]);
    expect(Object.keys(client.result).toSorted()).toEqual([
      'accountLibraryOnly',
      'accountOpen',
      'accountSummary',
    ]);

    for (const [id, options] of [
      ['auth.status', undefined],
      ['auth.status', { include: ['**'] }],
      ['auth.status', { include: ['auth.status'] }],
      ['auth.status@1', undefined],
      ['auth.logout', undefined],
      ['webhook.receive', undefined],
    ] as const) {
      const outcome = await runLibraryResult(app, id, {}, options);
      expect(outcome.isErr()).toBe(true);
      if (outcome.isErr()) {
        expect(outcome.error).toBeInstanceOf(LibraryNotFoundError);
        expect(outcome.error.category).toBe('not_found');
        expect(outcome.error.originalName).toBe('NotFoundError');
        expect(outcome.error.cause).toBeInstanceOf(NotFoundError);
        expect(outcome.error.message).toContain(
          'not available on the library surface'
        );
      }
    }
    expect(executed).toEqual([]);

    for (const id of [
      'account.summary',
      'account.library-only',
      'account.open',
    ]) {
      const outcome = await runLibraryResult(app, id, {});
      expect(outcome.isOk()).toBe(true);
      expect(outcome.unwrap()).toEqual({ ok: true });
    }
    expect(executed).toEqual([
      'account.summary',
      'account.library-only',
      'account.open',
    ]);
  });
});

describe('library surface parity with authored examples', () => {
  test('every exported method honors its trail examples', async () => {
    const lib = await surface(fixtureApp, surfaceOptions);

    expect(lib.rendering.exports.length).toBeGreaterThan(0);
    let assertionsRun = 0;

    for (const entry of lib.rendering.exports) {
      const trail = fixtureApp.get(entry.trailId);
      const method = requireMethod(lib, entry.exportName);
      const examples = trail?.examples ?? [];
      // Every export must carry at least one example (parity fuel).
      expect(examples.length).toBeGreaterThan(0);

      for (const example of examples) {
        if (example.error) {
          let thrown: unknown;
          try {
            await method(example.input);
          } catch (error) {
            thrown = error;
          }
          expect(thrown).toBeInstanceOf(LibraryError);
          expect((thrown as LibraryError).originalName).toBe(example.error);
          assertionsRun += 1;
          continue;
        }

        const output = await method(example.input);
        if (example.expected !== undefined) {
          expect(output).toEqual(example.expected);
          assertionsRun += 1;
          continue;
        }
        if (example.expectedMatch !== undefined) {
          expect(output).toMatchObject(
            example.expectedMatch as Record<string, unknown>
          );
          assertionsRun += 1;
          continue;
        }
        // A success example with no expectation is an under-specified example,
        // not a pass — fail loudly rather than silently.
        throw new Error(
          `example "${example.name}" on ${entry.trailId} has no expected/expectedMatch/error`
        );
      }
    }

    // The loop must have actually asserted something across all exports.
    expect(assertionsRun).toBeGreaterThan(0);
  });
});
