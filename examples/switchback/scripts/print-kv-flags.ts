/**
 * Print the committed flag definitions as Workers KV entries, for
 * `cf kv keys bulk-put --body`.
 *
 * Usage: bun scripts/print-kv-flags.ts (from examples/switchback)
 */
import { createFileFlagStore, FLAGS_FILE } from '../src/resources/flags.js';
import { deriveFlagKvEntries } from '../src/resources/flags-kv.js';

const flags = await createFileFlagStore(FLAGS_FILE).list();
console.log(JSON.stringify(deriveFlagKvEntries(flags)));
