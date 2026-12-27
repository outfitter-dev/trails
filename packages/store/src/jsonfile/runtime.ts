import {
  chmod,
  lstat,
  mkdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, resolve as resolvePath } from 'node:path';
import {
  ConflictError,
  createObserveLogger,
  InternalError,
  normalizeObserve,
  Result,
  resource,
} from '@ontrails/core';
import type { TrailContext } from '@ontrails/core';
import type { z } from 'zod';
import type {
  AnyStoreDefinition,
  AnyStoreTable,
  EntityOf,
  FiltersOf,
  FixtureInputOf,
  StoreAccessor,
  StoreIdentifierOf,
  StoreListOptions,
  UpsertOf,
} from '../types.js';
import { bindStoreDefinition, reviveStoredDates } from '../adapter-support.js';
import { versionFieldName } from '../store.js';

import type {
  JsonFileConnection,
  JsonFileStoreOptions,
  JsonFileStoreResource,
} from './types.js';

// ---------------------------------------------------------------------------
// Mutex — single-process in-memory lock
// ---------------------------------------------------------------------------

/* eslint-disable promise/avoid-new -- Mutex requires manual promise control */
const createMutexAcquire =
  (state: { locked: boolean }, queue: (() => void)[]): (() => Promise<void>) =>
  () => {
    if (!state.locked) {
      state.locked = true;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      queue.push(resolve);
    });
  };
/* eslint-enable promise/avoid-new */

const createMutexRelease =
  (state: { locked: boolean }, queue: (() => void)[]): (() => void) =>
  () => {
    const next = queue.shift();
    if (next) {
      next();
    } else {
      state.locked = false;
    }
  };

interface MutexHandle {
  readonly acquire: () => Promise<void>;
  readonly release: () => void;
}

const createMutex = (): MutexHandle => {
  const state = { locked: false };
  const queue: (() => void)[] = [];
  return {
    acquire: createMutexAcquire(state, queue),
    release: createMutexRelease(state, queue),
  };
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const defaultResourceId = 'store';

const defaultGenerateIdentity = (): string => Bun.randomUUIDv7();

const jsonFilePath = (dir: string, tableName: string): string =>
  resolvePath(dir, `${tableName}.json`);

const matchesFilters = (
  entity: Record<string, unknown>,
  filters: Record<string, unknown>
): boolean => {
  for (const [key, value] of Object.entries(filters)) {
    const stored = entity[key];
    const matches =
      stored instanceof Date && value instanceof Date
        ? stored.getTime() === value.getTime()
        : stored === value;
    if (!matches) {
      return false;
    }
  }
  return true;
};

const applyPagination = <T>(
  items: readonly T[],
  options?: StoreListOptions
): readonly T[] => {
  if (options === undefined) {
    return items;
  }
  const offset = options.offset ?? 0;
  const limit = options.limit ?? items.length;
  return items.slice(offset, offset + limit);
};

// ---------------------------------------------------------------------------
// Generated field helpers (defined before use, module-level)
// ---------------------------------------------------------------------------

const assignIdentity = (
  payload: Record<string, unknown>,
  identityField: string,
  generate: () => string
): void => {
  if (payload[identityField] === undefined) {
    payload[identityField] = generate();
  }
};

const assignTimestamp = (
  payload: Record<string, unknown>,
  generatedFields: ReadonlySet<string>,
  isNew: boolean
): void => {
  if (generatedFields.has('createdAt') && isNew) {
    payload['createdAt'] = new Date().toISOString();
  }
  if (generatedFields.has('updatedAt')) {
    payload['updatedAt'] = new Date().toISOString();
  }
};

const resolveNextVersion = (
  existing: Record<string, unknown> | undefined
): number =>
  existing === undefined ? 1 : (existing[versionFieldName] as number) + 1;

const assignVersion = (
  payload: Record<string, unknown>,
  isVersioned: boolean,
  existing: Record<string, unknown> | undefined
): void => {
  if (!isVersioned) {
    return;
  }
  payload[versionFieldName] = resolveNextVersion(existing);
};

const checkVersionConflict = (
  tableName: string,
  isVersioned: boolean,
  input: Record<string, unknown>,
  existing: Record<string, unknown> | undefined
): void => {
  if (!isVersioned) {
    return;
  }
  const inputVersion = input[versionFieldName] as number | undefined;
  if (inputVersion === undefined) {
    return;
  }
  if (existing === undefined) {
    throw new ConflictError(
      `Version conflict on "${tableName}": expected ${String(inputVersion)}, but no entity with that identity exists`
    );
  }
  const currentVersion = existing[versionFieldName] as number;
  if (inputVersion !== currentVersion) {
    throw new ConflictError(
      `Version conflict on "${tableName}": expected ${String(inputVersion)}, actual ${String(currentVersion)}`
    );
  }
};

const buildUpsertPayload = (
  input: Record<string, unknown>,
  existing: Record<string, unknown> | undefined,
  identityField: string,
  generateIdentity: () => string,
  generatedFields: ReadonlySet<string>,
  isVersioned: boolean
): Record<string, unknown> => {
  const payload = { ...input };
  assignIdentity(payload, identityField, generateIdentity);
  assignTimestamp(payload, generatedFields, existing === undefined);
  assignVersion(
    payload,
    isVersioned,
    existing as Record<string, unknown> | undefined
  );
  return payload;
};

// ---------------------------------------------------------------------------
// Row view: one definition's reading of the shared rows
// ---------------------------------------------------------------------------

/**
 * A row as the file holds it, where a date is a string.
 *
 * The shared rows stay in this form because definitions that share a table may
 * each type a stored date differently.
 */
type SavedRow = Readonly<Record<string, unknown>>;

const toSavedRow = (row: unknown): Record<string, unknown> => {
  // Go through JSON as the file does: a structured clone would keep a date.
  const saved = JSON.stringify(row);
  return JSON.parse(saved) as Record<string, unknown>;
};

/** The key of an identity: the text it is saved as, whatever its type here. */
const savedKey = (identity: unknown): string =>
  String(identity instanceof Date ? identity.toJSON() : identity);

/** Reads shared rows with one definition's schema, once per row. */
interface RowView<TTable extends AnyStoreTable> {
  /** Remember the entity a saved row came from, so it is not read again. */
  readonly keep: (saved: SavedRow, entity: EntityOf<TTable>) => void;
  readonly read: (saved: SavedRow) => EntityOf<TTable>;
}

const createRowView = <TTable extends AnyStoreTable>(
  schema: AnyStoreTable['schema']
): RowView<TTable> => {
  const entities = new WeakMap<SavedRow, EntityOf<TTable>>();
  return {
    keep: (saved, entity) => {
      entities.set(saved, entity);
    },
    read: (saved) => {
      const known = entities.get(saved);
      if (known !== undefined) {
        return known;
      }
      const entity = reviveStoredDates(schema, saved) as EntityOf<TTable>;
      entities.set(saved, entity);
      return entity;
    },
  };
};

// ---------------------------------------------------------------------------
// File I/O helpers
// ---------------------------------------------------------------------------

const loadFromDisk = async (
  path: string,
  identityField: string,
  index: Map<string, SavedRow>
): Promise<void> => {
  const file = Bun.file(path);
  // Connecting must not write, so a missing file waits for the first change.
  if (!(await file.exists())) {
    return;
  }
  const text = await file.text();
  for (const row of JSON.parse(text) as SavedRow[]) {
    index.set(savedKey(row[identityField]), row);
  }
};

const undefinedWhenMissing = (error: unknown): undefined => {
  if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
    return;
  }
  throw error;
};

/** Errors for a writable file whose directory, or mount, refuses a rename. */
const renameRefusals = new Set(['EACCES', 'EBUSY', 'EPERM', 'EROFS']);

const isRenameRefusal = (error: unknown): boolean =>
  error instanceof Error &&
  'code' in error &&
  renameRefusals.has(String(error.code));

const isLink = async (path: string): Promise<boolean> => {
  const entry = await lstat(path).catch(undefinedWhenMissing);
  return entry?.isSymbolicLink() ?? false;
};

/** Write beside the target, then rename over it. */
const renameInto = async (target: string, content: string): Promise<void> => {
  const existing = await stat(target).catch(undefinedWhenMissing);
  const temporary = `${target}.${Bun.randomUUIDv7()}.tmp`;
  try {
    await writeFile(temporary, content, {
      flag: 'wx',
      ...(existing === undefined ? {} : { mode: 0o600 }),
    });
    if (existing !== undefined) {
      await chmod(temporary, existing.mode);
    }
    await rename(temporary, target);
  } catch (error) {
    // The first error says what went wrong, so a failed cleanup stays quiet.
    await rm(temporary, { force: true }).catch(() => null);
    throw error;
  }
};

/**
 * Replace a file in one step, so a reader or a crash never meets half of it.
 *
 * A symbolic link stays a link, and an existing file keeps its permissions. A
 * link to a file that does not exist yet, and an existing file that cannot be
 * renamed over (a read-only directory, or a file mounted on its own), are
 * written in place instead.
 */
const replaceFile = async (path: string, content: string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  const existing = await realpath(path).catch(undefinedWhenMissing);
  if (existing === undefined && (await isLink(path))) {
    await writeFile(path, content);
    return;
  }
  try {
    await renameInto(existing ?? path, content);
  } catch (error) {
    if (existing === undefined || !isRenameRefusal(error)) {
      throw error;
    }
    await writeFile(existing, content);
  }
};

/** Persist a table's rows. Runs before the change reaches the live index. */
type SaveRows = (index: ReadonlyMap<string, SavedRow>) => Promise<void>;

const saveToDisk =
  (path: string): SaveRows =>
  async (index) => {
    await replaceFile(path, JSON.stringify([...index.values()], null, 2));
  };

/** A dry run keeps its rows in memory only. */
const saveNothing = (): Promise<void> => Promise.resolve();

// ---------------------------------------------------------------------------
// Table config — groups table metadata for passing to helpers
// ---------------------------------------------------------------------------

interface TableConfig {
  readonly generateIdentity: () => string;
  readonly generatedFields: ReadonlySet<string>;
  readonly identityField: string;
  readonly isVersioned: boolean;
  readonly schema: AnyStoreTable['schema'];
  readonly tableName: string;
}

/** The rows of one file, shared by every connection that opens it. */
interface SharedRows {
  readonly index: Map<string, SavedRow>;
  readonly mutex: MutexHandle;
  readonly save: SaveRows;
}

/** The shared rows together with one definition's config and view of them. */
interface TableState<TTable extends AnyStoreTable> extends SharedRows {
  readonly cfg: TableConfig;
  readonly view: RowView<TTable>;
}

// ---------------------------------------------------------------------------
// Upsert core (extracted to stay under max-statements)
// ---------------------------------------------------------------------------

/**
 * Find the key of the row an identity names. A date also matches a row saved
 * with another offset, because it names the same moment.
 */
const findKey = <TTable extends AnyStoreTable>(
  { cfg, index, view }: TableState<TTable>,
  identity: unknown
): string => {
  const key = savedKey(identity);
  if (!(identity instanceof Date) || index.has(key)) {
    return key;
  }
  for (const [candidate, saved] of index) {
    const own = (view.read(saved) as Record<string, unknown>)[
      cfg.identityField
    ];
    if (own instanceof Date && own.getTime() === identity.getTime()) {
      return candidate;
    }
  }
  return key;
};

/** An empty-string identity names a row to replace, not one to merge into. */
const resolveExisting = <TTable extends AnyStoreTable>(
  raw: Record<string, unknown>,
  state: TableState<TTable>
): SavedRow | undefined => {
  const key = findKey(state, raw[state.cfg.identityField] ?? '');
  return key ? state.index.get(key) : undefined;
};

/**
 * True when the input names a stored row. Unlike {@link resolveExisting}, an
 * empty-string identity counts, because that row is replaced, not missing.
 */
const hasIdentity = <TTable extends AnyStoreTable>(
  raw: Record<string, unknown>,
  state: TableState<TTable>
): boolean => {
  const identity = raw[state.cfg.identityField];
  return identity !== undefined && state.index.has(findKey(state, identity));
};

/** Fill the schema defaults of fields a new row leaves out. */
const withDefaults = (
  schema: AnyStoreTable['schema'],
  row: Record<string, unknown>
): Record<string, unknown> => {
  const filled = { ...row };
  for (const [field, fieldSchema] of Object.entries(schema.shape)) {
    if (filled[field] === undefined) {
      const unset = (fieldSchema as z.ZodType).safeParse(filled[field]);
      if (unset.success && unset.data !== undefined) {
        filled[field] = unset.data;
      }
    }
  }
  return filled;
};

const mergeAndBuild = <TTable extends AnyStoreTable>(
  raw: Record<string, unknown>,
  existing: EntityOf<TTable> | undefined,
  identityField: string,
  generateIdentity: () => string,
  generatedFields: ReadonlySet<string>,
  isVersioned: boolean,
  schema: AnyStoreTable['schema']
): EntityOf<TTable> => {
  const merged = existing === undefined ? { ...raw } : { ...existing, ...raw };
  const payload = buildUpsertPayload(
    merged as Record<string, unknown>,
    existing as Record<string, unknown> | undefined,
    identityField,
    generateIdentity,
    generatedFields,
    isVersioned
  );
  const entity =
    existing === undefined ? withDefaults(schema, payload) : payload;
  // Keep the same types in memory that a later load from disk returns.
  return reviveStoredDates(schema, entity) as EntityOf<TTable>;
};

/**
 * The form an entity is saved in. A field the input left out, and the identity,
 * keep the text already saved: this definition may read a date from it and
 * would otherwise write it back without its offset.
 */
const toUpdatedRow = <TTable extends AnyStoreTable>(
  entity: EntityOf<TTable>,
  raw: Record<string, unknown>,
  existing: SavedRow | undefined,
  { cfg, view }: TableState<TTable>
): SavedRow => {
  const saved = toSavedRow(entity);
  if (existing === undefined) {
    return saved;
  }
  const before = toSavedRow(view.read(existing));
  for (const [field, text] of Object.entries(existing)) {
    const carried = field === cfg.identityField || !Object.hasOwn(raw, field);
    if (carried && Bun.deepEquals(saved[field], before[field])) {
      saved[field] = text;
    }
  }
  return saved;
};

/** Compared as saved, so rewriting a date with another offset is a change. */
const changeKind = (
  replaced: SavedRow | undefined,
  saved: SavedRow
): 'created' | 'updated' | undefined => {
  if (replaced === undefined) {
    return 'created';
  }
  return Bun.deepEquals(replaced, saved) ? undefined : 'updated';
};

const executeUpsert = async <TTable extends AnyStoreTable>(
  input: UpsertOf<TTable>,
  state: TableState<TTable>
): Promise<{
  readonly kind: 'created' | 'updated' | undefined;
  readonly written: EntityOf<TTable>;
}> => {
  const { cfg, index, save, view } = state;
  const raw = input as Record<string, unknown>;
  const stored = resolveExisting(raw, state);
  const existing = stored === undefined ? undefined : view.read(stored);
  if (existing !== undefined || !hasIdentity(raw, state)) {
    checkVersionConflict(
      cfg.tableName,
      cfg.isVersioned,
      raw,
      existing as Record<string, unknown> | undefined
    );
  }
  const entity = mergeAndBuild(
    raw,
    existing,
    cfg.identityField,
    cfg.generateIdentity,
    cfg.generatedFields,
    cfg.isVersioned,
    cfg.schema
  );
  const saved = toUpdatedRow(entity, raw, stored, state);
  const key = savedKey(saved[cfg.identityField]);
  const replaced = index.get(key);
  // Save the intended rows first, so the shared rows stay consistent with the
  // file even if the write fails.
  await save(new Map([...index, [key, saved]]));
  index.set(key, saved);
  view.keep(saved, entity);
  return {
    kind: changeKind(replaced, saved),
    written: structuredClone(entity),
  };
};

// ---------------------------------------------------------------------------
// JsonFileTable — manages one table's data on disk + in memory
// ---------------------------------------------------------------------------

interface JsonFileTableOptions {
  readonly dir: string;
  readonly table: AnyStoreTable;
  readonly generateIdentity: () => string;
}

const deriveTableConfig = (options: JsonFileTableOptions): TableConfig => ({
  generateIdentity: options.generateIdentity,
  generatedFields: new Set<string>(options.table.generated),
  identityField: options.table.identity,
  isVersioned: options.table.versioned,
  schema: options.table.schema,
  tableName: options.table.name,
});

interface JsonFileTableReuseConfig {
  readonly generateIdentity: (() => string) | undefined;
  readonly generatedFields: readonly string[];
  readonly identityField: string;
  readonly isVersioned: boolean;
}

const usesGeneratedIdentity = (config: {
  readonly generatedFields: readonly string[];
  readonly identityField: string;
}): boolean => config.generatedFields.includes(config.identityField);

const deriveTableReuseConfig = (
  options: JsonFileTableOptions
): JsonFileTableReuseConfig => {
  const generatedFields = [...options.table.generated].toSorted();
  return {
    generateIdentity: usesGeneratedIdentity({
      generatedFields,
      identityField: options.table.identity,
    })
      ? options.generateIdentity
      : undefined,
    generatedFields,
    identityField: options.table.identity,
    isVersioned: options.table.versioned,
  };
};

const diffTableReuseConfig = (
  cached: JsonFileTableReuseConfig,
  incoming: JsonFileTableReuseConfig
): readonly string[] => {
  const mismatches: string[] = [];

  if (cached.identityField !== incoming.identityField) {
    mismatches.push('identityField');
  }

  if (cached.isVersioned !== incoming.isVersioned) {
    mismatches.push('versioned');
  }

  if (
    cached.generatedFields.length !== incoming.generatedFields.length ||
    cached.generatedFields.some(
      (field, index) => field !== incoming.generatedFields[index]
    )
  ) {
    mismatches.push('generatedFields');
  }

  if (cached.generateIdentity !== incoming.generateIdentity) {
    mismatches.push('generateIdentity');
  }

  return mismatches;
};

const assertCompatibleTableReuse = (
  path: string,
  cached: JsonFileTableReuseConfig,
  incoming: JsonFileTableReuseConfig
): void => {
  const mismatches = diffTableReuseConfig(cached, incoming);
  if (mismatches.length === 0) {
    return;
  }

  throw new ConflictError(
    `JSON file table reuse conflict for "${path}": ${mismatches.join(', ')} differ across connections. Reuse the same table config for a shared path or isolate the stores to different directories.`
  );
};

const createGetAccessor =
  <TTable extends AnyStoreTable>(
    state: TableState<TTable>
  ): ((id: StoreIdentifierOf<TTable>) => Promise<EntityOf<TTable> | null>) =>
  (id) => {
    const stored = state.index.get(findKey(state, id));
    return Promise.resolve(
      stored === undefined ? null : structuredClone(state.view.read(stored))
    );
  };

const createListAccessor =
  <TTable extends AnyStoreTable>({
    index,
    view,
  }: TableState<TTable>): ((
    filters?: FiltersOf<TTable>,
    opts?: StoreListOptions
  ) => Promise<readonly EntityOf<TTable>[]>) =>
  (filters, opts) => {
    const all = [...index.values()].map((stored) => view.read(stored));
    const filtered =
      filters === undefined
        ? all
        : all.filter((entity) =>
            matchesFilters(
              entity as Record<string, unknown>,
              filters as Record<string, unknown>
            )
          );
    return Promise.resolve(
      applyPagination(filtered, opts).map((e) => structuredClone(e))
    );
  };

// Flush a remove to disk then commit to the live index. Extracted to keep
// the remove closure under the max-statements limit.
const executeRemove = async (
  key: string,
  index: Map<string, SavedRow>,
  save: SaveRows
): Promise<{ readonly deleted: boolean }> => {
  if (!index.has(key)) {
    return { deleted: false };
  }
  // Build the intended state, flush to disk, then update the live index.
  // This ensures the in-memory Map stays consistent with the file even if
  // the write fails.
  const next = new Map([...index].filter(([k]) => k !== key));
  await save(next);
  index.delete(key);
  return { deleted: true };
};

// Module-level registry: ensures all connections to the same file share one
// set of in-memory rows. Keyed by resolved file path.
// Note: entries are never evicted. This is acceptable for v1 — the adapter
// targets single-process, short-lived servers where the number of distinct
// table paths is bounded by the store definition.
interface JsonFileTableRegistration<TTable extends AnyStoreTable> {
  /** One accessor per schema, so each definition keeps its own rules. */
  readonly accessors: WeakMap<object, LoadableTable<TTable>>;
  readonly reuseConfig: JsonFileTableReuseConfig;
  readonly rows: SharedRows;
}

const tableRegistry = new Map<
  string,
  JsonFileTableRegistration<AnyStoreTable>
>();

const bindSignals = Symbol('jsonfile.bindSignals');
const stageRows = Symbol('jsonfile.stageRows');

interface SignalBinding {
  readonly table: AnyStoreTable;
  readonly fire: NonNullable<TrailContext['fire']>;
  readonly logger: TrailContext['logger'];
}

type BindableTable<TTable extends AnyStoreTable> = StoreAccessor<TTable> & {
  readonly [bindSignals]: (
    binding: SignalBinding | undefined
  ) => StoreAccessor<TTable>;
  /** The same rows in a copy that never reaches the disk. */
  readonly [stageRows]: () => BindableTable<TTable>;
};

type LoadableTable<TTable extends AnyStoreTable> = BindableTable<TTable> & {
  readonly load: () => Promise<void>;
};

interface TableChange<TTable extends AnyStoreTable> {
  readonly kind: 'created' | 'updated' | 'removed';
  readonly entity: EntityOf<TTable>;
}

/**
 * Mirrors the awaited, write-preserving emission boundary in
 * adapters/drizzle/src/runtime.ts:1046 (fireDerivedSignal).
 */
const fireChange = async <TTable extends AnyStoreTable>(
  binding: SignalBinding,
  { kind, entity }: TableChange<TTable>
): Promise<void> => {
  const signal = binding.table.signals[kind];
  try {
    await binding.fire(signal, entity);
  } catch (error) {
    try {
      const log = normalizeObserve(binding.logger)?.log;
      if (log !== undefined) {
        createObserveLogger(log, 'store.jsonfile', {}).warn(
          `Signal "${signal.id}" emission threw after a successful write`,
          { error }
        );
      }
    } catch {
      // Diagnostic failures cannot turn a persisted mutation into a failed write.
    }
  }
};

const createUpsert =
  <TTable extends AnyStoreTable>(
    state: TableState<TTable>,
    binding?: SignalBinding
  ) =>
  async (input: UpsertOf<TTable>): Promise<EntityOf<TTable>> => {
    await state.mutex.acquire();
    let change: TableChange<TTable> | undefined;
    let written: EntityOf<TTable>;
    try {
      const result = await executeUpsert(input, state);
      ({ written } = result);
      if (binding !== undefined && result.kind !== undefined) {
        change = { entity: written, kind: result.kind };
      }
    } finally {
      state.mutex.release();
    }
    if (binding !== undefined && change !== undefined) {
      await fireChange(binding, change);
    }
    return written;
  };

const createRemove =
  <TTable extends AnyStoreTable>(
    state: TableState<TTable>,
    binding?: SignalBinding
  ) =>
  async (
    id: StoreIdentifierOf<TTable>
  ): Promise<{ readonly deleted: boolean }> => {
    const { index, mutex, save, view } = state;
    await mutex.acquire();
    let change: TableChange<TTable> | undefined;
    let removed: { readonly deleted: boolean };
    try {
      const key = findKey(state, id);
      const existing = index.get(key);
      removed = await executeRemove(key, index, save);
      if (binding !== undefined && removed.deleted && existing !== undefined) {
        change = {
          entity: structuredClone(view.read(existing)),
          kind: 'removed',
        };
      }
    } finally {
      mutex.release();
    }
    if (binding !== undefined && change !== undefined) {
      await fireChange(binding, change);
    }
    return removed;
  };

const createAccessor = <TTable extends AnyStoreTable>(
  state: TableState<TTable>,
  binding?: SignalBinding
): BindableTable<TTable> => {
  const accessor: StoreAccessor<TTable> = {
    get: createGetAccessor(state),
    list: createListAccessor(state),
    remove: createRemove(state, binding),
    upsert: createUpsert(state, binding),
  };
  return Object.defineProperties(accessor, {
    [bindSignals]: {
      value: (nextBinding: SignalBinding | undefined) =>
        nextBinding === binding
          ? accessor
          : Object.freeze(createAccessor(state, nextBinding)),
    },
    [stageRows]: {
      value: () =>
        createAccessor({
          cfg: state.cfg,
          index: new Map(state.index),
          mutex: createMutex(),
          save: saveNothing,
          view: state.view,
        }),
    },
  }) as BindableTable<TTable>;
};

const createLoadableTable = <TTable extends AnyStoreTable>(
  path: string,
  options: JsonFileTableOptions,
  { index, mutex, save }: SharedRows
): LoadableTable<TTable> => {
  const view = createRowView<TTable>(options.table.schema);
  const cfg = deriveTableConfig(options);
  return Object.assign(createAccessor({ cfg, index, mutex, save, view }), {
    // Load under the write lock, so overlapping `connectJsonFile` calls load
    // one at a time and none replaces rows written since the first one
    // finished. A table that already has rows is not read again.
    load: async () => {
      await mutex.acquire();
      try {
        if (index.size === 0) {
          await loadFromDisk(path, cfg.identityField, index);
        }
      } finally {
        mutex.release();
      }
    },
  });
};

const registerTable = <TTable extends AnyStoreTable>(
  path: string,
  options: JsonFileTableOptions
): JsonFileTableRegistration<TTable> => {
  const registration: JsonFileTableRegistration<TTable> = {
    accessors: new WeakMap(),
    reuseConfig: deriveTableReuseConfig(options),
    rows: { index: new Map(), mutex: createMutex(), save: saveToDisk(path) },
  };
  tableRegistry.set(
    path,
    registration as unknown as JsonFileTableRegistration<AnyStoreTable>
  );
  return registration;
};

/**
 * Return a cached or freshly-built table instance for the given path.
 *
 * @remarks
 * Rows are shared per resolved file path so multiple connections stay coherent
 * in-process. Each schema gets its own accessor over those rows, so defaults
 * and stored dates always follow the definition that connected. Identity,
 * generated fields and versioning describe the rows themselves, so a
 * definition that differs there is refused.
 */
const createJsonFileTable = <TTable extends AnyStoreTable>(
  options: JsonFileTableOptions
): LoadableTable<TTable> => {
  const path = jsonFilePath(options.dir, options.table.name);
  const cached = tableRegistry.get(path) as unknown as
    | JsonFileTableRegistration<TTable>
    | undefined;
  if (cached !== undefined) {
    assertCompatibleTableReuse(
      path,
      cached.reuseConfig,
      deriveTableReuseConfig(options)
    );
  }

  const { accessors, rows } = cached ?? registerTable<TTable>(path, options);
  const { schema } = options.table;
  const known = accessors.get(schema);
  if (known !== undefined) {
    return known;
  }
  const accessor = createLoadableTable<TTable>(path, options, rows);
  accessors.set(schema, accessor);
  return accessor;
};

// Tracks temp directories created by mock factories so `dispose` can clean
// them up. WeakMap ensures entries are GC'd when the connection is released.
const mockTmpDirs = new WeakMap<object, string>();

const collectMockFixtures = <TStore extends AnyStoreDefinition>(
  definition: TStore,
  seed?: JsonFileStoreOptions<TStore>['mockSeed']
): Map<string, readonly FixtureInputOf<AnyStoreTable>[]> => {
  const fixturesByTable = new Map<
    string,
    readonly FixtureInputOf<AnyStoreTable>[]
  >();

  for (const tableName of definition.tableNames) {
    const table = definition.tables[tableName];
    if (table === undefined) {
      continue;
    }

    const fixtures =
      (seed?.[tableName] as
        | readonly FixtureInputOf<typeof table>[]
        | undefined) ?? table.fixtures;
    if (fixtures.length > 0) {
      fixturesByTable.set(tableName, fixtures);
    }
  }

  return fixturesByTable;
};

// A seed row creates the entity, so its version is not an expected version.
const toSeedInput = (
  table: AnyStoreTable,
  fixture: FixtureInputOf<AnyStoreTable>
): UpsertOf<AnyStoreTable> =>
  (table.versioned
    ? { ...fixture, [versionFieldName]: undefined }
    : fixture) as UpsertOf<AnyStoreTable>;

const seedMockTable = async (
  table: AnyStoreTable,
  accessor: StoreAccessor<AnyStoreTable>,
  fixtures: readonly FixtureInputOf<AnyStoreTable>[]
): Promise<void> => {
  for (const fixture of fixtures) {
    await accessor.upsert(toSeedInput(table, fixture));
  }
};

const seedMockConnection = async <TStore extends AnyStoreDefinition>(
  connection: JsonFileConnection<TStore['tables']>,
  definition: TStore,
  seed?: JsonFileStoreOptions<TStore>['mockSeed']
): Promise<void> => {
  const fixturesByTable = collectMockFixtures(definition, seed);
  if (fixturesByTable.size === 0) {
    return;
  }

  const accessors = connection as Record<string, StoreAccessor<AnyStoreTable>>;
  for (const tableName of definition.tableNames) {
    const table = definition.tables[tableName];
    const accessor = accessors[tableName];
    const fixtures = fixturesByTable.get(tableName);
    if (
      table === undefined ||
      accessor === undefined ||
      fixtures === undefined
    ) {
      continue;
    }
    await seedMockTable(table, accessor, fixtures);
  }
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Connect to a JSON-file-backed store.
 *
 * Creates one `<tableName>.json` file per table in the target directory.
 * Each file holds a JSON array of entities. The entire dataset is loaded
 * into memory on connect and flushed to disk on every write.
 */
export const connectJsonFile = async <TStore extends AnyStoreDefinition>(
  definition: TStore,
  options: JsonFileStoreOptions<TStore>
): Promise<JsonFileConnection<TStore['tables']>> => {
  const { dir, generateIdentity = defaultGenerateIdentity } = options;
  const connection = {} as Record<string, StoreAccessor<AnyStoreTable>>;

  for (const tableName of definition.tableNames) {
    const table = definition.tables[tableName];
    if (table === undefined) {
      continue;
    }
    const accessor = createJsonFileTable({
      dir,
      generateIdentity,
      table,
    }) as LoadableTable<AnyStoreTable>;
    await accessor.load();
    connection[tableName] = accessor;
  }

  return Object.freeze(connection) as JsonFileConnection<TStore['tables']>;
};

const bindConnectionSignals = <TStore extends AnyStoreDefinition>(
  definition: TStore,
  connection: JsonFileConnection<TStore['tables']>,
  { fire, logger }: Pick<TrailContext, 'fire' | 'logger'>
): JsonFileConnection<TStore['tables']> => {
  const bound = { ...connection };
  let changed = false;
  for (const tableName of definition.tableNames) {
    const table = definition.tables[tableName];
    const accessor = connection[tableName] as
      | Partial<BindableTable<AnyStoreTable>>
      | undefined;
    if (table !== undefined && accessor?.[bindSignals] !== undefined) {
      const next = accessor[bindSignals](
        fire === undefined ? undefined : { fire, logger, table }
      );
      if (next === accessor) {
        continue;
      }
      changed = true;
      Object.defineProperty(bound, tableName, {
        enumerable: true,
        value: next,
      });
    }
  }
  return changed ? Object.freeze(bound) : connection;
};

/** Copy every table, or return undefined when one isn't from this adapter. */
const stageConnection = <TStore extends AnyStoreDefinition>(
  definition: TStore,
  connection: JsonFileConnection<TStore['tables']>
): JsonFileConnection<TStore['tables']> | undefined => {
  const staged: Record<string, StoreAccessor<AnyStoreTable>> = {};
  for (const tableName of definition.tableNames) {
    const accessor = connection[tableName] as
      | Partial<BindableTable<AnyStoreTable>>
      | undefined;
    const copy = accessor?.[stageRows]?.();
    if (copy === undefined) {
      return undefined;
    }
    staged[tableName] = copy;
  }
  return Object.freeze(staged) as JsonFileConnection<TStore['tables']>;
};

/**
 * Create a JSON-file-backed store resource.
 *
 * Returns a `Resource` that can be registered in a topo and resolved from
 * trail context via `db.from(ctx)`.
 */
export const jsonFile = <TStore extends AnyStoreDefinition>(
  definition: TStore,
  options: JsonFileStoreOptions<TStore>
): JsonFileStoreResource<TStore['tables']> => {
  const scope = options.id ?? defaultResourceId;
  const store = bindStoreDefinition(definition, scope) as TStore;

  const value = resource(scope, {
    create: async () => {
      try {
        return Result.ok(await connectJsonFile(store, options));
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        return Result.err(
          new InternalError(
            `JSON file store failed to initialize in "${options.dir}": ${err.message}`,
            { cause: err }
          )
        );
      }
    },
    description:
      options.description ??
      'JSON-file-backed store bound from an @ontrails/store definition.',
    dispose: async (connection) => {
      const tmpDir = mockTmpDirs.get(connection as object);
      if (tmpDir !== undefined) {
        await rm(tmpDir, { force: true, recursive: true });
        mockTmpDirs.delete(connection as object);
        for (const tableName of store.tableNames) {
          tableRegistry.delete(jsonFilePath(tmpDir, tableName));
        }
      }
    },
    dryRun: (live) => {
      const instance = stageConnection(store, live);
      return instance === undefined
        ? Result.err(
            new InternalError(
              `JSON file store "${scope}" can't dry run a connection it did not open`
            )
          )
        : Result.ok({ instance });
    },
    meta: options.meta,
    mock: async () => {
      const { mkdtemp } = await import('node:fs/promises');
      const { join } = await import('node:path');
      const { tmpdir } = await import('node:os');
      const tmpDir = await mkdtemp(join(tmpdir(), 'jsonfile-mock-'));
      try {
        const connection = await connectJsonFile(store, {
          ...options,
          dir: tmpDir,
        });
        await seedMockConnection(connection, store, options.mockSeed);
        mockTmpDirs.set(connection as object, tmpDir);
        return connection;
      } catch (error) {
        // Dispose never runs for a mock that was not created.
        await rm(tmpDir, { force: true, recursive: true }).catch(() => null);
        throw error;
      }
    },
    signals: store.signals,
  });
  return Object.freeze({
    ...value,
    from(ctx: TrailContext) {
      return bindConnectionSignals(store, value.from(ctx), ctx);
    },
    role: 'store' as const,
  });
};
