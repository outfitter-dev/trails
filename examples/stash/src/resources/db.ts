/**
 * The `stash.db` resource.
 *
 * `#platform` is a conditional import in `package.json`: Bun gets SQLite
 * (`platform.bun.ts`), and a Worker bundle gets D1 (`platform.workerd.ts`).
 * The `typecheck` script checks the trails against both.
 */

import type { db } from '#platform';

export { db } from '#platform';

/** Typed connection shape for the stash store. */
export type StashConnection = ReturnType<(typeof db)['from']>;
