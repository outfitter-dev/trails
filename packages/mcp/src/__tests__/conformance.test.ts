/**
 * Runs the official MCP conformance suite against a Trails app over HTTP, at
 * both protocol versions Trails serves.
 *
 * `fixtures/conformance/<version>.yml` lists what is expected to fail and the
 * issue that owns it. The suite also fails when a listed entry starts to
 * pass, so remove the entry with the change that fixes it. The suite can only
 * test a server over HTTP; `stdio.test.ts` covers stdio.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createApp } from '../bun.js';
import type { McpBunApp } from '../bun.js';
import { deriveMcpTools } from '../index.js';
import { conformanceApp } from './fixtures/conformance-app.js';

const suite = Bun.fileURLToPath(
  import.meta.resolve('@modelcontextprotocol/conformance/dist/index.js')
);

let app: McpBunApp;
let server: Bun.Server<undefined>;
let results: string;

beforeAll(async () => {
  results = await mkdtemp(join(tmpdir(), 'trails-mcp-conformance-'));
  server = Bun.serve({
    fetch: (request) => app.fetch(request),
    hostname: '127.0.0.1',
    port: 0,
  });
  // The suite checks that a browser page on the server's own origin gets in.
  app = createApp(conformanceApp, {
    allowedOrigins: [server.url.origin],
  });
});

afterAll(async () => {
  await app.close(() => server.stop(true));
  await rm(results, { force: true, recursive: true });
});

const runSuite = async (version: string) => {
  const child = Bun.spawn(
    [
      process.execPath,
      suite,
      'server',
      '--url',
      new URL(app.mcpPath, server.url).href,
      '--requirements',
      version,
      '--expected-failures',
      join(import.meta.dir, 'fixtures/conformance', `${version}.yml`),
      '--output-dir',
      results,
    ],
    { cwd: results, stderr: 'pipe', stdout: 'pipe' }
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stderr, summary: stdout.split('=== SUMMARY ===').at(-1) };
};

describe('official MCP conformance suite', () => {
  // An unknown tool answers with an error result, which these two scenarios
  // accept, so a renamed tool would still pass them.
  test('serves the tools whose scenarios accept an error result', () => {
    const tools = deriveMcpTools(conformanceApp).unwrap();
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(['test_error_handling', 'test_simple_text'])
    );
  });

  test.each(['2025-11-25', '2026-07-28'])(
    'meets %s apart from the known gaps',
    async (version) => {
      const { exitCode, stderr, summary } = await runSuite(version);
      if (exitCode !== 0) {
        throw new Error(`${summary}\n${stderr}`);
      }
      expect(summary).toContain('✓ tools-call-simple-text');
    },
    60_000
  );
});
