import { describe, expect, test } from 'bun:test';
import { ValidationError } from '@ontrails/core';
import { deriveTopoGraphHash } from '@ontrails/topography';
import type { TrailsLock } from '@ontrails/topography';

import {
  deriveClientContract,
  generateClient,
  isGeneratedClient,
} from '../generate.js';

const junction = (await Bun.file(
  new URL('../../../../examples/junction/trails.lock', import.meta.url)
).json()) as TrailsLock;
const changed = (fields: Record<string, unknown>): TrailsLock => {
  const topoGraph = {
    ...junction.topoGraph,
    entries: junction.topoGraph.entries.map((entry) =>
      entry.id === 'delivery.list' ? { ...entry, ...fields } : entry
    ),
  };
  return {
    ...junction,
    topoGraph,
    topoGraphHash: deriveTopoGraphHash(topoGraph),
  };
};

describe('client generation', () => {
  test('verifies the aggregate and every eligible ID before projecting one current app', () => {
    const result = deriveClientContract(junction);
    if (result.isErr()) {
      throw result.error;
    }
    const { trails, manifest } = result.value;
    expect(manifest.app).toBe('junction');
    expect(manifest.topoGraphHash).toBe(junction.topoGraphHash);
    expect(Object.keys(trails)).toHaveLength(20);
    expect(Object.keys(manifest.entries)).toEqual(Object.keys(trails));
    expect(manifest.entries['event.list']).toMatch(/^[0-9a-f]{64}$/);
    expect(trails['delivery.send']).toBeUndefined();
    expect(trails['relay.dispatch']).toBeUndefined();
    expect(trails['webhook.receive']).toBeUndefined();
    expect(trails['endpoint.create']?.http).toEqual({
      inputSource: 'body',
      method: 'POST',
      path: '/endpoint/create',
    });
    const list = trails['delivery.list'];
    expect(list?.http).toEqual({
      inputSource: 'query',
      method: 'GET',
      path: '/delivery/list',
    });
    expect(list?.jsonRpc).toBe(true);
    expect(list?.input).toMatchObject({
      properties: {
        limit: { type: 'number' },
        offset: { type: 'number' },
        status: { enum: ['pending', 'delivered', 'failed'] },
      },
    });
    expect(list?.cli?.path).toEqual(['delivery', 'list']);
    // Scoped and undeclared trails carry no hint; only a public lock entry does.
    expect(list).not.toHaveProperty('permit');
    expect(trails['status.health']?.permit).toBe('public');
    expect(list).not.toHaveProperty('examples');
  });

  test('refuses stale, workspace, unknown-version and visibility-ambiguous locks', () => {
    const { library: _library, ...topoGraph } = junction.topoGraph;
    for (const invalid of [
      { ...junction, topoGraphHash: '0'.repeat(64) },
      { ...junction, scope: { workspace: 'junction' } },
      { ...junction, version: 6 },
      { ...junction, topoGraph, topoGraphHash: deriveTopoGraphHash(topoGraph) },
    ]) {
      const result = generateClient(invalid);
      expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    }
  });

  test('honors surface eligibility, internal annotations and drafts', () => {
    for (const fields of [
      { allowedSurfaces: ['mcp'] },
      { meta: { internal: true } },
      { id: '_draft.list' },
    ]) {
      const result = deriveClientContract(changed(fields));
      if (result.isErr()) {
        throw result.error;
      }
      expect(Object.keys(result.value.trails)).toHaveLength(19);
    }
    const result = deriveClientContract(
      changed({ allowedSurfaces: ['jsonRpc'] })
    );
    if (result.isErr()) {
      throw result.error;
    }
    const list = result.value.trails['delivery.list'];
    expect(list?.jsonRpc).toBe(true);
    expect(list?.http).toBeUndefined();
    expect(list?.cli).toBeUndefined();
  });

  test('does not overwrite the trail field when pagination collides', () => {
    const result = deriveClientContract(
      changed({
        input: {
          properties: {
            limit: { type: 'string' },
            paginationLimit: { type: 'string' },
          },
          type: 'object',
        },
      })
    );
    if (result.isErr()) {
      throw result.error;
    }
    expect(result.value.trails['delivery.list']?.input).toMatchObject({
      properties: {
        limit: { type: 'string' },
        paginationLimit2: { type: 'number' },
      },
    });
  });

  test('refuses renamed fields whose owner depends on property order within a layer', () => {
    const fields = {
      limit: { type: 'number' },
      paginationLimit: { type: 'string' },
    };
    for (const properties of [
      fields,
      Object.fromEntries(Object.entries(fields).toReversed()),
    ]) {
      const result = generateClient(
        changed({
          input: { properties: { limit: { type: 'string' } }, type: 'object' },
          layers: [
            {
              input: {
                properties,
                required: ['limit', 'paginationLimit'],
                type: 'object',
              },
              name: 'pagination',
              scope: 'trail',
            },
          ],
        })
      );
      expect(result.isErr() && result.error.message).toContain(
        'delivery.list.input.paginationLimit'
      );
    }
  });

  test('refuses same-scope layer names whose owner depends on attachment order', () => {
    const ambiguous = [
      {
        input: {
          properties: { limit: { type: 'number' } },
          required: ['limit'],
          type: 'object',
        },
        name: 'pagination',
        scope: 'trail' as const,
      },
      {
        input: {
          properties: { paginationLimit: { type: 'string' } },
          required: ['paginationLimit'],
          type: 'object',
        },
        name: 'audit',
        scope: 'trail' as const,
      },
      {
        input: {
          properties: { traceId: { type: 'string' } },
          type: 'object',
        },
        name: 'trace',
        scope: 'trail' as const,
      },
    ];
    for (const layers of [ambiguous, ambiguous.toReversed()]) {
      const result = generateClient(
        changed({
          input: { properties: { limit: { type: 'string' } }, type: 'object' },
          layers,
        })
      );
      expect(result.isErr() && result.error.message).toContain(
        'delivery.list.input.paginationLimit'
      );
    }
  });

  test('keeps cross-scope layer claim order deterministic', () => {
    const result = deriveClientContract(
      changed({
        input: { properties: { limit: { type: 'string' } }, type: 'object' },
        layers: [
          {
            input: {
              properties: { limit: { type: 'number' } },
              type: 'object',
            },
            name: 'pagination',
            scope: 'topo',
          },
          {
            input: {
              properties: { paginationLimit: { type: 'string' } },
              type: 'object',
            },
            name: 'audit',
            scope: 'trail',
          },
        ],
      })
    );
    expect(result.unwrap().trails['delivery.list']?.input).toMatchObject({
      properties: {
        auditPaginationLimit: { type: 'string' },
        paginationLimit: { type: 'number' },
      },
    });
  });

  test('refuses raw BlobRef responses, even though their lock schema looks like a JSON descriptor', async () => {
    const stash = await Bun.file(
      new URL('../../../../examples/stash/trails.lock', import.meta.url)
    ).json();
    const result = generateClient(stash);
    expect(result.isErr() && result.error.message).toContain('file.raw.output');
  });

  test('requires lossless query fields and still permits JSON arrays on writes and RPC', () => {
    const input = {
      properties: { tags: { items: { type: 'string' }, type: 'array' } },
      type: 'object',
    };
    const read = generateClient(changed({ input }));
    expect(read.isErr() && read.error.message).toContain(
      'delivery.list.input.tags'
    );
    expect(generateClient(changed({ input, intent: 'write' })).isOk()).toBe(
      true
    );
    expect(
      generateClient(changed({ allowedSurfaces: ['jsonRpc'], input })).isOk()
    ).toBe(true);
  });

  test('reports unsupported schema paths and routing ambiguities', () => {
    for (const fields of [
      { input: { properties: { bad: { $ref: '#/missing' } }, type: 'object' } },
      { output: { properties: {}, required: ['missing'], type: 'object' } },
      { output: { oneOf: [{ type: 'string' }] } },
      { input: { additionalProperties: true, properties: {}, type: 'object' } },
      {
        layers: [
          {
            input: {
              properties: { ['__proto__']: { type: 'string' } },
              type: 'object',
            },
            name: 'user',
            scope: 'trail',
          },
        ],
      },
      { input: { properties: { _meta: { type: 'string' } }, type: 'object' } },
      { input: { properties: { nested: { type: 'object' } }, type: 'object' } },
    ]) {
      const result = generateClient(changed(fields));
      expect(result.isErr() && result.error.message).toContain('delivery.list');
    }
  });

  test('deterministic consumer module has integrity evidence and excludes server-only facts', () => {
    const source = generateClient(junction);
    if (source.isErr()) {
      throw source.error;
    }
    expect(isGeneratedClient(source.value)).toBe(true);
    expect(isGeneratedClient(`${source.value}// local edit`)).toBe(false);
    expect(
      isGeneratedClient(
        '// Generated by trails client generate. DO NOT EDIT.\n'
      )
    ).toBe(false);
    expect(source.value.split('}> = {')[0]).not.toMatch(/\bany\b/);
    expect(source.value).not.toMatch(
      /delivery\.send|relay\.dispatch|webhook\.receive|resolvePermit/
    );
    const repeated = generateClient(structuredClone(junction));
    expect(repeated.isOk() && repeated.value).toEqual(source.value);
  });
});
