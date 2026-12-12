import { describe, expect, test } from 'bun:test';
import {
  ConflictError,
  PermissionError,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { ClientContract, ClientTransportRequest } from '../types.js';
import { deriveRemoteCliCommands } from '../cli.js';
import { deriveClientContract } from '../generate.js';

const contract = deriveClientContract(
  await Bun.file(
    new URL('../../../../examples/junction/trails.lock', import.meta.url)
  ).json()
).unwrap();

const fixture = (source: ClientContract = contract) => {
  const requests: ClientTransportRequest[] = [];
  const transport = {
    call: (request: ClientTransportRequest) => {
      requests.push(request);
      return Promise.resolve(
        Result.err(new PermissionError('denied by server'))
      );
    },
    surface: 'http' as const,
  };
  return { options: { contract: source, transport }, requests };
};

describe('remote CLI', () => {
  test('derives routes and flags without local permit or resource requirements', async () => {
    const { options, requests } = fixture();
    const commands = deriveRemoteCliCommands(options).unwrap();
    expect(commands.length).toBe(Object.keys(contract.trails).length);
    const list = commands.find((c) => c.trail.id === 'delivery.list');
    if (!list) {
      throw new Error('Expected delivery.list');
    }
    expect(list.path).toEqual(['delivery', 'list']);
    expect(list.flags.map((f) => f.name)).toEqual(
      expect.arrayContaining(['target-id', 'status', 'limit', 'offset', 'json'])
    );
    expect(list.trail.permit).toBeUndefined();
    expect(list.trail.resources).toEqual([]);
    const result = await list.execute(
      {},
      { json: true, limit: 4, status: 'failed', targetId: 'acme' }
    );
    expect(result.isErr() && result.error).toBeInstanceOf(PermissionError);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.input).toEqual({
      limit: 4,
      status: 'failed',
      targetId: 'acme',
    });
    expect(requests[0]?.trail.http).toEqual({
      inputSource: 'query',
      method: 'GET',
      path: '/delivery/list',
    });
  });

  test('binds a single command with a positional and keeps its locked aliases', async () => {
    const replay = contract.trails['event.replay'];
    if (!replay) {
      throw new Error('Expected event.replay');
    }
    const routes = [
      {
        kind: 'canonical',
        path: ['events', 'replay'],
        source: 'trail',
        target: 'event.replay',
      },
      {
        kind: 'alias',
        path: ['redo'],
        source: 'surface',
        target: 'event.replay',
      },
    ] as const;
    const { options, requests } = fixture({
      ...contract,
      trails: {
        ...contract.trails,
        'event.replay': { ...replay, cli: { path: routes[0].path, routes } },
      },
    });
    const commands = deriveRemoteCliCommands({
      ...options,
      include: ['event.replay'],
    }).unwrap();
    const [command] = commands;
    if (!command) {
      throw new Error('Expected remote command');
    }
    expect(commands).toHaveLength(1);
    expect(command.routes).toEqual(routes);
    expect(command.args.map((a) => a.name)).toEqual(['id']);
    expect(command.flags.map((f) => f.name)).not.toContain('dry-run');
    await command.execute({ id: 'evt-1' }, {});
    expect(requests[0]?.input).toEqual({ id: 'evt-1' });
    expect(requests[0]?.trail.http?.inputSource).toBe('body');
  });

  test('unsupported modes and invalid input fail before dispatch', async () => {
    const { options, requests } = fixture();
    const [cmd] = deriveRemoteCliCommands({
      ...options,
      include: ['event.replay'],
    }).unwrap();
    if (!cmd) {
      throw new Error('Expected event.replay');
    }
    for (const flag of [
      'permit',
      'devPermit',
      'token',
      'dryRun',
      'dry-run',
      'trailVersion',
      'trail-version',
      'watch',
      'all',
      'version',
    ]) {
      const result = await cmd.execute({ id: 'evt-1' }, { [flag]: true });
      expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    }
    const missing = await cmd.execute({}, {});
    expect(missing.isErr() && missing.error).toBeInstanceOf(ValidationError);
    const spoof = await cmd.execute(
      {},
      { inputJson: '{"id":"evt-1","permit":"forged"}' }
    );
    expect(spoof.isErr() && spoof.error).toBeInstanceOf(ValidationError);
    const preview = await cmd.execute({ id: 'evt-1' }, {}, { dryRun: true });
    expect(preview.isErr() && preview.error).toBeInstanceOf(ValidationError);
    expect(requests).toHaveLength(0);
  });

  test('refuses unavailable routes, reserved fields and mismatched server evidence', async () => {
    const { options, requests } = fixture();
    const replay = contract.trails['event.replay'];
    if (!replay) {
      throw new Error('Expected event.replay');
    }
    for (const candidate of [
      { ...replay, cli: undefined },
      { ...replay, http: undefined },
      {
        ...replay,
        input: { properties: { permit: { type: 'string' } }, type: 'object' },
      },
    ]) {
      const result = deriveRemoteCliCommands({
        ...options,
        contract: { ...contract, trails: { 'event.replay': candidate } },
        include: ['event.replay'],
      });
      expect(result.isErr() && result.error).toBeInstanceOf(ValidationError);
    }
    expect(
      deriveRemoteCliCommands({
        ...options,
        include: ['delivery.send'],
      }).isErr()
    ).toBe(true);
    const [command] = deriveRemoteCliCommands({
      ...options,
      include: ['event.replay'],
      serverManifest: { ...contract.manifest, app: 'wrong' },
    }).unwrap();
    if (!command) {
      throw new Error('Expected remote command');
    }
    const result = await command.execute({ id: 'evt-1' }, {});
    expect(result.isErr() && result.error).toBeInstanceOf(ConflictError);
    expect(requests).toHaveLength(0);
  });
});
