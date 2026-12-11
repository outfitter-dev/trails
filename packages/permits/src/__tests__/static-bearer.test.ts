import type * as NodeCrypto from 'node:crypto';

import { describe, expect, spyOn, test } from 'bun:test';
import { Result, ValidationError, topo } from '@ontrails/core';

import { createStaticBearerAdapter } from '../adapters/static-bearer.js';
import { resolvePermitFromInput } from '../boundary.js';
import type { PermitExtractionInput } from '../extraction.js';

const isNodeCrypto = (value: unknown): value is typeof NodeCrypto =>
  typeof value === 'object' &&
  value !== null &&
  'timingSafeEqual' in value &&
  typeof value.timingSafeEqual === 'function';

const baseInput: PermitExtractionInput = {
  requestId: 'req-static-bearer',
  surface: 'mcp',
};

describe('createStaticBearerAdapter', () => {
  test('authenticates matching Bearer header and normalized bearerToken', async () => {
    const adapter = createStaticBearerAdapter({
      permit: {
        actors: [{ id: 'cli', kind: 'client', verified: true }],
        id: 'operator',
        issuer: 'local-operator',
        metadata: { channel: 'private' },
        roles: ['admin'],
        scopes: ['ops:read', 'ops:write'],
        tenantId: 'tenant-1',
      },
      token: 'op-secret-token-123',
    });

    for (const input of [
      { ...baseInput, authorization: 'Bearer op-secret-token-123' },
      { ...baseInput, authorization: 'bEaReR   op-secret-token-123' },
      { ...baseInput, bearerToken: 'op-secret-token-123' },
    ]) {
      const result = await adapter.authenticate(input);
      expect(result.isOk()).toBe(true);
      expect(result.unwrap()).toEqual({
        actors: [{ id: 'cli', kind: 'client', verified: true }],
        id: 'operator',
        issuer: 'local-operator',
        metadata: { channel: 'private' },
        roles: ['admin'],
        scopes: ['ops:read', 'ops:write'],
        tenantId: 'tenant-1',
      });
    }
  });

  test('defaults permit fields when permit option is omitted', async () => {
    const adapter = createStaticBearerAdapter({ token: 'minimal-secret' });
    const result = await adapter.authenticate({
      ...baseInput,
      authorization: 'Bearer minimal-secret',
    });
    expect(result.unwrap()).toEqual({
      actors: [],
      id: 'static-bearer',
      scopes: [],
    });
  });

  test('supports multiple tokens for rotation and per-token permits', async () => {
    const adapter = createStaticBearerAdapter({
      permit: { id: 'operator-default', scopes: ['ops:read'] },
      tokens: [
        'rotated-token',
        {
          permit: { id: 'operator-admin', scopes: ['ops:read', 'ops:write'] },
          token: 'primary-token',
        },
      ],
    });

    const rotated = await adapter.authenticate({
      ...baseInput,
      bearerToken: 'rotated-token',
    });
    expect(rotated.unwrap()).toEqual({
      actors: [],
      id: 'operator-default',
      scopes: ['ops:read'],
    });

    const primary = await adapter.authenticate({
      ...baseInput,
      bearerToken: 'primary-token',
    });
    expect(primary.unwrap()).toEqual({
      actors: [],
      id: 'operator-admin',
      scopes: ['ops:read', 'ops:write'],
    });
  });

  test('uses timingSafeEqual over fixed-length digests across all entries', async () => {
    const rawBuiltin: unknown = process.getBuiltinModule('node:crypto');
    expect(isNodeCrypto(rawBuiltin)).toBe(true);
    if (!isNodeCrypto(rawBuiltin)) {
      return;
    }
    const nodeCrypto = rawBuiltin;

    const spy = spyOn(nodeCrypto, 'timingSafeEqual');
    try {
      const adapter = createStaticBearerAdapter({
        tokens: ['first-secret', 'second-secret-longer'],
      });

      const firstMatch = await adapter.authenticate({
        ...baseInput,
        bearerToken: 'first-secret',
      });
      expect(firstMatch.isOk()).toBe(true);
      expect(spy).toHaveBeenCalledTimes(2);
      for (const [left, right] of spy.mock.calls) {
        expect(left.byteLength).toBe(32);
        expect(right.byteLength).toBe(32);
      }

      spy.mockClear();
      const shortMismatch = await adapter.authenticate({
        ...baseInput,
        bearerToken: 'x',
      });
      expect(shortMismatch.isErr()).toBe(true);
      if (shortMismatch.isErr()) {
        expect(shortMismatch.error.code).toBe('invalid_token');
      }
      expect(spy).toHaveBeenCalledTimes(2);
      for (const [left, right] of spy.mock.calls) {
        expect(left.byteLength).toBe(32);
        expect(right.byteLength).toBe(32);
      }
    } finally {
      spy.mockRestore();
    }
  });

  test('distinguishes absence from malformed or invalid Bearer credentials', async () => {
    const adapter = createStaticBearerAdapter({ token: 'expected-token' });

    const absent = await adapter.authenticate(baseInput);
    expect(absent.unwrap()).toBeNull();

    const nonBearer = await adapter.authenticate({
      ...baseInput,
      authorization: 'Basic dXNlcjpwYXNz',
    });
    expect(nonBearer.unwrap()).toBeNull();

    for (const authorization of [
      'Bearer',
      'Bearer ',
      'Bearer\tbad',
      ' Bearer expected-token',
      'Bearer expected-token extra',
      'Bearer expected-token\r\n',
    ]) {
      const malformed = await adapter.authenticate({
        ...baseInput,
        authorization,
        bearerToken: 'expected-token',
      });
      expect(malformed.isErr()).toBe(true);
      if (malformed.isErr()) {
        expect(malformed.error.code).toBe('invalid_token');
      }
    }

    const empty = await adapter.authenticate({
      ...baseInput,
      bearerToken: '',
    });
    expect(empty.isErr()).toBe(true);
    if (empty.isErr()) {
      expect(empty.error.code).toBe('invalid_token');
    }
  });

  test('returns isolated permit copies so caller mutation cannot leak', async () => {
    const adapter = createStaticBearerAdapter({
      permit: {
        id: 'operator',
        metadata: { nested: { role: 'reader' } },
        scopes: ['ops:read'],
      },
      token: 'secret',
    });

    const first = await adapter.authenticate({
      ...baseInput,
      bearerToken: 'secret',
    });
    const firstPermit = first.unwrap();
    expect(firstPermit).not.toBeNull();
    if (firstPermit) {
      (firstPermit.scopes as string[]).push('ops:escalated');
      const nested = firstPermit.metadata?.['nested'] as
        | { role: string }
        | undefined;
      if (nested) {
        nested.role = 'admin';
      }
    }

    const second = await adapter.authenticate({
      ...baseInput,
      bearerToken: 'secret',
    });
    expect(second.unwrap()?.scopes).toEqual(['ops:read']);
    expect(second.unwrap()?.metadata).toEqual({ nested: { role: 'reader' } });
  });

  test('rejects expired static tokens and non-expired tokens continue working', async () => {
    const adapter = createStaticBearerAdapter({
      tokens: [
        {
          permit: {
            expiresAt: Date.now() - 1000,
            id: 'expired-op',
            scopes: ['ops:read'],
          },
          token: 'expired-secret',
        },
        {
          permit: {
            expiresAt: Date.now() + 60_000,
            id: 'active-op',
            scopes: ['ops:read'],
          },
          token: 'active-secret',
        },
      ],
    });

    const expired = await adapter.authenticate({
      ...baseInput,
      bearerToken: 'expired-secret',
    });
    expect(expired.isErr()).toBe(true);
    if (expired.isErr()) {
      expect(expired.error.code).toBe('invalid_token');
    }

    const active = await adapter.authenticate({
      ...baseInput,
      bearerToken: 'active-secret',
    });
    expect(active.unwrap()?.id).toBe('active-op');
  });

  test('rejects invalid token or permit configuration at construction', () => {
    expect(() => createStaticBearerAdapter({ token: '' })).toThrow(
      ValidationError
    );
    expect(() => createStaticBearerAdapter({ token: 'secret\n' })).toThrow(
      ValidationError
    );
    expect(() => createStaticBearerAdapter({ token: 'has space' })).toThrow(
      ValidationError
    );
    expect(() => createStaticBearerAdapter({ tokens: [] })).toThrow(
      ValidationError
    );
    expect(() => createStaticBearerAdapter({ tokens: ['valid', ''] })).toThrow(
      ValidationError
    );
    expect(() =>
      createStaticBearerAdapter({
        permit: { id: 'operator', scopes: [123 as unknown as string] },
        token: 'valid',
      })
    ).toThrow(ValidationError);
  });

  test('integrates with resolvePermitFromInput and keeps @ontrails/permits browser-bundleable', async () => {
    const adapter = createStaticBearerAdapter({
      permit: { id: 'operator', scopes: ['ops:read'] },
      token: 'bound-token',
    });
    const graph = topo('static-boundary');

    const ok = await resolvePermitFromInput({
      authorization: 'Bearer bound-token',
      graph,
      requestId: 'req-1',
      resources: { auth: adapter },
      surface: 'mcp',
    });
    expect(ok.unwrap()).toEqual({
      actors: [],
      id: 'operator',
      scopes: ['ops:read'],
    });

    const denied = await resolvePermitFromInput({
      authorization: 'Bearer wrong-token',
      graph,
      requestId: 'req-2',
      resources: { auth: adapter },
      surface: 'mcp',
    });
    expect(denied.isErr()).toBe(true);

    const bundle = await Bun.build({
      entrypoints: [new URL('../index.ts', import.meta.url).pathname],
      format: 'esm',
      target: 'browser',
    });
    expect(bundle.logs).toEqual([]);
    expect(bundle.success).toBe(true);
    expect(Result.ok(true).isOk()).toBe(true);
  });
});
