/**
 * Example-driven parity across shipped surfaces: every trail example must
 * produce the same result no matter which surface invokes the trail.
 */

/* oxlint-disable eslint-plugin-jest/require-hook -- testSurfaceParity registers tests at module scope */
import { expect, test } from 'bun:test';
import { createFetchHandler } from '@ontrails/http';
import {
  testSurfaceParity,
  runSurfaceParityExample,
} from '@ontrails/testing/surface-parity';

import { app } from '../app.js';
import { createAuditLog } from '../resources/audit.js';
import { createMemoryFlagStore } from '../resources/flags.js';
import { create } from '../trails/flag-crud.js';

const createResources = () => ({
  audit: createAuditLog(),
  flags: createMemoryFlagStore(),
});

// Evaluation takes a nested context. The HTTP GET decoder only accepts
// scalar query strings and repeated parameters, so exercise rejection below.
const evaluations = new Set(['flag.evaluate', 'flag.evaluate-all']);

testSurfaceParity(app, (trail) => ({
  createResources,
  // A boolean flag and its defaultValue must agree. The field schemas
  // cannot express this cross-field invariant, so exercise it explicitly below.
  generateNonReadSchemaProbes: trail.id !== 'flag.create',
  surfaces: evaluations.has(trail.id) ? ['cli', 'mcp', 'rpc'] : undefined,
}));

test('all surfaces enforce consistency between a flag and its default', async () => {
  const comparison = await runSurfaceParityExample(
    app,
    create,
    {
      error: 'ValidationError',
      input: {
        defaultValue: 'not a boolean',
        description: 'Invalid default',
        key: 'invalid-default',
        kind: 'boolean',
      },
      name: 'Mismatched flag kind and default',
    },
    { createResources }
  );
  for (const surface of ['cli', 'http', 'mcp', 'rpc'] as const) {
    expect(comparison[surface]).toMatchObject({
      error: { category: 'validation' },
      ok: false,
    });
  }
});

for (const id of evaluations) {
  test(`${id} rejects a JSON object encoded in the HTTP query`, async () => {
    const fetch = createFetchHandler(app, { resources: createResources() });
    const url = new URL(`https://example.test/${id.replaceAll('.', '/')}`);
    url.searchParams.set(
      'context',
      JSON.stringify({ attributes: {}, subjectId: 'user-1' })
    );
    if (id === 'flag.evaluate') {
      url.searchParams.set('key', 'checkout-v2');
    }
    const response = await fetch(new Request(url));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { category: 'validation' },
    });
  });
}
