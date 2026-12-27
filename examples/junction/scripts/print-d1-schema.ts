/**
 * Print the D1 tables for the relay store. `migrations/0001_store.sql`
 * holds this output.
 *
 * Usage: bun scripts/print-d1-schema.ts (from examples/junction)
 */
import { renderD1SchemaSql } from '@ontrails/cloudflare/d1';

import { relayStoreResource } from '../src/resources/relay-store.js';
import { relayStoreDefinition } from '../src/store.js';

process.stdout.write(
  renderD1SchemaSql(relayStoreDefinition, {
    tablePrefix: relayStoreResource.id,
  })
);
