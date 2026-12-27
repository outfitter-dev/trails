import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Result, surfaceOverlay, topo, trail } from '@ontrails/core';
import { authLogin } from '@ontrails/permits';
import { deriveTopoGraph } from '@ontrails/topography';
import { z } from 'zod';

import { runWarden } from '../cli.js';
import { cliCommandRouteCoherence } from '../rules/cli-command-route-coherence.js';

const searchTrail = trail('wayfind.search', {
  cli: {
    aliases: ['find'],
  },
  implementation: () => Result.ok([]),
  input: z.object({ query: z.string() }),
  output: z.array(z.string()),
});

const scratch: string[] = [];

afterEach(() => {
  for (const directory of scratch.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

/** The topos carry everything checked here, so there is no source to read. */
const emptyRoot = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'warden-routes-'));
  scratch.push(directory);
  return directory;
};

describe('cli-command-route-coherence', () => {
  test('source and stored readers ignore routes unavailable on CLI', async () => {
    const unavailable = trail('wayfind.find', {
      allowedSurfaces: ['http'],
      implementation: () => Result.ok([]),
      input: z.object({}),
      output: z.array(z.string()),
    });
    const app = topo('local-routes', { searchTrail, unavailable });
    const graph = deriveTopoGraph(app);
    expect(
      graph.entries.find((entry) => entry.id === unavailable.id)?.cli
    ).toBeUndefined();
    expect(await cliCommandRouteCoherence.checkTopo(app)).toEqual([]);
    expect(await cliCommandRouteCoherence.checkTopo(app, { graph })).toEqual(
      []
    );
  });
  test('stays quiet when aliases resolve to distinct command paths', async () => {
    const diagnostics = await cliCommandRouteCoherence.checkTopo(
      topo('cli-routes-clean', { searchTrail })
    );

    expect(diagnostics).toEqual([]);
  });

  test('errors when an alias collides with another command route', async () => {
    const collidingTrail = trail('wayfind.find', {
      implementation: () => Result.ok([]),
      input: z.object({ query: z.string() }),
      output: z.array(z.string()),
    });

    const diagnostics = await cliCommandRouteCoherence.checkTopo(
      topo('cli-routes-collide', { collidingTrail, searchTrail })
    );

    expect(diagnostics).toEqual([
      {
        filePath: '<topo>',
        line: 1,
        message:
          'CLI command route collision on "wayfind find": canonical route for trail "wayfind.find" (derived), alias route for trail "wayfind.search" (trail). Rename or remove one CLI alias so every accepted command path normalizes into exactly one trail contract.',
        rule: 'cli-command-route-coherence',
        severity: 'error',
      },
    ]);
  });

  test('errors when a string alias is more than one segment', async () => {
    const invalid = trail('wayfind.search', {
      cli: {
        aliases: ['wayfind find'],
      },
      implementation: () => Result.ok([]),
      input: z.object({ query: z.string() }),
      output: z.array(z.string()),
    });

    const diagnostics = await cliCommandRouteCoherence.checkTopo(
      topo('cli-routes-invalid', { invalid })
    );

    expect(diagnostics[0]).toMatchObject({
      filePath: '<topo>',
      line: 1,
      rule: 'cli-command-route-coherence',
      severity: 'error',
    });
    expect(diagnostics[0]?.message).toContain(
      'must be a single command segment'
    );
  });

  test('errors when serialized graph route facts target a missing trail', async () => {
    const app = topo('cli-routes-graph-target', { searchTrail });
    const graph = deriveTopoGraph(app);
    const corruptedGraph = {
      ...graph,
      entries: graph.entries.map((entry) =>
        entry.id === 'wayfind.search'
          ? {
              ...entry,
              cli: {
                path: ['wayfind', 'search'],
                routes: [
                  {
                    kind: 'alias' as const,
                    path: ['wf', 'search'],
                    source: 'surface' as const,
                    target: 'missing.trail',
                  },
                ],
              },
            }
          : entry
      ),
    };

    const diagnostics = await cliCommandRouteCoherence.checkTopo(app, {
      graph: corruptedGraph,
    });

    expect(diagnostics).toEqual([
      {
        filePath: '<topo>',
        line: 1,
        message:
          'Serialized CLI command route "wf search" targets unknown trail "missing.trail". Surface-owned aliases must target existing trail IDs.',
        rule: 'cli-command-route-coherence',
        severity: 'error',
      },
    ]);
  });

  test('errors when serialized surface-owned aliases collide', async () => {
    const search = trail('wayfind.search', {
      implementation: () => Result.ok([]),
      input: z.object({ query: z.string() }),
      output: z.array(z.string()),
    });
    const collidingTrail = trail('wayfind.find', {
      implementation: () => Result.ok([]),
      input: z.object({ query: z.string() }),
      output: z.array(z.string()),
    });
    const app = topo('cli-routes-surface-collide', {
      collidingTrail,
      search,
    });
    const graph = deriveTopoGraph(app);
    const corruptedGraph = {
      ...graph,
      entries: graph.entries.map((entry) =>
        entry.id === 'wayfind.search'
          ? {
              ...entry,
              cli: {
                ...entry.cli,
                routes: [
                  ...(entry.cli?.routes ?? []),
                  {
                    kind: 'alias' as const,
                    path: ['wayfind', 'find'],
                    source: 'surface' as const,
                    target: 'wayfind.search',
                  },
                ],
              },
            }
          : entry
      ),
    };

    const diagnostics = await cliCommandRouteCoherence.checkTopo(app, {
      graph: corruptedGraph,
    });

    expect(diagnostics).toEqual([
      {
        filePath: '<topo>',
        line: 1,
        message:
          'CLI command route collision on "wayfind find": canonical route for trail "wayfind.find" (derived), alias route for trail "wayfind.search" (surface). Rename or remove one CLI alias so every accepted command path normalizes into exactly one trail contract.',
        rule: 'cli-command-route-coherence',
        severity: 'error',
      },
    ]);
  });

  test('runWarden dispatches the rule from wardenTopoRules', async () => {
    const rootDir = emptyRoot();
    const collidingTrail = trail('wayfind.find', {
      implementation: () => Result.ok([]),
      input: z.object({ query: z.string() }),
      output: z.array(z.string()),
    });

    const result = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topo: topo('cli-routes-run', { collidingTrail, searchTrail }),
    });

    expect(
      result.diagnostics.some(
        (diagnostic) => diagnostic.rule === 'cli-command-route-coherence'
      )
    ).toBe(true);
  });

  test('errors when derived login or logout shortcuts clash with app commands unless opted out or ineligible', async () => {
    const rootDir = emptyRoot();
    const authConfig = {
      adapter: 'jwt' as const,
      audience: 'https://api.example',
      issuer: 'https://issuer.example',
      login: {
        clientId: 'cli-client',
        grantTypes: ['authorization_code' as const],
        redirectUris: ['http://127.0.0.1/callback'],
        resource: 'https://api.example',
        scopes: [],
      },
    };
    const appLogin = trail('login', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });
    const appLogout = trail('logout', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
    });

    const cleanApp = topo('auth-clean', authLogin(authConfig));
    const cleanResult = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topo: cleanApp,
    });
    expect(
      cleanResult.diagnostics.filter(
        (d) => d.rule === 'cli-command-route-coherence'
      )
    ).toEqual([]);

    const clashingApp = topo('auth-clash', authLogin(authConfig), {
      appLogin,
      appLogout,
    });
    const clashResult = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topo: clashingApp,
    });
    const coherence = clashResult.diagnostics.filter(
      (d) => d.rule === 'cli-command-route-coherence'
    );
    expect(coherence).toHaveLength(2);
    expect(coherence.map((d) => d.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('CLI command route collision on "login"'),
        expect.stringContaining('CLI command route collision on "logout"'),
      ])
    );
    expect(coherence[0]?.message).toContain(
      'surfaceOverlay({ cliShortcuts: false })'
    );

    const optedOut = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topos: [
        {
          overlays: [surfaceOverlay({ cliShortcuts: false })],
          topo: clashingApp,
        },
      ],
    });
    expect(
      optedOut.diagnostics.filter(
        (d) => d.rule === 'cli-command-route-coherence'
      )
    ).toEqual([]);

    const ineligible = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topo: topo('auth-ineligible', authLogin({ adapter: 'none' }), {
        appLogin,
        appLogout,
      }),
    });
    expect(
      ineligible.diagnostics.filter(
        (d) => d.rule === 'cli-command-route-coherence'
      )
    ).toEqual([]);

    const existingAliases = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topos: [
        {
          overlays: [
            surfaceOverlay({
              cli: { login: 'auth.login', logout: 'auth.logout' },
            }),
          ],
          topo: cleanApp,
        },
      ],
    });
    expect(
      existingAliases.diagnostics.filter(
        (d) => d.rule === 'cli-command-route-coherence'
      )
    ).toEqual([]);
  });

  test('errors when derived login shortcut introduces an inherited flag semantics conflict unless opted out', async () => {
    const rootDir = emptyRoot();
    const authConfig = {
      adapter: 'jwt' as const,
      audience: 'https://api.example',
      issuer: 'https://issuer.example',
      login: {
        clientId: 'cli-client',
        grantTypes: ['authorization_code' as const],
        redirectUris: ['http://127.0.0.1/callback'],
        resource: 'https://api.example',
        scopes: [],
      },
    };
    const loginDevices = trail('login.devices', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({
        device: z.array(z.enum(['mobile', 'desktop'])),
      }),
      output: z.object({ ok: z.boolean() }),
    });
    const clashingTopo = topo('auth-flag-clash', authLogin(authConfig), {
      loginDevices,
    });

    const clashResult = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topo: clashingTopo,
    });
    const coherence = clashResult.diagnostics.filter(
      (d) => d.rule === 'cli-command-route-coherence'
    );
    expect(coherence).toHaveLength(1);
    expect(coherence[0]?.message).toContain('--device');
    expect(coherence[0]?.message).toContain('login devices');
    expect(coherence[0]?.message).toContain('"login"');
    expect(coherence[0]?.message).toContain(
      'surfaceOverlay({ cliShortcuts: false })'
    );

    const optedOutResult = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topos: [
        {
          overlays: [surfaceOverlay({ cliShortcuts: false })],
          topo: clashingTopo,
        },
      ],
    });
    expect(
      optedOutResult.diagnostics.filter(
        (d) => d.rule === 'cli-command-route-coherence'
      )
    ).toEqual([]);
  });

  test('errors when derived login or logout shortcuts introduce preset flag conflicts unless opted out', async () => {
    const rootDir = emptyRoot();
    const authConfig = {
      adapter: 'jwt' as const,
      audience: 'https://api.example',
      issuer: 'https://issuer.example',
      login: {
        clientId: 'cli-client',
        grantTypes: ['authorization_code' as const],
        redirectUris: ['http://127.0.0.1/callback'],
        resource: 'https://api.example',
        scopes: [],
      },
    };
    const logoutExport = trail('logout.export', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({
        output: z.array(z.enum(['csv', 'json'])),
      }),
      output: z.object({ ok: z.boolean() }),
    });
    const loginRun = trail('login.run', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({
        dryRun: z.array(z.enum(['fast', 'full'])),
      }),
      output: z.object({ ok: z.boolean() }),
    });
    const logoutDry = trail('logout.dry', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({
        dryRun: z.array(z.enum(['fast', 'full'])),
      }),
      output: z.object({ ok: z.boolean() }),
    });
    const clashingTopo = topo('auth-preset-flag-clash', authLogin(authConfig), {
      loginRun,
      logoutDry,
      logoutExport,
    });

    const clashResult = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topo: clashingTopo,
    });
    const coherence = clashResult.diagnostics.filter(
      (d) => d.rule === 'cli-command-route-coherence'
    );
    // The auth trails support no dry run, so they pass down no --dry-run flag.
    expect(coherence.map((d) => d.message)).toEqual([
      expect.stringContaining('--output on command "logout export"'),
    ]);
    for (const diagnostic of coherence) {
      expect(diagnostic.message).toContain(
        'surfaceOverlay({ cliShortcuts: false })'
      );
    }

    const optedOutResult = await runWarden({
      mode: 'check',
      rootDir,
      tier: 'topo-aware',
      topos: [
        {
          overlays: [surfaceOverlay({ cliShortcuts: false })],
          topo: clashingTopo,
        },
      ],
    });
    expect(
      optedOutResult.diagnostics.filter(
        (d) => d.rule === 'cli-command-route-coherence'
      )
    ).toEqual([]);
  });
});
