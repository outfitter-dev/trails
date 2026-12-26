import { InternalError, NotFoundError, Result, trail } from '@ontrails/core';
import type {
  AnySignal,
  PermitRequirement,
  Resource,
  Trail,
  TrailContext,
  TrailExample,
} from '@ontrails/core';
import type { z } from 'zod';

import { versionFieldName } from '../store.js';
import type {
  AnyStoreTable,
  EntityOf,
  ReadOnlyStoreTableAccessor,
  StoreAccessor,
  StoreIdentifierOf,
  UpsertOf,
} from '../types.js';
import {
  assertCurrentEntityOption,
  createTableEntity,
  mapStoreTrailError,
} from './utils.js';
import type { TableEntity } from './utils.js';

type IdentityInputOf<TTable extends AnyStoreTable> = Readonly<
  Record<Extract<TTable['identity'], string>, StoreIdentifierOf<TTable>>
>;

type SourceConnection<TTable extends AnyStoreTable> = Readonly<
  Record<TTable['name'], ReadOnlyStoreTableAccessor<TTable>>
>;

type TargetConnection<TTable extends AnyStoreTable> = Readonly<
  Record<TTable['name'], StoreAccessor<TTable>>
>;

/** The table and store resource on one side of a `sync` trail. */
export interface SyncEndpoint<
  TTable extends AnyStoreTable,
  TConnection extends SourceConnection<TTable> | TargetConnection<TTable>,
> {
  /**
   * Existing table entity to register on the produced trail for this
   * endpoint. Pass the entity a `crud()` bundle over the same table
   * exposes (its `entity` property) so `topo()` sees one shared
   * instance instead of rejecting two same-named rebuilds as
   * duplicates. When omitted, the factory builds one from the table.
   */
  readonly entity?: TableEntity<TTable>;
  readonly resource: Resource<TConnection>;
  readonly table: TTable;
}

/** Function that turns a source entity into the value written to the target. */
export type SyncTransform<
  TSourceTable extends AnyStoreTable,
  TTargetTable extends AnyStoreTable,
> = (
  entity: EntityOf<TSourceTable>,
  ctx: TrailContext
) => Promise<UpsertOf<TTargetTable>> | UpsertOf<TTargetTable>;

/** Options for `sync`: the source, the target and an optional transform. */
export interface SyncOptions<
  TSourceTable extends AnyStoreTable,
  TTargetTable extends AnyStoreTable,
  TSourceConnection extends SourceConnection<TSourceTable>,
  TTargetConnection extends TargetConnection<TTargetTable>,
> {
  readonly description?: string;
  readonly from: SyncEndpoint<TSourceTable, TSourceConnection>;
  readonly id?: string;
  readonly on?: readonly (AnySignal | string)[];
  /**
   * Permit requirement declared on the produced trail. Factory trails
   * carry authored defaults like any hand-written trail.
   */
  readonly permit?: PermitRequirement;
  readonly to: SyncEndpoint<TTargetTable, TTargetConnection>;
  readonly transform?: SyncTransform<TSourceTable, TTargetTable>;
}

const resolveSourceAccessor = <
  TTable extends AnyStoreTable,
  TConnection extends SourceConnection<TTable>,
>(
  endpoint: SyncEndpoint<TTable, TConnection>,
  ctx: TrailContext
): ReadOnlyStoreTableAccessor<TTable> => {
  const connection = endpoint.resource.from(ctx);
  return connection[
    endpoint.table.name as keyof TConnection
  ] as ReadOnlyStoreTableAccessor<TTable>;
};

const resolveTargetAccessor = <
  TTable extends AnyStoreTable,
  TConnection extends TargetConnection<TTable>,
>(
  endpoint: SyncEndpoint<TTable, TConnection>,
  ctx: TrailContext
): StoreAccessor<TTable> => {
  const connection = endpoint.resource.from(ctx);
  return connection[
    endpoint.table.name as keyof TConnection
  ] as StoreAccessor<TTable>;
};

const sourceMissingError = <TTable extends AnyStoreTable>(
  table: TTable,
  id: StoreIdentifierOf<TTable>
): NotFoundError =>
  new NotFoundError(
    `Store table "${table.name}" could not find source entity "${String(id)}"`
  );

const identityInputSchema = <TTable extends AnyStoreTable>(
  table: TTable
): z.ZodType<IdentityInputOf<TTable>> =>
  table.schema.pick({
    [table.identity]: true,
  } as never) as unknown as z.ZodType<IdentityInputOf<TTable>>;

const deriveExamples = <
  TSourceTable extends AnyStoreTable,
  TTargetTable extends AnyStoreTable,
>(
  sourceTable: TSourceTable,
  targetTable: TTargetTable,
  transform: SyncTransform<TSourceTable, TTargetTable> | undefined
):
  | readonly TrailExample<
      IdentityInputOf<TSourceTable>,
      EntityOf<TTargetTable>
    >[]
  | undefined => {
  const targetById = new Map<
    StoreIdentifierOf<TTargetTable>,
    EntityOf<TTargetTable>
  >();
  for (const fixture of targetTable.fixtures) {
    const id = fixture[targetTable.identity as keyof typeof fixture] as
      | StoreIdentifierOf<TTargetTable>
      | undefined;
    if (id !== undefined) {
      targetById.set(id, fixture as EntityOf<TTargetTable>);
    }
  }

  const examples = sourceTable.fixtures.flatMap((fixture) => {
    const id = fixture[sourceTable.identity as keyof typeof fixture] as
      | StoreIdentifierOf<TSourceTable>
      | undefined;
    if (id === undefined) {
      return [];
    }

    const targetFixture =
      targetById.get(id as unknown as StoreIdentifierOf<TTargetTable>) ??
      (transform === undefined && targetTable.schema.safeParse(fixture).success
        ? (fixture as EntityOf<TTargetTable>)
        : undefined);

    if (targetFixture === undefined) {
      return [];
    }

    return [
      {
        expected: targetFixture,
        input: { [sourceTable.identity]: id } as IdentityInputOf<TSourceTable>,
        name: `Sync ${targetTable.name} ${String(id)}`,
      },
    ];
  });

  return examples.length === 0 ? undefined : Object.freeze(examples);
};

/**
 * Keep what an untransformed entity copies from the source row.
 *
 * A field the source lacks is left to the target, which keeps its stored value
 * or applies its default. The source's version counts writes to the source
 * row, so it is not the version the caller expects of the target.
 */
const copiedFields = <TTable extends AnyStoreTable>(
  target: TTable,
  source: object,
  entity: Record<string, unknown>
): UpsertOf<TTable> =>
  Object.fromEntries(
    Object.entries(entity).filter(
      ([field]) =>
        Object.hasOwn(source, field) &&
        !(target.versioned && field === versionFieldName)
    )
  ) as UpsertOf<TTable>;

/**
 * Produce one trail that reads one source entity and writes the transformed
 * result into a target store resource.
 */
export const sync = <
  TSourceTable extends AnyStoreTable,
  TTargetTable extends AnyStoreTable,
  TSourceConnection extends SourceConnection<TSourceTable>,
  TTargetConnection extends TargetConnection<TTargetTable>,
>(
  options: SyncOptions<
    TSourceTable,
    TTargetTable,
    TSourceConnection,
    TTargetConnection
  >
): Trail<IdentityInputOf<TSourceTable>, EntityOf<TTargetTable>> => {
  assertCurrentEntityOption(options.from, 'sync() from options');
  assertCurrentEntityOption(options.to, 'sync() to options');
  const id = options.id ?? `${options.to.table.name}.sync`;
  const sourceEntity =
    options.from.entity ?? createTableEntity(options.from.table);
  const targetEntity = options.to.entity ?? createTableEntity(options.to.table);

  return trail(id, {
    description:
      options.description ??
      `Sync one "${options.from.table.name}" entity into "${options.to.table.name}".`,
    entities: [sourceEntity, targetEntity],
    examples: deriveExamples(
      options.from.table,
      options.to.table,
      options.transform
    ) as
      | readonly TrailExample<
          IdentityInputOf<TSourceTable>,
          EntityOf<TTargetTable>
        >[]
      | undefined,
    // oxlint-disable-next-line max-statements -- sync implementation reads more clearly as one try/catch with schema validation, transform, and accessor call inline
    implementation: async (input, ctx) => {
      try {
        const identifier = input[
          options.from.table.identity as keyof typeof input
        ] as StoreIdentifierOf<TSourceTable>;
        const sourceRecord = await resolveSourceAccessor(options.from, ctx).get(
          identifier
        );

        if (sourceRecord === null) {
          return Result.err(sourceMissingError(options.from.table, identifier));
        }

        // No-transform path: the source entity is upserted directly into
        // the target table. The generic signature does not require the two
        // tables to be structurally compatible, so validate `next` against
        // the target table's fixture schema at runtime. This catches
        // accidentally omitted transforms before the underlying store sees
        // a mismatched payload.
        const next =
          options.transform === undefined
            ? options.to.table.fixtureSchema.safeParse(sourceRecord)
            : undefined;

        if (next !== undefined && !next.success) {
          return Result.err(
            new InternalError(
              `${id} produced an invalid target entity: ${next.error.message}`
            )
          );
        }

        const payload =
          options.transform === undefined
            ? copiedFields(
                options.to.table,
                sourceRecord,
                next?.data as Record<string, unknown>
              )
            : await options.transform(sourceRecord, ctx);

        const synced = await resolveTargetAccessor(options.to, ctx).upsert(
          payload
        );
        return Result.ok(synced);
      } catch (error) {
        return Result.err(mapStoreTrailError(id, error));
      }
    },
    input: identityInputSchema(options.from.table),
    intent: 'write',
    on: options.on,
    output: options.to.table.schema as unknown as z.ZodType<
      EntityOf<TTargetTable>
    >,
    pattern: 'sync',
    ...(options.permit === undefined ? {} : { permit: options.permit }),
    resources: [options.from.resource, options.to.resource],
  });
};
