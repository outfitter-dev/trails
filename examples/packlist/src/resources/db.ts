/**
 * The packlist `db` resource.
 *
 * `#db` is a conditional import in `package.json`: Bun gets SQLite
 * (`db.sqlite.ts`), and a Worker bundle gets D1 (`db.d1.ts`). The `typecheck`
 * script checks the trails against both, so a trail that reached for a method
 * only SQLite has would not pass.
 */
export { db } from '#db';
