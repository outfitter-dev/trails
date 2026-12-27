/**
 * The `junction.store` resource.
 *
 * `#platform` is a conditional import in `package.json`: Bun gets SQLite
 * (`platform.bun.ts`), and a Worker bundle gets D1 (`platform.workerd.ts`).
 * The `typecheck` script checks the trails against both.
 */
export { relayStoreResource } from '#platform';
