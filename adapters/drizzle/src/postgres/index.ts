/**
 * Keep a Trails store in Postgres, through Drizzle and node-postgres (`pg`).
 *
 * @see https://node-postgres.com
 */
export { connectPostgres, connectReadOnlyPostgres } from './resource.js';
export { renderPostgresSchemaSql } from './schema.js';
export type {
  PostgresClient,
  PostgresDatabase,
  PostgresQueryContext,
  PostgresStoreConnection,
  PostgresStoreOptions,
  PostgresStoreResource,
  PostgresStoreSchema,
  ReadOnlyPostgresStoreConnection,
  ReadOnlyPostgresStoreOptions,
} from './types.js';
