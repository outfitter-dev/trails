import { createClient, fetchTransport } from '@ontrails/client';
import { Result } from '@ontrails/core';

import { contract } from './generated/client.js';

export interface RunTypedClientDemoOptions {
  readonly baseUrl: string;
  readonly token: string;
}

/** Exercise Junction through the generated contract without exposing secrets. */
export const runTypedClientDemo = async (
  options: RunTypedClientDemoOptions
) => {
  const client = createClient({
    contract,
    transport: fetchTransport({
      baseUrl: options.baseUrl,
      credential: () => options.token,
    }),
  });

  const created = await client.call('endpoint.create', {
    name: 'Typed client demo',
    source: 'github',
  });
  if (created.isErr()) {
    return Result.err(created.error);
  }

  const events = await client.call('event.list', { limit: 1 });
  if (events.isErr()) {
    return Result.err(events.error);
  }

  const replay = await client.call('event.replay', { id: 'evt_seed_push' });
  if (replay.isErr()) {
    return Result.err(replay.error);
  }

  return Result.ok({
    endpoint: {
      id: created.value.id,
      name: created.value.name,
      source: created.value.source,
    },
    events: events.value,
    replay: replay.value,
  });
};
