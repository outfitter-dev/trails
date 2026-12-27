import {
  AlreadyExistsError,
  InternalError,
  isTrailsError,
  NetworkError,
  TimeoutError,
  ValidationError,
} from '@ontrails/core';
import { DrizzleQueryError } from 'drizzle-orm';

/** @see https://www.postgresql.org/docs/current/errcodes-appendix.html */
const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const UNDEFINED_COLUMN = '42703';
const UNDEFINED_TABLE = '42P01';

/**
 * Postgres gave up on the statement, and says that a new try can work:
 * serialization failure, deadlock, lock not available, and a cancelled query,
 * which includes a statement timeout.
 */
const GAVE_UP_CODES = new Set(['40001', '40P01', '55P03', '57014']);

/**
 * The server was not there, went away, or had no room. The numbers are "too
 * many connections", and the three ways a server says that it is going down or
 * not up yet. The names come from the operating system.
 */
const CONNECTION_CODES = new Set([
  '53300',
  '57P01',
  '57P02',
  '57P03',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
]);

/** `pg` gives its own connection errors no code. */
const CONNECTION_MESSAGES = [
  'Client has encountered a connection error',
  'Connection terminated',
  'timeout exceeded when trying to connect',
];

/**
 * The driver's own error. Drizzle wraps it in one whose message holds the
 * whole query and its values.
 */
const driverError = (error: unknown): Error => {
  if (error instanceof DrizzleQueryError && error.cause !== undefined) {
    return error.cause;
  }
  return error instanceof Error ? error : new Error(String(error));
};

const errorCode = (error: Error): string =>
  'code' in error && typeof error.code === 'string' ? error.code : '';

const isConnectionError = (error: Error, code: string): boolean =>
  CONNECTION_CODES.has(code) ||
  code.startsWith('08') ||
  CONNECTION_MESSAGES.some((message) => error.message.includes(message));

/** Data exceptions, NOT NULL and CHECK: the row does not fit its columns. */
const isRejectedValue = (code: string): boolean =>
  code.startsWith('22') || code === '23502' || code === '23514';

export const isUniqueViolation = (error: unknown): boolean =>
  errorCode(driverError(error)) === UNIQUE_VIOLATION;

/** The Trails error for a failure that no single table caused. */
export const mapConnectionError = (error: unknown): Error => {
  const cause = driverError(error);
  if (isTrailsError(cause)) {
    return cause;
  }
  const code = errorCode(cause);
  if (GAVE_UP_CODES.has(code)) {
    return new TimeoutError(`Postgres gave up on a query: ${cause.message}`, {
      cause,
    });
  }
  if (isConnectionError(cause, code)) {
    return new NetworkError(
      `Drizzle store lost its Postgres connection: ${cause.message || code}`,
      { cause }
    );
  }
  return cause;
};

/** The Trails error for a failed call on one table. */
export const mapPostgresError = (tableName: string, error: unknown): Error => {
  const cause = mapConnectionError(error);
  if (isTrailsError(cause)) {
    return cause;
  }
  if (cause.name === 'ZodError') {
    return new ValidationError(
      `Store table "${tableName}" input failed schema validation: ${cause.message}`,
      { cause }
    );
  }

  const code = errorCode(cause);
  if (code === UNIQUE_VIOLATION) {
    return new AlreadyExistsError(
      `Drizzle store write to table "${tableName}" violated a uniqueness constraint`,
      { cause }
    );
  }
  if (code === FOREIGN_KEY_VIOLATION) {
    return new ValidationError(
      `Drizzle store write to table "${tableName}" violated a foreign key constraint`,
      { cause }
    );
  }
  if (isRejectedValue(code)) {
    return new ValidationError(
      `Postgres rejected a value for table "${tableName}": ${cause.message}`,
      { cause }
    );
  }
  if (code === UNDEFINED_TABLE || code === UNDEFINED_COLUMN) {
    return new InternalError(
      `The Postgres schema for table "${tableName}" is missing or out of date: ${cause.message}. Apply your migrations, or start from renderPostgresSchemaSql().`,
      { cause }
    );
  }
  return new InternalError(
    `Drizzle store encountered an unexpected error for table "${tableName}": ${cause.message}`,
    { cause }
  );
};
