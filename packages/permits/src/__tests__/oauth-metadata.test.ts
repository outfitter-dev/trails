import { describe, expect, test } from 'bun:test';
import { Result, trail } from '@ontrails/core';

import { deriveProtectedResourceMetadata } from '../oauth-metadata.js';
import {
  renderBearerChallenge,
  renderAuthCacheHeaders,
} from '../oauth-challenge.js';

const read = trail('entry.read', {
  implementation: () => Result.ok(null),
  permit: { scopes: ['entry:read', 'shared'] },
});
const write = trail('entry.write', {
  implementation: () => Result.ok(null),
  permit: { scopes: ['shared', 'entry:write'] },
});
const publicTrail = trail('entry.public', {
  implementation: () => Result.ok(null),
  permit: 'public',
});
const config = {
  audience: 'separate-audience',
  issuer: 'https://issuer.example',
};

describe('protected resource metadata', () => {
  test('derives public metadata from only the supplied exposed population', () => {
    const result = deriveProtectedResourceMetadata({
      config,
      exposedTrails: [write, publicTrail, read],
      resource: 'https://api.example/mcp',
    }).unwrap();
    expect(result.resourceMetadataUrl).toBe(
      'https://api.example/.well-known/oauth-protected-resource/mcp'
    );
    expect(result.metadata).toEqual({
      authorization_servers: ['https://issuer.example'],
      resource: 'https://api.example/mcp',
      scopes_supported: ['entry:read', 'entry:write', 'shared'],
    });
    expect(JSON.stringify(result)).not.toContain('separate-audience');
    const narrow = deriveProtectedResourceMetadata({
      config,
      exposedTrails: [read],
      resource: 'https://api.example/mcp',
    }).unwrap();
    expect(narrow.metadata.scopes_supported).not.toContain('entry:write');
  });

  test('keeps the primary issuer first and preserves configured fallback order', () => {
    const result = deriveProtectedResourceMetadata({
      config: {
        authorizationServers: [
          'https://secondary.example',
          'https://primary.example',
          'https://third.example',
        ],
        issuer: 'https://primary.example',
      },
      exposedTrails: [read],
      resource: 'https://api.example',
    }).unwrap();
    expect(result.metadata.authorization_servers).toEqual([
      'https://primary.example',
      'https://secondary.example',
      'https://third.example',
    ]);
  });

  test('preserves exact identifiers while inserting the well-known path', () => {
    for (const [resource, suffix] of [
      ['https://api.example', ''],
      ['https://api.example/', ''],
      ['https://api.example/mcp', '/mcp'],
      ['https://api.example/api/tasks/42', '/api/tasks/42'],
      ['https://api.example/mcp/', '/mcp/'],
      ['https://api.example/a%2Fb', '/a%2Fb'],
      ['https://api.example/mcp?view=public', '/mcp?view=public'],
    ]) {
      const result = deriveProtectedResourceMetadata({
        config,
        exposedTrails: [],
        resource,
      }).unwrap();
      expect(result.metadata.resource).toBe(resource);
      expect(result.resourceMetadataUrl).toBe(
        `https://api.example/.well-known/oauth-protected-resource${suffix}`
      );
      expect(result.metadata.scopes_supported).toBeUndefined();
    }
  });

  test('rejects unsafe or silently canonicalized resource identifiers', () => {
    for (const resource of [
      'http://api.example/mcp',
      '/mcp',
      'https://user:password@api.example/mcp',
      'https://api.example/mcp#',
      'https://api.example/a/../mcp',
      'https://api.example/"bad',
      'https://api.example/\r\nheader',
      'https://API.example/mcp',
    ]) {
      expect(
        deriveProtectedResourceMetadata({
          config,
          exposedTrails: [],
          resource,
        }).isErr()
      ).toBe(true);
    }
  });

  test('rejects invalid issuer config and invalid scope tokens', () => {
    for (const issuer of [
      undefined,
      'http://issuer.example',
      'https://issuer.example?secret=value',
      'https://issuer.example/#fragment',
    ]) {
      expect(
        deriveProtectedResourceMetadata({
          config: { issuer },
          exposedTrails: [],
          resource: 'https://api.example/mcp',
        }).isErr()
      ).toBe(true);
    }
    const invalid = trail('invalid.scopes', {
      implementation: () => Result.ok(null),
      permit: { scopes: ['read write'] },
    });
    expect(
      deriveProtectedResourceMetadata({
        config,
        exposedTrails: [invalid],
        resource: 'https://api.example/mcp',
      }).isErr()
    ).toBe(true);
  });
});

describe('Bearer challenge rendering', () => {
  const resourceMetadataUrl =
    'https://api.example/.well-known/oauth-protected-resource/mcp';
  test('separates missing, invalid and insufficient credential challenges', () => {
    expect(
      renderBearerChallenge({
        resourceMetadataUrl,
        scopes: ['entry:read', 'entry:read'],
      }).unwrap()
    ).toBe(
      `Bearer resource_metadata="${resourceMetadataUrl}", scope="entry:read"`
    );
    expect(
      renderBearerChallenge({
        error: 'invalid_token',
        resourceMetadataUrl,
        scopes: [],
      }).unwrap()
    ).toBe(
      `Bearer resource_metadata="${resourceMetadataUrl}", error="invalid_token"`
    );
    expect(
      renderBearerChallenge({
        error: 'insufficient_scope',
        resourceMetadataUrl,
        scopes: ['entry:write'],
      }).unwrap()
    ).toBe(
      `Bearer resource_metadata="${resourceMetadataUrl}", error="insufficient_scope", scope="entry:write"`
    );
  });

  test('rejects injection and invalid scope spelling rather than escaping it', () => {
    for (const scope of [
      '',
      'read write',
      'read"',
      'read\\',
      'read\r\n',
      'réad',
    ]) {
      expect(
        renderBearerChallenge({ resourceMetadataUrl, scopes: [scope] }).isErr()
      ).toBe(true);
    }
    for (const url of [
      'https://api.example/"',
      'https://api.example/\r\nInjected: bad',
      'http://api.example/meta',
    ]) {
      expect(
        renderBearerChallenge({ resourceMetadataUrl: url, scopes: [] }).isErr()
      ).toBe(true);
    }
  });

  test('rejects an untyped challenge error before interpolating a header', () => {
    const result = renderBearerChallenge({
      error: 'invalid_token",\r\nInjected: bad' as never,
      resourceMetadataUrl,
      scopes: [],
    });
    expect(result.isErr()).toBe(true);
  });

  test('preserves permitted punctuation and exact scope case', () => {
    const result = renderBearerChallenge({
      resourceMetadataUrl,
      scopes: ['Read', 'read', 'urn:entry=42&rating=G,PG'],
    }).unwrap();
    expect(result).toContain('scope="Read read urn:entry=42&rating=G,PG"');
  });

  test('offers distinct policies for static metadata and permit-dependent responses', () => {
    expect(renderAuthCacheHeaders('public-metadata')).toEqual({
      'Cache-Control': 'public',
    });
    expect(renderAuthCacheHeaders('permit-filtered')).toEqual({
      'Cache-Control': 'private, no-store',
      Vary: 'Authorization, Cookie',
    });
  });
});
