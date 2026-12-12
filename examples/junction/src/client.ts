import { createClient, fetchTransport } from '@ontrails/client';
import { NetworkError, Result, ValidationError } from '@ontrails/core';

import { contract } from './generated/client.js';

export interface RunTypedClientDemoOptions {
  readonly baseUrl: string;
  readonly token: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asError = (value: unknown): Error =>
  value instanceof Error ? value : new Error(String(value));

const signGithubPayload = async (
  rawBody: string,
  secret: string
): Promise<string> => {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { hash: 'SHA-256', name: 'HMAC' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(rawBody)
  );
  const hex = Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
  return `sha256=${hex}`;
};

const receiveSignedWebhook = async (options: {
  readonly baseUrl: string;
  readonly endpointId: string;
  readonly secret: string;
}) => {
  const rawBody = JSON.stringify({ source: 'typed-client-demo' });
  let response: Response;
  try {
    response = await fetch(
      new URL(
        `/hooks/${encodeURIComponent(options.endpointId)}`,
        options.baseUrl
      ),
      {
        body: rawBody,
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'typed-client-demo',
          'x-hub-signature-256': await signGithubPayload(
            rawBody,
            options.secret
          ),
        },
        method: 'POST',
        redirect: 'error',
      }
    );
  } catch (error) {
    return Result.err(
      new NetworkError('Signed webhook request failed', {
        cause: asError(error),
      })
    );
  }

  if (!response.ok) {
    return Result.err(
      new ValidationError('Junction rejected the signed webhook', {
        context: { status: response.status },
      })
    );
  }

  let envelope: unknown;
  try {
    envelope = await response.json();
  } catch (error) {
    return Result.err(
      new ValidationError('Junction returned an invalid webhook receipt', {
        cause: asError(error),
      })
    );
  }
  const data = isRecord(envelope) ? envelope['data'] : undefined;
  if (!isRecord(data)) {
    return Result.err(
      new ValidationError('Junction returned an invalid webhook receipt')
    );
  }
  const { eventId } = data;
  if (
    typeof eventId !== 'string' ||
    eventId.length === 0 ||
    data['signatureValid'] !== true
  ) {
    return Result.err(
      new ValidationError('Junction returned an invalid webhook receipt')
    );
  }
  return Result.ok({ eventId });
};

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

  const receipt = await receiveSignedWebhook({
    baseUrl: options.baseUrl,
    endpointId: created.value.id,
    secret: created.value.secret,
  });
  if (receipt.isErr()) {
    return receipt;
  }

  const events = await client.call('event.list', {
    endpointId: created.value.id,
    limit: 1,
  });
  if (events.isErr()) {
    return Result.err(events.error);
  }

  if (!events.value.items.some((event) => event.id === receipt.value.eventId)) {
    return Result.err(
      new ValidationError('Received event was absent from the typed event page')
    );
  }

  const replay = await client.call('event.replay', {
    id: receipt.value.eventId,
  });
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
