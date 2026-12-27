import { NetworkError } from '@ontrails/core';

import type {
  CloudflareD1Database,
  CloudflareD1PreparedStatement,
} from './index.js';

/**
 * The D1 errors that Cloudflare says to retry. D1 gives them no code, so they
 * are recognized by their text.
 *
 * @see https://developers.cloudflare.com/d1/observability/debug-d1/
 * @see https://developers.cloudflare.com/d1/best-practices/retry-queries/
 */
const TRANSIENT_MESSAGES = [
  'Network connection lost',
  'storage caused object to be reset',
  'reset because its code was updated',
  'Cannot resolve D1 DB due to transient issue on remote node',
];

const isTransient = (error: Error): boolean =>
  TRANSIENT_MESSAGES.some((message) => error.message.includes(message)) ||
  (error.cause instanceof Error && isTransient(error.cause));

const reportTransient = async <T>(query: () => Promise<T>): Promise<T> => {
  try {
    return await query();
  } catch (error) {
    if (error instanceof Error && isTransient(error)) {
      throw new NetworkError(`D1 failed for a moment: ${error.message}`, {
        cause: error,
      });
    }
    throw error;
  }
};

const wrapStatement = (
  statement: CloudflareD1PreparedStatement
): CloudflareD1PreparedStatement => ({
  all: async <TRow>() => await reportTransient(() => statement.all<TRow>()),
  bind: (...values) => wrapStatement(statement.bind(...values)),
  first: async <TRow>() => await reportTransient(() => statement.first<TRow>()),
  run: async () => await reportTransient(() => statement.run()),
});

/**
 * The same database, with its passing failures reported as a `NetworkError`.
 * Nothing is retried here, because D1 may have committed a write that failed.
 */
export const withTransientErrors = (
  database: CloudflareD1Database
): CloudflareD1Database => ({
  exec: async (query) => await reportTransient(() => database.exec(query)),
  prepare: (query) => wrapStatement(database.prepare(query)),
});
