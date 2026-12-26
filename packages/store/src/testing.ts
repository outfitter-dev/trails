import { ConflictError } from '@ontrails/core';
import { expect } from 'bun:test';

import { versionFieldName } from './store.js';
import type {
  AnyStoreTable,
  EntityOf,
  FiltersOf,
  StoreAccessor,
  StoreIdentifierOf,
  UpsertOf,
} from './types.js';

/** Store accessor under test, with optional cleanup to run after each case. */
export interface StoreAccessorContractSubject<TTable extends AnyStoreTable> {
  readonly accessor: StoreAccessor<TTable>;
  readonly dispose?: () => Promise<void> | void;
}

/** Table, inputs and assertions for `createStoreAccessorContractCases`. */
export interface StoreAccessorContractOptions<TTable extends AnyStoreTable> {
  readonly createInput: () => UpsertOf<TTable>;
  readonly createSubject:
    | (() => StoreAccessorContractSubject<TTable>)
    | (() => Promise<StoreAccessorContractSubject<TTable>>);
  readonly expectCreated:
    | ((entity: EntityOf<TTable>, input: UpsertOf<TTable>) => void)
    | ((entity: EntityOf<TTable>, input: UpsertOf<TTable>) => Promise<void>);
  readonly expectUpdated:
    | ((
        entity: EntityOf<TTable>,
        previous: EntityOf<TTable>,
        input: UpsertOf<TTable>
      ) => void)
    | ((
        entity: EntityOf<TTable>,
        previous: EntityOf<TTable>,
        input: UpsertOf<TTable>
      ) => Promise<void>);
  readonly missingId: StoreIdentifierOf<TTable>;
  /**
   * Builds an update that leaves out some of the existing entity's fields.
   * When given, the contract checks that the update keeps their stored values.
   * Include a field with a schema default that `createInput` sets to another
   * value.
   */
  readonly partialInput?: (existing: EntityOf<TTable>) => UpsertOf<TTable>;
  readonly seedExisting?:
    | ((accessor: StoreAccessor<TTable>) => Promise<EntityOf<TTable>>)
    | ((accessor: StoreAccessor<TTable>) => EntityOf<TTable>);
  readonly table: TTable;
  readonly updateInput: (existing: EntityOf<TTable>) => UpsertOf<TTable>;
}

/** One named store accessor check to register with your test runner. */
export interface StoreAccessorContractCase {
  readonly name: string;
  readonly run: () => Promise<void>;
}

const listByIdentity = async <TTable extends AnyStoreTable>(
  table: TTable,
  accessor: StoreAccessor<TTable>,
  entity: EntityOf<TTable>
): Promise<readonly EntityOf<TTable>[]> => {
  const identity = table.identity as keyof EntityOf<TTable> & string;
  const filters = {
    [identity]: entity[identity],
  } as FiltersOf<TTable>;

  return await accessor.list(filters);
};

const withSubject = async <TTable extends AnyStoreTable, TResult>(
  createSubject: StoreAccessorContractOptions<TTable>['createSubject'],
  run: (subject: StoreAccessorContractSubject<TTable>) => Promise<TResult>
): Promise<TResult> => {
  const subject = await createSubject();

  try {
    return await run(subject);
  } finally {
    await subject.dispose?.();
  }
};

const seedExistingEntity = async <TTable extends AnyStoreTable>(
  options: StoreAccessorContractOptions<TTable>,
  accessor: StoreAccessor<TTable>
): Promise<EntityOf<TTable>> => {
  if (options.seedExisting !== undefined) {
    return await options.seedExisting(accessor);
  }

  return await accessor.upsert(options.createInput());
};

const partialUpsertCase = <TTable extends AnyStoreTable>(
  options: StoreAccessorContractOptions<TTable>,
  partialInput: (existing: EntityOf<TTable>) => UpsertOf<TTable>
): StoreAccessorContractCase => ({
  name: 'upsert keeps the stored value of every field the input leaves out',
  run: async () => {
    await withSubject(options.createSubject, async ({ accessor }) => {
      const existing = await seedExistingEntity(options, accessor);
      const input = partialInput(existing);
      const updated = await accessor.upsert(input);
      const managed = new Set<string>([
        ...options.table.generated,
        versionFieldName,
      ]);
      const omitted = Object.entries(existing).filter(
        ([field]) => !Object.hasOwn(input, field) && !managed.has(field)
      );

      expect(omitted).not.toEqual([]);
      expect(updated).toMatchObject(Object.fromEntries(omitted));
    });
  },
});

const missingVersionedRowCase = <TTable extends AnyStoreTable>(
  options: StoreAccessorContractOptions<TTable>
): StoreAccessorContractCase => ({
  name: 'upsert rejects an expected version when the identity is missing',
  run: async () => {
    await withSubject(options.createSubject, async ({ accessor }) => {
      const input: UpsertOf<TTable> = {
        ...options.createInput(),
        [options.table.identity]: options.missingId,
        [versionFieldName]: 3,
      };

      await expect(accessor.upsert(input)).rejects.toBeInstanceOf(
        ConflictError
      );
      expect(await accessor.get(options.missingId)).toBeNull();
    });
  },
});

/**
 * Shared contract cases for backend-agnostic writable store accessors.
 *
 * Adapters can register these with their own `test(...)` wrappers so the
 * baseline `get/list/upsert/remove` contract stays aligned across runtimes
 * without fighting repository-specific test-lint rules. A versioned table and
 * a `partialInput` option each add a case.
 */
export const createStoreAccessorContractCases = <TTable extends AnyStoreTable>(
  options: StoreAccessorContractOptions<TTable>
): readonly StoreAccessorContractCase[] =>
  [
    {
      name: 'upsert creates an entity and exposes it through get/list',
      run: async () => {
        await withSubject(options.createSubject, async ({ accessor }) => {
          const input = options.createInput();
          const created = await accessor.upsert(input);

          await options.expectCreated(created, input);
          expect(
            await accessor.get(
              created[
                options.table.identity as keyof EntityOf<TTable> & string
              ] as StoreIdentifierOf<TTable>
            )
          ).toEqual(created);
          expect(
            await listByIdentity(options.table, accessor, created)
          ).toEqual([created]);
        });
      },
    },
    {
      name: 'upsert updates an existing entity in place when the identity matches',
      run: async () => {
        await withSubject(options.createSubject, async ({ accessor }) => {
          const existing = await seedExistingEntity(options, accessor);
          const input = options.updateInput(existing);
          const updated = await accessor.upsert(input);
          const identity = options.table.identity as keyof EntityOf<TTable> &
            string;

          expect(updated[identity]).toBe(existing[identity]);
          await options.expectUpdated(updated, existing, input);
          expect(
            await accessor.get(updated[identity] as StoreIdentifierOf<TTable>)
          ).toEqual(updated);
          expect(
            await listByIdentity(options.table, accessor, updated)
          ).toEqual([updated]);
        });
      },
    },
    {
      name: 'remove deletes an existing entity',
      run: async () => {
        await withSubject(options.createSubject, async ({ accessor }) => {
          const existing = await seedExistingEntity(options, accessor);
          const identity = options.table.identity as keyof EntityOf<TTable> &
            string;
          const removed = await accessor.remove(
            existing[identity] as StoreIdentifierOf<TTable>
          );

          expect(removed).toEqual({ deleted: true });
          expect(
            await accessor.get(existing[identity] as StoreIdentifierOf<TTable>)
          ).toBeNull();
        });
      },
    },
    {
      name: 'get returns null for a missing identity',
      run: async () => {
        await withSubject(options.createSubject, async ({ accessor }) => {
          expect(await accessor.get(options.missingId)).toBeNull();
        });
      },
    },
    {
      name: 'remove reports false when the identity is missing',
      run: async () => {
        await withSubject(options.createSubject, async ({ accessor }) => {
          expect(await accessor.remove(options.missingId)).toEqual({
            deleted: false,
          });
        });
      },
    },
    ...(options.table.versioned ? [missingVersionedRowCase(options)] : []),
    ...(options.partialInput === undefined
      ? []
      : [partialUpsertCase(options, options.partialInput)]),
  ] as const;
