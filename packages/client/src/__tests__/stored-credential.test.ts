import { describe, expect, test } from 'bun:test';
import { createStoredCredentialSource } from '@ontrails/permits';
import { createCredentialsMock } from '@ontrails/permits/credentials';

import { deriveRemoteCliCommands } from '../cli.js';
import { fetchTransport } from '../fetch.js';
import { deriveClientContract } from '../generate.js';

const contract = deriveClientContract(
  await Bun.file(
    new URL('../../../../examples/junction/trails.lock', import.meta.url)
  ).json()
).unwrap();

const key = {
  audience: 'https://junction.example.com',
  clientId: 'junction-cli',
  issuer: 'https://issuer.example.com',
};

const signedIn = async () => {
  const credentials = createCredentialsMock();
  await credentials.set(key, {
    accessToken: 'stored-token',
    expiresAt: Date.now() + 3_600_000,
    tokenType: 'Bearer',
  });
  return credentials;
};

const remoteCli = (
  credential: ReturnType<typeof createStoredCredentialSource>
) => {
  const seen: Request[] = [];
  const commands = deriveRemoteCliCommands({
    contract,
    include: ['event.list', 'status.health'],
    transport: fetchTransport({
      baseUrl: 'https://junction.example.com/api',
      credential,
      fetch: async (url, init) => {
        seen.push(new Request(url, init));
        return Response.json({
          data: url.pathname.endsWith('/status/health')
            ? { status: 'ok' }
            : { hasMore: false, items: [], total: 0 },
        });
      },
    }),
  }).unwrap();
  const run = async (id: string) => {
    const command = commands.find((c) => c.trail.id === id);
    if (!command) {
      throw new Error(`Expected ${id}`);
    }
    return await command.execute({}, {});
  };
  return { run, seen };
};

describe('remote CLI with a stored credential', () => {
  test('sends the stored token to protected trails and none to public ones', async () => {
    const credential = createStoredCredentialSource({
      credentials: await signedIn(),
      key,
    });
    const { run, seen } = remoteCli(credential);

    const list = await run('event.list');
    const health = await run('status.health');

    expect(list.isOk()).toBe(true);
    expect(health.isOk()).toBe(true);

    expect(seen.map((r) => r.headers.get('authorization'))).toEqual([
      'Bearer stored-token',
      null,
    ]);
  });

  test('a credential stored for another issuer is never sent', async () => {
    const credential = createStoredCredentialSource({
      credentials: await signedIn(),
      key: { ...key, issuer: 'https://other-issuer.example.com' },
    });
    const { run, seen } = remoteCli(credential);

    await run('event.list');

    expect(seen[0]?.headers.has('authorization')).toBe(false);
  });

  test('an unusable credential fails protected calls without blocking public ones', async () => {
    const credentials = createCredentialsMock();
    await credentials.set(key, {
      accessToken: 'expired-token',
      expiresAt: Date.now() - 1000,
      tokenType: 'Bearer',
    });
    const credential = createStoredCredentialSource({
      credentials,
      key,
      loginCommand: 'junction auth login',
    });
    const { run, seen } = remoteCli(credential);

    const denied = await run('event.list');
    const health = await run('status.health');

    expect(denied.isErr() && denied.error.message).toContain(
      'junction auth login'
    );
    expect(health.isOk()).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.headers.has('authorization')).toBe(false);
  });
});
