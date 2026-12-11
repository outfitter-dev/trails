import { expect, test } from 'bun:test';
import {
  Result,
  surfaceOverlay,
  topo,
  trail,
  zodToJsonSchema,
} from '@ontrails/core';
import { z } from 'zod';

import { deriveHttpRoutes } from '@ontrails/http';
import { deriveMcpTools } from '@ontrails/mcp';
import { deriveTopoGraph } from '@ontrails/topography';
import { authLogin } from '@ontrails/permits';
import { createProgram } from '@ontrails/commander';

const configured = () =>
  authLogin({
    adapter: 'jwt',
    audience: 'https://app.example',
    issuer: 'https://issuer.example',
    login: {
      clientId: 'native-client',
      grantTypes: ['authorization_code'],
      redirectUris: ['http://127.0.0.1/callback'],
      resource: 'https://app.example',
      scopes: [],
    },
  });

test('compiled scalar CLI aliases resolve identically at Commander startup across disjoint surfaces', async () => {
  let invoked = false;
  const local = trail('auth.login', {
    allowedSurfaces: ['cli'],
    implementation: () => {
      invoked = true;
      return Result.ok({ ok: true });
    },
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
  });
  const remote = trail('auth.status', {
    allowedSurfaces: ['http'],
    implementation: () => Result.ok({ ok: true }),
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
  });
  const graph = topo('alias-app', { local, remote });
  const overlays = [surfaceOverlay({ cli: { signin: 'auth.*' } })];
  const compiled = deriveTopoGraph(graph, { overlays });
  expect(
    compiled.entries.find((entry) => entry.id === remote.id)?.cli
  ).toBeUndefined();
  expect(
    compiled.entries.find((entry) => entry.id === local.id)?.cli?.routes
  ).toContainEqual(
    expect.objectContaining({ path: ['signin'], target: local.id })
  );
  const program = createProgram(graph, { onResult: async () => {}, overlays });
  await program.parseAsync(['node', 'app', 'signin']);
  expect(invoked).toBe(true);
});

test('static membership and CLI-only availability persist in the graph artifact', () => {
  const graph = deriveTopoGraph(topo('app', configured()));
  const serialized = JSON.stringify(graph);
  const stored = JSON.parse(serialized) as typeof graph;
  const login = stored.entries.find((entry) => entry.id === 'auth.login');
  const logout = stored.entries.find((entry) => entry.id === 'auth.logout');
  const status = stored.entries.find((entry) => entry.id === 'auth.status');
  expect(login?.allowedSurfaces).toEqual(['cli']);
  expect(login?.surfaces).toEqual([]);
  expect(login?.cli?.path).toEqual(['auth', 'login']);
  expect(logout?.allowedSurfaces).toEqual(['cli']);
  expect(logout?.surfaces).toEqual([]);
  expect(logout?.cli?.path).toEqual(['auth', 'logout']);
  expect(status?.allowedSurfaces).toEqual(['cli']);
  expect(status?.surfaces).toEqual([]);
  expect(status?.cli?.path).toEqual(['auth', 'status']);
  const ineligible = deriveTopoGraph(
    topo('app', authLogin({ adapter: 'none' }))
  );
  expect(ineligible.entries.some((entry) => entry.id === 'auth.login')).toBe(
    false
  );
  expect(ineligible.entries.some((entry) => entry.id === 'auth.logout')).toBe(
    false
  );
  expect(ineligible.entries.some((entry) => entry.id === 'auth.status')).toBe(
    false
  );
});

test('HTTP and MCP exclude login, logout and status under broad and exact includes', () => {
  const graph = topo('app', configured());
  for (const include of [
    ['**'],
    ['auth.login'],
    ['auth.logout'],
    ['auth.status'],
  ]) {
    expect(deriveHttpRoutes(graph, { include }).unwrap()).toEqual([]);
    expect(deriveMcpTools(graph, { include }).unwrap()).toEqual([]);
  }
});

test('expanded MCP app bindings cannot expose auth family trails', () => {
  const graph = topo('app', configured());
  const tools = deriveMcpTools(graph, {
    overlays: [surfaceOverlay({ mcp: { account: ['auth.*'] } })],
  });
  if (tools.isOk()) {
    expect(tools.value).toEqual([]);
  } else {
    expect(tools.error.message).toContain('resolves to no trails');
  }
});

test('stored broad MCP bindings retain only available members', () => {
  const graph = topo('app', configured(), {
    show: trail('auth.show', {
      implementation: () => Result.ok({ ok: true }),
      input: z.object({}),
      intent: 'read',
      output: z.object({ ok: z.boolean() }),
    }),
  });
  const overlays = [surfaceOverlay({ mcp: { account: ['auth.*'] } })];
  const stored = deriveTopoGraph(graph, { overlays });
  expect(stored.trailheads?.[0]?.memberIds).toEqual(['auth.show']);
  const tools = deriveMcpTools(graph, { overlays }).unwrap();
  expect(tools).toHaveLength(1);
});

test('auth secrets and credential values never establish graph eligibility', () => {
  const module = configured();
  const config = module.auth.config?.parse();
  if (config === undefined) {
    throw new Error('Expected static auth configuration');
  }
  const withSecret = authLogin({
    ...config,
    adapter: 'jwt',
    secret: 'private-config-sentinel',
  });
  const serialized = JSON.stringify(deriveTopoGraph(topo('app', withSecret)));
  expect(serialized).not.toContain('private-config-sentinel');
  expect(serialized).not.toContain('accessToken');
  expect(serialized).not.toContain('refreshToken');
  const schema = withSecret.auth.config;
  if (schema === undefined) {
    throw new Error('Expected the static auth config schema');
  }
  const jsonSchema = zodToJsonSchema(schema);
  expect(jsonSchema).toHaveProperty('anyOf');
  expect(JSON.stringify(jsonSchema)).not.toContain('private-config-sentinel');
  expect(JSON.stringify(z.toJSONSchema(schema))).not.toContain(
    'private-config-sentinel'
  );
  expect(schema.parse()).toHaveProperty('secret', 'private-config-sentinel');
});
