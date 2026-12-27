/**
 * Print the D1 tables for the lookout store. `migrations/0001_store.sql`
 * holds this output.
 *
 * Usage: bun scripts/print-d1-schema.ts (from examples/lookout)
 */
import { renderD1SchemaSql } from '@ontrails/cloudflare/d1';

import { db } from '../src/resources/db.js';
import { lookoutStoreDefinition } from '../src/store.js';

process.stdout.write(
  renderD1SchemaSql(lookoutStoreDefinition, { tablePrefix: db.id })
);
