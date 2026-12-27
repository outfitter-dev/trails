import { describe, expect, test } from 'bun:test';

import { assertedPermitBesideNetworkSurface } from '../rules/asserted-permit-beside-network-surface.js';

const FILE = '/repo/apps/example/src/serve.ts';

const linesFlagged = (lines: readonly string[], filePath = FILE) =>
  assertedPermitBesideNetworkSurface
    .check(lines.join('\n'), filePath)
    .map((diagnostic) => diagnostic.line);

const HTTP = [
  "import { surface as http } from '@ontrails/hono';",
  'await http(app, { resolvePermit });',
];

describe('asserted-permit-beside-network-surface', () => {
  test('flags a fixed permit, a development permit and an enabling policy', () => {
    expect(
      linesFlagged([
        ...HTTP,
        'await stdio(app, { launchCredentials: { permit: operator } });',
        'await stdio(app, { launchCredentials: { devPermit: true } });',
        "await stdio(app, { assertedKinds: { allow: true, maxScopes: ['a'] } });",
        'await stdio(app, { assertedKinds });',
      ])
    ).toEqual([3, 4, 5, 6]);
  });

  test('flags the launch argument reader, named or through a namespace', () => {
    expect(
      linesFlagged([
        ...HTTP,
        "import { readMcpLaunchCredentials as read } from '@ontrails/mcp';",
        "import * as mcp from '@ontrails/mcp';",
        'const first = read({ argv });',
        'const second = mcp.readMcpLaunchCredentials({ argv });',
      ])
    ).toEqual([5, 6]);
  });

  test.each([
    ['@ontrails/cloudflare', 'createWorkersHandler'],
    ['@ontrails/cloudflare/workers', 'createWorkersHandler'],
    ['@ontrails/http', 'createFetchHandler'],
    ['@ontrails/http', 'createRouteHandler'],
    ['@ontrails/http/bun', 'createApp'],
    ['@ontrails/http/fetch', 'createRouteHandler'],
    ['@ontrails/mcp/bun', 'surface'],
    ['@ontrails/mcp/fetch', 'createFetchHandler'],
    ['@ontrails/rpc/websocket', 'createRpcWebSocketHost'],
  ])('recognizes the %s mount', (source, name) => {
    const option = 'const options = { launchCredentials: { permit } };';
    expect(
      linesFlagged([
        `import { ${name} } from '${source}';`,
        `${name}(app);`,
        option,
      ])
    ).toEqual([3]);
    expect(
      linesFlagged([
        `import * as network from '${source}';`,
        `network.${name}(app);`,
        option,
      ])
    ).toEqual([3]);
  });

  test('recognizes the shared launch reader', () => {
    expect(
      linesFlagged([
        "import { readLaunchCredentials } from '@ontrails/permits';",
        "import { surface } from '@ontrails/rpc/websocket';",
        'const launchCredentials = readLaunchCredentials({ argv });',
        'surface(app);',
      ])
    ).toEqual([3]);
  });

  test('leaves in-process hosts alone', () => {
    expect(
      linesFlagged([
        "import { surface } from '@ontrails/commander';",
        "import { surface as stdio } from '@ontrails/mcp';",
        'await surface(app, { launchCredentials: { permit: operator } });',
        'await stdio(app, { assertedKinds: { allow: true } });',
      ])
    ).toEqual([]);
  });

  test('allows a verified token and a policy that denies asserted kinds', () => {
    expect(
      linesFlagged([
        ...HTTP,
        'await stdio(app, { launchCredentials: { token } });',
        'await stdio(app, { launchCredentials: { token, devPermit: false } });',
        'await stdio(app, { assertedKinds: { allow: false } });',
        'await stdio(app, { assertedKinds: { allow: false as const } });',
      ])
    ).toEqual([]);
  });

  test('ignores destructuring, which reads an option without setting it', () => {
    expect(
      linesFlagged([
        ...HTTP,
        'const { assertedKinds, launchCredentials: { permit } } = options;',
      ])
    ).toEqual([]);
  });

  test('needs a mount, not only an import from a network package', () => {
    expect(
      linesFlagged([
        "import { createFetchHandler } from '@ontrails/http';",
        "import { deriveOpenApiSpec } from '@ontrails/http';",
        'deriveOpenApiSpec(app);',
        'await stdio(app, { launchCredentials: { permit: operator } });',
      ])
    ).toEqual([]);
  });

  test('skips test files', () => {
    expect(
      linesFlagged(
        [...HTTP, 'const options = { launchCredentials: { permit } };'],
        '/repo/apps/example/src/__tests__/serve.test.ts'
      )
    ).toEqual([]);
  });
});
