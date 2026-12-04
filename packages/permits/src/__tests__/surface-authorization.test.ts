import { describe, expect, test } from 'bun:test';
import { AuthError, InternalError, Result, topo, trail } from '@ontrails/core';
import type { BasePermit } from '@ontrails/core';

import { reconcilePermit } from '../reconcile.js';
import { resolveSurfaceAuthorization } from '../surface-authorization.js';

const read = trail('record.read', {
  implementation: () => Result.ok(),
  permit: { scopes: ['record:read', 'shared'] },
});
const publicTrail = trail('record.public', {
  implementation: () => Result.ok(),
  permit: 'public',
});
const resourceMetadataUrl =
  'https://api.example/.well-known/oauth-protected-resource/record/read';
const permit: BasePermit = {
  actors: [],
  id: 'reader',
  scopes: ['record:read', 'shared'],
};

describe('surface authorization', () => {
  test('requires credentials for an empty scope requirement', () => {
    const protectedTrail = trail('protected.empty', {
      implementation: () => Result.ok(),
      permit: { scopes: [] },
    });
    const result = resolveSurfaceAuthorization({
      permit: Result.ok(),
      resourceMetadataUrl,
      trail: protectedTrail,
    }).unwrap();
    expect(result.kind).toBe('challenge');
    if (result.kind === 'challenge') {
      expect(result.status).toBe(401);
      expect(result.headers['WWW-Authenticate']).not.toContain('error=');
    }
  });

  test('distinguishes absent credentials from verified missing scopes', () => {
    const absent = resolveSurfaceAuthorization({
      permit: Result.ok(),
      resourceMetadataUrl,
      trail: read,
    }).unwrap();
    expect(absent.kind).toBe('challenge');
    if (absent.kind === 'challenge') {
      expect(absent.status).toBe(401);
      expect(absent.requiredScopes).toEqual(['record:read', 'shared']);
      expect(absent.headers['WWW-Authenticate']).toContain(
        'scope="record:read shared"'
      );
      expect(absent.headers['WWW-Authenticate']).not.toContain('error=');
      expect(absent.headers['Cache-Control']).toBe('private, no-store');
      expect(absent.headers['Vary']).toBe('Authorization, Cookie');
    }
    const denied = resolveSurfaceAuthorization({
      permit: Result.ok({ ...permit, scopes: ['record:read'] }),
      resourceMetadataUrl,
      trail: read,
    }).unwrap();
    expect(denied.kind).toBe('challenge');
    if (denied.kind === 'challenge') {
      expect(denied.status).toBe(403);
      expect(denied.requiredScopes).toEqual(['record:read', 'shared']);
      expect(denied.missingScopes).toEqual(['shared']);
      expect(denied.error.context?.['missing']).toEqual(['shared']);
      expect(denied.headers['WWW-Authenticate']).toContain(
        'error="insufficient_scope", scope="record:read shared"'
      );
    }
  });

  test('keeps an adapter missing-credentials admission distinct from invalid tokens', () => {
    const absent = resolveSurfaceAuthorization({
      permit: Result.err(
        new AuthError('No credential selected', {
          context: { code: 'missing_credentials' },
        })
      ),
      resourceMetadataUrl,
      trail: read,
    }).unwrap();
    expect(absent.kind).toBe('challenge');
    if (absent.kind === 'challenge') {
      expect(absent.status).toBe(401);
      expect(absent.headers['WWW-Authenticate']).not.toContain('error=');
    }
  });

  test('keeps exact scope matching and admitted permit identity', () => {
    const authorized = resolveSurfaceAuthorization({
      permit: Result.ok(permit),
      resourceMetadataUrl,
      trail: read,
    }).unwrap();
    expect(authorized).toEqual({ kind: 'authorized', permit });
    const denied = resolveSurfaceAuthorization({
      permit: Result.ok({ ...permit, scopes: ['Record:read', '*', 'shared'] }),
      resourceMetadataUrl,
      trail: read,
    }).unwrap();
    expect(denied.kind).toBe('challenge');
    if (denied.kind === 'challenge') {
      expect(denied.missingScopes).toEqual(['record:read']);
    }
  });

  test('allows anonymous public and undeclared trails', () => {
    for (const selected of [
      publicTrail,
      trail('undeclared', { implementation: () => Result.ok() }),
    ]) {
      expect(
        resolveSurfaceAuthorization({
          permit: Result.ok(),
          resourceMetadataUrl,
          trail: selected,
        }).unwrap()
      ).toEqual({ kind: 'authorized', permit: undefined });
    }
  });

  test('renders admission auth failures and preserves other failures', () => {
    const invalid = new AuthError('Rejected credential');
    const denied = resolveSurfaceAuthorization({
      permit: Result.err(invalid),
      resourceMetadataUrl,
      trail: publicTrail,
    }).unwrap();
    expect(denied.kind).toBe('challenge');
    if (denied.kind === 'challenge') {
      expect(denied.status).toBe(401);
      expect(denied.error).toBe(invalid);
      expect(denied.headers['WWW-Authenticate']).toContain(
        'error="invalid_token"'
      );
    }
    const unavailable = new InternalError('Verifier unavailable');
    const failed = resolveSurfaceAuthorization({
      permit: Result.err(unavailable),
      resourceMetadataUrl,
      trail: read,
    });
    expect(failed.isErr()).toBe(true);
    if (failed.isErr()) {
      expect(failed.error).toBe(unavailable);
    }
  });

  test('uses the existing reconciliation without invoking a verifier again', async () => {
    let calls = 0;
    const admission = await reconcilePermit({
      candidates: {
        credential: { bearerToken: 'synthetic-fixture', label: 'token' },
      },
      graph: topo('auth-contract', { read }),
      posture: 'network',
      requestId: 'fixture',
      surface: 'http',
      verify: () => {
        calls += 1;
        return Result.ok(permit);
      },
    });
    const result = resolveSurfaceAuthorization({
      permit: admission,
      resourceMetadataUrl,
      trail: read,
    }).unwrap();
    expect(result.kind).toBe('authorized');
    if (result.kind === 'authorized') {
      expect(result.permit?.admission?.kind).toBe('verified');
    }
    expect(calls).toBe(1);
  });

  test('rejects malformed custom resolver permits before computing scopes', () => {
    const result = resolveSurfaceAuthorization({
      permit: Result.ok({ id: 'bad' } as BasePermit),
      resourceMetadataUrl,
      trail: read,
    });
    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error.message).toBe('Invalid execution permit');
    }
  });
});
