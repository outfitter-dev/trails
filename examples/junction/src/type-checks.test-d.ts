import {
  createClient,
  fetchTransport,
  webSocketTransport,
} from '@ontrails/client';
import type { Result, TrailsError } from '@ontrails/core';

import { contract } from './generated/client.js';

const fetchClient = createClient({
  contract,
  transport: fetchTransport({ baseUrl: 'https://example.test/api' }),
});
const rpcClient = createClient({
  contract,
  transport: webSocketTransport({ url: 'wss://example.test/rpc' }),
});

const replay = fetchClient.call('event.replay', { id: 'seed' });
const sameReply: typeof replay = rpcClient.call('event.replay', { id: 'seed' });
const expected: Promise<
  Result<{ readonly eventId: string; readonly replayed: boolean }, TrailsError>
> = sameReply;
void expected;

const verifyPage = async () => {
  const page = await fetchClient.call('delivery.list', {
    limit: 1,
    offset: 0,
    status: 'failed',
  });
  if (page.isOk()) {
    const [first] = page.value.items;
    const lastError: string | null | undefined = first?.lastError;
    void lastError;
    // @ts-expect-error Only the locked page fields are available.
    void page.value.cursor;
  }
};
void verifyPage;

// @ts-expect-error Missing required trail field.
void fetchClient.call('endpoint.create', { name: 'hook' });
// @ts-expect-error Source comes from the locked string enum.
void rpcClient.call('endpoint.create', { name: 'hook', source: 'unknown' });
// @ts-expect-error Layer fields carry their own types.
void fetchClient.call('event.list', { limit: 'ten' });
// @ts-expect-error Historical versions are unavailable.
void rpcClient.call('event.list', {}, { version: 1 });
// @ts-expect-error Internal implementation.
void fetchClient.call('delivery.send', {});
// @ts-expect-error Activation-only receiver.
void rpcClient.call('webhook.receive', {});
