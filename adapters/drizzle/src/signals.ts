import { isDeepStrictEqual } from 'node:util';

import type { Signal, TrailContext } from '@ontrails/core';
import type {
  AnyStoreTable,
  EntityOf,
  InsertOf,
  StoreIdentifierOf,
  StoreTableAccessor,
  UpdateOf,
  UpsertOf,
} from '@ontrails/store';

export type BoundFireFn = NonNullable<TrailContext['fire']>;

/**
 * Best-effort signal emission after a successful DB write.
 *
 * Signal errors are caught and logged rather than re-thrown so that a
 * listener failure does not mask a successful database mutation. The
 * caller already holds the write result; surfacing a signal error here
 * would discard it and confuse error handling upstream.
 */
const fireDerivedSignal = async <TTable extends AnyStoreTable>(
  fire: BoundFireFn,
  derivedSignal: Signal<unknown>,
  entity: EntityOf<TTable>
): Promise<void> => {
  try {
    await fire(derivedSignal, entity);
  } catch (error) {
    console.warn(
      `[drizzle] signal "${derivedSignal.id}" emission threw:`,
      error
    );
  }
};

const inputIdentity = <TTable extends AnyStoreTable>(
  table: TTable,
  input: UpsertOf<TTable>
): StoreIdentifierOf<TTable> | undefined =>
  input[table.identity as keyof UpsertOf<TTable> & string] as
    | StoreIdentifierOf<TTable>
    | undefined;

const changedEntity = <TTable extends AnyStoreTable>(
  previous: EntityOf<TTable> | null,
  next: EntityOf<TTable> | null
): next is EntityOf<TTable> =>
  previous !== null && next !== null && !isDeepStrictEqual(previous, next);

/** Fire a table's change signals after each write that changed a row. */
export const bindWritableAccessorSignals = <TTable extends AnyStoreTable>(
  table: TTable,
  accessor: StoreTableAccessor<TTable>,
  fire: BoundFireFn
): StoreTableAccessor<TTable> =>
  Object.freeze({
    ...accessor,
    async insert(input: InsertOf<TTable>) {
      const created = await accessor.insert(input);
      await fireDerivedSignal(fire, table.signals.created, created);
      return created;
    },
    async remove(id: StoreIdentifierOf<TTable>) {
      // Snapshot taken before delete. May be stale under concurrent writes
      // since StoreAccessor.remove returns `{ deleted: boolean }` without a
      // post-delete returning clause. Acceptable for signal consumers that
      // tolerate eventual consistency; revisit if strict ordering is needed.
      const existing = await accessor.get(id);
      const removed = await accessor.remove(id);
      if (removed.deleted && existing !== null) {
        await fireDerivedSignal(fire, table.signals.removed, existing);
      }
      return removed;
    },
    async update(id: StoreIdentifierOf<TTable>, input: UpdateOf<TTable>) {
      if (table.versioned) {
        // Versioned tables auto-increment the version column on every write,
        // so changedEntity always detects a diff. Skip the redundant pre-read
        // and fire unconditionally on successful update.
        const updated = await accessor.update(id, input);
        if (updated !== null) {
          await fireDerivedSignal(fire, table.signals.updated, updated);
        }
        return updated;
      }
      const existing = await accessor.get(id);
      const updated = await accessor.update(id, input);
      if (changedEntity(existing, updated)) {
        await fireDerivedSignal(fire, table.signals.updated, updated);
      }
      return updated;
    },
    async upsert(input: UpsertOf<TTable>) {
      const existingId = inputIdentity(table, input);
      // NOTE: pre-read is not transactional with the write below. Under
      // concurrent deletes, `existing` may be non-null while `accessor.upsert`
      // actually inserts. `created` vs `updated` signal discrimination is
      // best-effort — matches the same caveat documented on `remove`.
      const existing =
        existingId === undefined ? null : await accessor.get(existingId);
      const written = await accessor.upsert(input);

      if (existing === null) {
        await fireDerivedSignal(fire, table.signals.created, written);
        return written;
      }

      if (changedEntity(existing, written)) {
        await fireDerivedSignal(fire, table.signals.updated, written);
      }
      return written;
    },
  });
