import { z } from 'zod';

import { DETOUR_MAX_ATTEMPTS_CAP } from '../detours.js';
import type { AnyEntity } from '../entity.js';
import {
  ConflictError,
  DerivationError,
  InternalError,
  isTrailsError,
  NotFoundError,
  ValidationError,
} from '../errors.js';
import type { TrailsError } from '../errors.js';
import { stripDefaultsFromShape } from '../zod-wrappers.js';
import type { AnyResource } from '../resource.js';
import { Result } from '../result.js';
import type { StoreAccessorProtocol } from '../store/accessor-protocol.js';
import { trail } from '../trail.js';
import type { Trail, TrailExample, TrailSpec } from '../trail.js';
import type { Detour, Implementation, TrailContext } from '../types.js';

/**
 * CRUD-shaped operations the base trail derivation helper understands.
 */
export type DeriveTrailOperation =
  | 'create'
  | 'read'
  | 'update'
  | 'delete'
  | 'list';

type EntityInput<TEntity extends AnyEntity> = z.input<TEntity>;
type EntityOutput<TEntity extends AnyEntity> = z.output<TEntity>;
type EntityFieldKey<TEntity extends AnyEntity> = Extract<
  keyof EntityOutput<TEntity>,
  string
>;
type IdentityKey<TEntity extends AnyEntity> = Extract<
  TEntity['identity'],
  keyof EntityInput<TEntity> & string
>;

type GeneratedKey<
  TEntity extends AnyEntity,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined,
> = TGenerated extends readonly EntityFieldKey<TEntity>[]
  ? TGenerated[number]
  : never;

type CreateInputOf<
  TEntity extends AnyEntity,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined,
> = Omit<
  EntityInput<TEntity>,
  Extract<GeneratedKey<TEntity, TGenerated>, keyof EntityInput<TEntity>>
>;

type ReadInputOf<TEntity extends AnyEntity> = Pick<
  EntityInput<TEntity>,
  IdentityKey<TEntity>
>;

type UpdateInputOf<
  TEntity extends AnyEntity,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined,
> = ReadInputOf<TEntity> &
  Partial<Omit<CreateInputOf<TEntity, TGenerated>, IdentityKey<TEntity>>>;

type ListInputOf<TEntity extends AnyEntity> = Partial<EntityInput<TEntity>>;

/**
 * Input shape derived for one operation against one entity.
 */
export type DeriveTrailInput<
  TEntity extends AnyEntity,
  TOperation extends DeriveTrailOperation,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined =
    | readonly EntityFieldKey<TEntity>[]
    | undefined,
> = TOperation extends 'create'
  ? CreateInputOf<TEntity, TGenerated>
  : TOperation extends 'read' | 'delete'
    ? ReadInputOf<TEntity>
    : TOperation extends 'update'
      ? UpdateInputOf<TEntity, TGenerated>
      : ListInputOf<TEntity>;

/**
 * What a derived `delete` answers. `deleted` is false when no record had the
 * given identity, which is not an error.
 */
export interface DeriveTrailDeleteOutput {
  readonly deleted: boolean;
}

/**
 * Output shape derived for one operation against one entity.
 */
export type DeriveTrailOutput<
  TEntity extends AnyEntity,
  TOperation extends DeriveTrailOperation,
> = TOperation extends 'delete'
  ? DeriveTrailDeleteOutput
  : TOperation extends 'list'
    ? EntityOutput<TEntity>[]
    : EntityOutput<TEntity>;

/**
 * Extra authored data accepted by `deriveTrail()` in addition to the
 * operation-derived contract pieces.
 *
 * `implementation` is optional for single-resource calls: when omitted, the helper
 * synthesizes a default implementation that delegates to the resource's accessor via
 * the structural {@link StoreAccessorProtocol}. When multiple resources are
 * declared, an explicit `implementation` is required.
 */
export interface DeriveTrailSpec<
  TEntity extends AnyEntity,
  TOperation extends DeriveTrailOperation,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined =
    | readonly EntityFieldKey<TEntity>[]
    | undefined,
> extends Omit<
  TrailSpec<
    DeriveTrailInput<TEntity, TOperation, TGenerated>,
    DeriveTrailOutput<TEntity, TOperation>
  >,
  | 'implementation'
  | 'entities'
  | 'examples'
  | 'input'
  | 'intent'
  | 'output'
  | 'resources'
> {
  /**
   * Implementation of the trail. Optional for single-resource calls: when
   * omitted, the helper derives a default implementation from the resource accessor
   * for standard CRUD operations.
   */
  readonly implementation?: Implementation<
    DeriveTrailInput<TEntity, TOperation, TGenerated>,
    DeriveTrailOutput<TEntity, TOperation>
  >;
  /**
   * Server-managed fields that should not be writable through derived create
   * and update inputs.
   */
  readonly generated?: TGenerated;
  /**
   * Resource dependency declared on the derived trail. Pass a single
   * resource for default-implementation synthesis, or an array for multi-resource
   * trails that must provide an explicit `implementation`.
   */
  readonly resource: AnyResource | readonly AnyResource[];
}

const operationIntent = {
  create: 'write',
  delete: 'destroy',
  list: 'read',
  read: 'read',
  update: 'write',
} as const;

const describeDeriveTrailResourceDeclaration = (
  resourceCount: number
): string =>
  resourceCount === 0
    ? 'no resources are declared'
    : 'multiple resources are declared';

const titleCase = (value: string): string =>
  value.length === 0 ? value : value.slice(0, 1).toUpperCase() + value.slice(1);

const uniqueStrings = (
  values: readonly string[] | undefined
): readonly string[] =>
  Object.freeze([...(values === undefined ? [] : new Set(values))]);

const buildFieldMask = (fields: readonly string[]): Record<string, true> =>
  Object.fromEntries(fields.map((field) => [field, true] as const)) as Record<
    string,
    true
  >;

type AnyObjectSchema = z.ZodObject<Record<string, z.ZodType>>;

const asObjectSchema = (schema: z.ZodType): AnyObjectSchema =>
  schema as unknown as AnyObjectSchema;

const unsupportedOperation = (operation: never): never => {
  throw new DerivationError(
    `Unsupported deriveTrail() operation: ${String(operation)}`
  );
};

const omitFields = (
  schema: z.ZodType,
  fields: readonly string[]
): AnyObjectSchema => {
  const objectSchema = asObjectSchema(schema);

  return fields.length === 0
    ? objectSchema
    : (objectSchema.omit(buildFieldMask(fields)) as unknown as AnyObjectSchema);
};

const pickFields = (
  schema: z.ZodType,
  fields: readonly string[]
): AnyObjectSchema =>
  asObjectSchema(schema).pick(
    buildFieldMask(fields)
  ) as unknown as AnyObjectSchema;

const toPartialSchema = (schema: z.ZodType): AnyObjectSchema =>
  asObjectSchema(schema)
    .extend(stripDefaultsFromShape(schema))
    .partial() as unknown as AnyObjectSchema;

const normalizeResources = (
  resource: AnyResource | readonly AnyResource[]
): readonly AnyResource[] =>
  Object.freeze(Array.isArray(resource) ? [...resource] : [resource]);

const identityInputSchema = <TEntity extends AnyEntity>(
  entity: TEntity
): z.ZodType<ReadInputOf<TEntity>> =>
  pickFields(entity, [entity.identity]) as unknown as z.ZodType<
    ReadInputOf<TEntity>
  >;

const createInputSchema = <
  TEntity extends AnyEntity,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined,
>(
  entity: TEntity,
  generated: readonly string[]
): z.ZodType<CreateInputOf<TEntity, TGenerated>> =>
  omitFields(entity, generated) as unknown as z.ZodType<
    CreateInputOf<TEntity, TGenerated>
  >;

const updateInputSchema = <
  TEntity extends AnyEntity,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined,
>(
  entity: TEntity,
  generated: readonly string[]
): z.ZodType<UpdateInputOf<TEntity, TGenerated>> => {
  const mutableSchema = omitFields(entity, [...generated, entity.identity]);
  const identitySchema = asObjectSchema(identityInputSchema(entity));

  return identitySchema.extend(
    toPartialSchema(mutableSchema).shape
  ) as unknown as z.ZodType<UpdateInputOf<TEntity, TGenerated>>;
};

const listInputSchema = <TEntity extends AnyEntity>(
  entity: TEntity
): z.ZodType<ListInputOf<TEntity>> =>
  toPartialSchema(entity) as unknown as z.ZodType<ListInputOf<TEntity>>;

const deriveInputSchema = <
  TEntity extends AnyEntity,
  TOperation extends DeriveTrailOperation,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined,
>(
  entity: TEntity,
  operation: TOperation,
  generated: readonly string[]
): z.ZodType<DeriveTrailInput<TEntity, TOperation, TGenerated>> => {
  switch (operation) {
    case 'create': {
      return createInputSchema<TEntity, TGenerated>(
        entity,
        generated
      ) as z.ZodType<DeriveTrailInput<TEntity, TOperation, TGenerated>>;
    }
    case 'read':
    case 'delete': {
      return identityInputSchema(entity) as z.ZodType<
        DeriveTrailInput<TEntity, TOperation, TGenerated>
      >;
    }
    case 'update': {
      return updateInputSchema<TEntity, TGenerated>(
        entity,
        generated
      ) as z.ZodType<DeriveTrailInput<TEntity, TOperation, TGenerated>>;
    }
    case 'list': {
      return listInputSchema(entity) as z.ZodType<
        DeriveTrailInput<TEntity, TOperation, TGenerated>
      >;
    }
    default: {
      return unsupportedOperation(operation);
    }
  }
};

const deleteOutputSchema = z.object({
  deleted: z.boolean().describe('False when no record had this identity'),
});

const deriveOutputSchema = <
  TEntity extends AnyEntity,
  TOperation extends DeriveTrailOperation,
>(
  entity: TEntity,
  operation: TOperation
): z.ZodType<DeriveTrailOutput<TEntity, TOperation>> => {
  switch (operation) {
    case 'delete': {
      return deleteOutputSchema as unknown as z.ZodType<
        DeriveTrailOutput<TEntity, TOperation>
      >;
    }
    case 'list': {
      return entity.array() as unknown as z.ZodType<
        DeriveTrailOutput<TEntity, TOperation>
      >;
    }
    case 'create':
    case 'read':
    case 'update': {
      return entity as unknown as z.ZodType<
        DeriveTrailOutput<TEntity, TOperation>
      >;
    }
    default: {
      return unsupportedOperation(operation);
    }
  }
};

type ExampleRecord = Readonly<Record<string, unknown>>;

const pickValueFields = (
  example: ExampleRecord,
  fields: readonly string[]
): Record<string, unknown> =>
  Object.fromEntries(
    fields.flatMap((field) =>
      Object.hasOwn(example, field) ? [[field, example[field]]] : []
    )
  );

const omitValueFields = (
  example: ExampleRecord,
  fields: readonly string[]
): Record<string, unknown> => {
  const omitted = new Set(fields);

  return Object.fromEntries(
    Object.entries(example).filter(([field]) => !omitted.has(field))
  );
};

const formatExampleName = (
  entity: AnyEntity,
  operation: DeriveTrailOperation,
  example: ExampleRecord,
  index: number
): string => {
  const identifier = example[entity.identity];
  const suffix =
    identifier === undefined ? String(index + 1) : String(identifier);
  return `${titleCase(operation)} ${entity.name} ${suffix}`;
};

const identityCandidates = (identity: unknown): readonly unknown[] => {
  if (typeof identity === 'number') {
    return [1, 10, 100, 1000].map((step) => identity + step);
  }
  if (typeof identity !== 'string') {
    return [];
  }
  // A format with a fixed length, such as a UUID, only allows the second form.
  return [
    `${identity}-new`,
    ...[...'0123456789abcdefghijklmnopqrstuvwxyz'].map(
      (last) => `${identity.slice(0, -1)}${last}`
    ),
  ];
};

/**
 * An identity that the entity accepts as written and that is not in `used`.
 * The mock already holds the fixtures, so creating one of them again would
 * fail. A schema that rewrites the identity would store a different one.
 */
const unusedIdentity = (
  entity: AnyEntity,
  identity: unknown,
  used: ReadonlySet<unknown>
): unknown => {
  const schema = asObjectSchema(entity).shape[entity.identity];
  return identityCandidates(identity).find((candidate) => {
    const parsed = schema?.safeParse(candidate);
    return (
      !used.has(candidate) &&
      parsed?.success === true &&
      parsed.data === candidate
    );
  });
};

/**
 * Leave out the fields the store sets, because a write gives them new values.
 */
const expectWritten = (
  entity: AnyEntity,
  operation: 'create' | 'update',
  record: ExampleRecord,
  generated: readonly string[]
): Pick<TrailExample<unknown, unknown>, 'expected' | 'expectedMatch'> => {
  const storeSet = generated.filter(
    (field) => operation === 'create' || field !== entity.identity
  );
  return storeSet.length === 0
    ? { expected: record }
    : { expectedMatch: omitValueFields(record, storeSet) };
};

/**
 * A fixture may omit the fields the store sets, and the store, not the fixture,
 * decides the version. Compare the whole record only when the fixture knows it.
 */
const expectStored = (
  entity: AnyEntity,
  fixtures: readonly ExampleRecord[],
  generated: readonly string[]
): {
  readonly exact: boolean;
  readonly records: readonly ExampleRecord[];
} => {
  const managed = generated.filter((field) => field !== entity.identity);
  const exact =
    !managed.includes('version') &&
    fixtures.every((fixture) =>
      managed.every((field) => Object.hasOwn(fixture, field))
    );
  return {
    exact,
    records: exact
      ? fixtures
      : fixtures.map((fixture) => omitValueFields(fixture, managed)),
  };
};

const deriveCreateExample = (
  entity: AnyEntity,
  fixture: ExampleRecord,
  index: number,
  generated: readonly string[],
  used: Set<unknown>
): TrailExample<unknown, unknown> | undefined => {
  let record = fixture;
  if (!generated.includes(entity.identity)) {
    const identity = unusedIdentity(entity, fixture[entity.identity], used);
    if (identity === undefined) {
      return undefined;
    }
    used.add(identity);
    record = { ...fixture, [entity.identity]: identity };
  }
  return {
    ...expectWritten(entity, 'create', record, generated),
    input: omitValueFields(record, generated),
    name: formatExampleName(entity, 'create', record, index),
  };
};

/** Derive a single trail example from an entity fixture. */
const deriveExample = (
  entity: AnyEntity,
  operation: Exclude<DeriveTrailOperation, 'list'>,
  example: ExampleRecord,
  index: number,
  generated: readonly string[],
  used: Set<unknown>
): TrailExample<unknown, unknown> | undefined => {
  const name = formatExampleName(entity, operation, example, index);
  const identity = pickValueFields(example, [entity.identity]);

  switch (operation) {
    case 'create': {
      return deriveCreateExample(entity, example, index, generated, used);
    }
    case 'read': {
      const { exact, records } = expectStored(entity, [example], generated);
      const [record] = records;
      return {
        ...(exact ? { expected: record } : { expectedMatch: record }),
        input: identity,
        name,
      };
    }
    case 'update': {
      return {
        ...expectWritten(entity, 'update', example, generated),
        input: {
          ...omitValueFields(example, [...generated, entity.identity]),
          ...identity,
        },
        name,
      };
    }
    case 'delete': {
      return {
        expected: { deleted: true },
        input: identity,
        name,
      };
    }
    default: {
      return unsupportedOperation(operation);
    }
  }
};

const deriveExamples = (
  entity: AnyEntity,
  operation: DeriveTrailOperation,
  generated: readonly string[]
): readonly TrailExample<unknown, unknown>[] | undefined => {
  if (entity.examples === undefined || entity.examples.length === 0) {
    return undefined;
  }
  const fixtures = entity.examples as readonly ExampleRecord[];

  // One example holds every fixture, because an empty input lists the whole
  // seeded mock.
  if (operation === 'list') {
    const { exact, records } = expectStored(entity, fixtures, generated);
    return Object.freeze([
      {
        ...(exact ? { expected: records } : { expectedMatch: records }),
        input: {},
        name: `${entity.name} list example`,
      },
    ]);
  }

  const used = new Set(fixtures.map((fixture) => fixture[entity.identity]));
  const examples = fixtures
    .map((example, index) =>
      deriveExample(entity, operation, example, index, generated, used)
    )
    .filter((example) => example !== undefined);
  return examples.length === 0 ? undefined : Object.freeze(examples);
};

// ---------------------------------------------------------------------------
// Default-implementation synthesis
// ---------------------------------------------------------------------------

type GenericAccessor = StoreAccessorProtocol<
  unknown,
  unknown,
  unknown,
  unknown
>;

const wrapUnexpected = (
  entityName: string,
  operation: DeriveTrailOperation,
  error: unknown
): Error => {
  if (isTrailsError(error)) {
    return error;
  }
  const cause = error instanceof Error ? error : new Error(String(error));
  return new InternalError(
    `deriveTrail("${entityName}.${operation}") synthesized implementation failed: ${cause.message}`,
    { cause }
  );
};

const notFoundError = (entityName: string, id: unknown): NotFoundError =>
  new NotFoundError(
    `deriveTrail("${entityName}"): entity "${String(id)}" not found`
  );

const resolveAccessor = (
  entity: AnyEntity,
  operation: DeriveTrailOperation,
  resource: AnyResource,
  ctx: TrailContext
): GenericAccessor | Error => {
  try {
    const connection = resource.from(ctx) as
      | Readonly<Record<string, GenericAccessor>>
      | undefined;
    if (connection === undefined || connection === null) {
      return new InternalError(
        `deriveTrail("${entity.name}.${operation}"): resource "${resource.id}" produced no connection`
      );
    }
    const accessor = connection[entity.name];
    if (accessor === undefined) {
      return new InternalError(
        `deriveTrail("${entity.name}.${operation}"): resource "${resource.id}" does not expose an accessor for "${entity.name}"`
      );
    }
    return accessor;
  } catch (error) {
    return wrapUnexpected(entity.name, operation, error);
  }
};

const extractIdentity = (entity: AnyEntity, input: unknown): unknown => {
  const record = input as Record<string, unknown>;
  return record[entity.identity];
};

const callRead = async (
  entity: AnyEntity,
  accessor: GenericAccessor,
  input: unknown
): Promise<Result<unknown, Error>> => {
  if (typeof accessor.get !== 'function') {
    return Result.err(
      new InternalError(
        `deriveTrail("${entity.name}.read"): accessor is missing a \`get\` method`
      )
    );
  }
  try {
    const id = extractIdentity(entity, input);
    const foundEntity = await accessor.get(id);
    if (foundEntity === null || foundEntity === undefined) {
      return Result.err(notFoundError(entity.name, id));
    }
    return Result.ok(foundEntity);
  } catch (error) {
    return Result.err(wrapUnexpected(entity.name, 'read', error));
  }
};

const callCreate = async (
  entity: AnyEntity,
  accessor: GenericAccessor,
  input: unknown,
  ctx: TrailContext
): Promise<Result<unknown, Error>> => {
  try {
    if (typeof accessor.insert === 'function') {
      const created = await accessor.insert(input);
      return Result.ok(created);
    }

    // Fallback: tabular contract allows `upsert` when `insert` is absent.
    // The warden flags this at build time via a pattern rule (trl-251).
    if (typeof accessor.upsert !== 'function') {
      return Result.err(
        new InternalError(
          `deriveTrail("${entity.name}.create"): accessor is missing both \`insert\` and \`upsert\``
        )
      );
    }
    ctx.logger?.debug(
      `deriveTrail("${entity.name}.create"): accessor has no \`insert\`; falling back to \`upsert\``
    );
    const created = await accessor.upsert(input);
    return Result.ok(created);
  } catch (error) {
    return Result.err(wrapUnexpected(entity.name, 'create', error));
  }
};

/**
 * Strip framework-managed generated fields from a merged payload so that
 * the update-via-upsert fallback doesn't carry stale managed values.
 *
 * Only strips fields that appear in the `generated` array — user-defined
 * fields with the same name (e.g. an API `version` string) are preserved.
 */
const stripGeneratedFields = (
  payload: Record<string, unknown>,
  generated: readonly string[],
  identity: string
): Record<string, unknown> => {
  if (generated.length === 0) {
    return payload;
  }
  const managedKeys = new Set(generated);
  return Object.fromEntries(
    Object.entries(payload).filter(
      ([key]) => key === identity || !managedKeys.has(key)
    )
  );
};

/** The version a store manages for this row, when the table is versioned. */
const managedVersion = (
  current: unknown,
  generated: readonly string[]
): Record<string, unknown> => {
  const { version } = current as Record<string, unknown>;
  return generated.includes('version') && version !== undefined
    ? { version }
    : {};
};

/**
 * Fallback for accessors that lack a native `update`: read the current
 * entity, merge the patch, then `upsert`.
 *
 * The caller sent no version, so a concurrent write is not their conflict. But
 * this writes the whole row, and must not put back old values or a deleted row.
 * On a versioned table it therefore expects the version it read. When another
 * write got there first, the detour from {@link deriveUpdateDetours} starts over.
 */
const updateViaReadAndUpsert = async (
  entity: AnyEntity,
  accessor: GenericAccessor,
  id: unknown,
  patch: Record<string, unknown>,
  generated: readonly string[]
): Promise<Result<unknown, Error>> => {
  if (typeof accessor.get !== 'function') {
    return Result.err(
      new InternalError(
        `deriveTrail("${entity.name}.update"): accessor is missing both \`update\` and \`get\``
      )
    );
  }
  if (typeof accessor.upsert !== 'function') {
    return Result.err(
      new InternalError(
        `deriveTrail("${entity.name}.update"): accessor is missing both \`update\` and \`upsert\``
      )
    );
  }
  if (Object.values(patch).every((value) => value === undefined)) {
    return Result.err(
      new ValidationError(
        `deriveTrail("${entity.name}.update") requires at least one field to set`
      )
    );
  }
  const current = await accessor.get(id);
  if (current === null || current === undefined) {
    return Result.err(notFoundError(entity.name, id));
  }
  const merged = stripGeneratedFields(
    { ...(current as Record<string, unknown>), ...patch },
    generated,
    entity.identity
  );
  return Result.ok(
    await accessor.upsert({ ...merged, ...managedVersion(current, generated) })
  );
};

const callUpdate = async (
  entity: AnyEntity,
  accessor: GenericAccessor,
  input: unknown,
  generated: readonly string[]
): Promise<Result<unknown, Error>> => {
  const id = extractIdentity(entity, input);
  const patch = Object.fromEntries(
    Object.entries(input as Record<string, unknown>).filter(
      ([field]) => field !== entity.identity
    )
  );

  try {
    if (typeof accessor.update === 'function') {
      const updated = await accessor.update(id, patch);
      if (updated === null || updated === undefined) {
        return Result.err(notFoundError(entity.name, id));
      }
      return Result.ok(updated);
    }
    return await updateViaReadAndUpsert(entity, accessor, id, patch, generated);
  } catch (error) {
    return Result.err(wrapUnexpected(entity.name, 'update', error));
  }
};

const callDelete = async (
  entity: AnyEntity,
  accessor: GenericAccessor,
  input: unknown
): Promise<Result<DeriveTrailDeleteOutput, Error>> => {
  if (typeof accessor.remove !== 'function') {
    return Result.err(
      new InternalError(
        `deriveTrail("${entity.name}.delete"): accessor is missing a \`remove\` method`
      )
    );
  }
  try {
    const id = extractIdentity(entity, input);
    // An absent record is not an error, as the accessor documents.
    const { deleted } = await accessor.remove(id);
    return Result.ok({ deleted });
  } catch (error) {
    return Result.err(wrapUnexpected(entity.name, 'delete', error));
  }
};

/**
 * Default `list` synthesis passes the entire input as the filter bag. The
 * derived input type is `Partial<EntityInput>` which matches the accessor's
 * filter shape field-for-field. Pagination controls are not derived — callers
 * that need pagination must provide an explicit implementation.
 */
const callList = async (
  entity: AnyEntity,
  accessor: GenericAccessor,
  input: unknown
): Promise<Result<unknown[], Error>> => {
  if (typeof accessor.list !== 'function') {
    return Result.err(
      new InternalError(
        `deriveTrail("${entity.name}.list"): accessor is missing a \`list\` method`
      )
    );
  }
  try {
    const listed = await accessor.list(input);
    return Result.ok([...listed]);
  } catch (error) {
    return Result.err(wrapUnexpected(entity.name, 'list', error));
  }
};

const synthesizeDefaultImplementation = <
  TEntity extends AnyEntity,
  TOperation extends DeriveTrailOperation,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined,
>(
  entity: TEntity,
  operation: TOperation,
  resource: AnyResource,
  generated: readonly string[]
): Implementation<
  DeriveTrailInput<TEntity, TOperation, TGenerated>,
  DeriveTrailOutput<TEntity, TOperation>
> => {
  const impl: Implementation<unknown, unknown> = (input, ctx) => {
    const accessor = resolveAccessor(entity, operation, resource, ctx);
    if (accessor instanceof Error) {
      return Promise.resolve(Result.err(accessor));
    }
    switch (operation) {
      case 'create': {
        return callCreate(entity, accessor, input, ctx);
      }
      case 'read': {
        return callRead(entity, accessor, input);
      }
      case 'update': {
        return callUpdate(entity, accessor, input, generated);
      }
      case 'delete': {
        return callDelete(entity, accessor, input);
      }
      case 'list': {
        return callList(entity, accessor, input);
      }
      default: {
        return unsupportedOperation(operation);
      }
    }
  };

  return impl as Implementation<
    DeriveTrailInput<TEntity, TOperation, TGenerated>,
    DeriveTrailOutput<TEntity, TOperation>
  >;
};

/**
 * Recovery for a derived `update` on a versioned entity: read the row again and
 * apply the patch to it, because the caller did not ask for a version.
 */
const deriveUpdateDetours = <I, O>(
  implementation: Implementation<I, O>
): readonly Detour<I, O, TrailsError>[] => [
  {
    maxAttempts: DETOUR_MAX_ATTEMPTS_CAP,
    on: ConflictError,
    recover: async ({ input }, ctx) =>
      (await implementation(input, ctx)) as Result<O, TrailsError>,
  },
];

/**
 * Mechanically derive one CRUD-shaped trail from a entity declaration.
 *
 * When `spec.implementation` is omitted and the call declares a single resource, the
 * helper derives a default implementation that dispatches to the resource accessor
 * through the structural {@link StoreAccessorProtocol}. Multi-resource calls
 * must supply an explicit implementation and are rejected with {@link DerivationError}
 * at construction time when they do not.
 */
export const deriveTrail = <
  TEntity extends AnyEntity,
  TOperation extends DeriveTrailOperation,
  TGenerated extends readonly EntityFieldKey<TEntity>[] | undefined =
    | readonly EntityFieldKey<TEntity>[]
    | undefined,
>(
  entity: TEntity,
  operation: TOperation,
  spec: DeriveTrailSpec<TEntity, TOperation, TGenerated>
): Trail<
  DeriveTrailInput<TEntity, TOperation, TGenerated>,
  DeriveTrailOutput<TEntity, TOperation>
> => {
  const resources = normalizeResources(spec.resource);
  const generated = uniqueStrings(
    spec.generated as readonly string[] | undefined
  );

  let implementation: Implementation<
    DeriveTrailInput<TEntity, TOperation, TGenerated>,
    DeriveTrailOutput<TEntity, TOperation>
  >;
  let recovery: readonly Detour<
    DeriveTrailInput<TEntity, TOperation, TGenerated>,
    DeriveTrailOutput<TEntity, TOperation>,
    TrailsError
  >[] = [];
  if (typeof spec.implementation === 'function') {
    ({ implementation } = spec);
  } else if (resources.length === 1) {
    implementation = synthesizeDefaultImplementation<
      TEntity,
      TOperation,
      TGenerated
    >(entity, operation, resources[0] as AnyResource, generated);
    if (operation === 'update' && generated.includes('version')) {
      recovery = deriveUpdateDetours(implementation);
    }
  } else {
    throw new DerivationError(
      `deriveTrail("${entity.name}.${operation}") requires an explicit \`implementation\` when ${describeDeriveTrailResourceDeclaration(resources.length)} — default synthesis is single-resource only`
    );
  }
  const {
    implementation: _implementation,
    resource: _resource,
    generated: _generated,
    ...trailSpec
  } = spec;
  const derivedSpec = {
    ...trailSpec,
    // Authored detours come first, so they win over the derived one.
    detours: [...(spec.detours ?? []), ...recovery],
    entities: [entity],
    examples: deriveExamples(entity, operation, generated),
    implementation,
    input: deriveInputSchema<TEntity, TOperation, TGenerated>(
      entity,
      operation,
      generated
    ),
    intent: operationIntent[operation],
    output: deriveOutputSchema(entity, operation),
    resources,
  } as unknown as TrailSpec<
    DeriveTrailInput<TEntity, TOperation, TGenerated>,
    DeriveTrailOutput<TEntity, TOperation>
  >;

  return trail(`${entity.name}.${operation}`, derivedSpec) as unknown as Trail<
    DeriveTrailInput<TEntity, TOperation, TGenerated>,
    DeriveTrailOutput<TEntity, TOperation>
  >;
};
