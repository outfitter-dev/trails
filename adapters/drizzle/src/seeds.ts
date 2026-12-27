import { ValidationError } from '@ontrails/core';
import type {
  AnyStoreDefinition,
  AnyStoreTable,
  FixtureInputOf,
  StoreMockSeed,
} from '@ontrails/store';

import { formatIssues, normalizeWriteInput } from './entities.js';

type Row = Readonly<Record<string, unknown>>;

interface VisitFrame {
  readonly expanded: boolean;
  readonly tableName: string;
}

const ensureNotCyclic = (
  visiting: ReadonlySet<string>,
  tableName: string
): void => {
  if (!visiting.has(tableName)) {
    return;
  }

  throw new ValidationError(
    `Store definition contains a reference cycle involving "${tableName}", which the Drizzle adapter cannot seed automatically`
  );
};

const pushVisitDependencies = (
  stack: VisitFrame[],
  definition: AnyStoreDefinition,
  visited: ReadonlySet<string>,
  tableName: string
): void => {
  const table = definition.tables[tableName];
  if (table === undefined) {
    return;
  }

  for (const target of Object.values(table.references).toReversed()) {
    // A table that references itself needs no other table first.
    if (target !== undefined && target !== tableName && !visited.has(target)) {
      stack.push({ expanded: false, tableName: target });
    }
  }
};

const finishVisitFrame = (
  frame: VisitFrame,
  visiting: Set<string>,
  visited: Set<string>,
  ordered: string[]
): void => {
  visiting.delete(frame.tableName);
  visited.add(frame.tableName);
  ordered.push(frame.tableName);
};

const startVisitFrame = (
  stack: VisitFrame[],
  definition: AnyStoreDefinition,
  visiting: Set<string>,
  visited: Set<string>,
  tableName: string
): void => {
  ensureNotCyclic(visiting, tableName);
  visiting.add(tableName);
  stack.push({ expanded: true, tableName });
  pushVisitDependencies(stack, definition, visited, tableName);
};

const visitTableForSeeding = (
  definition: AnyStoreDefinition,
  visiting: Set<string>,
  visited: Set<string>,
  ordered: string[],
  tableName: string
): void => {
  const stack: VisitFrame[] = [{ expanded: false, tableName }];

  while (stack.length > 0) {
    const frame = stack.pop();
    if (frame === undefined) {
      continue;
    }

    if (frame.expanded) {
      finishVisitFrame(frame, visiting, visited, ordered);
      continue;
    }

    if (!visited.has(frame.tableName)) {
      startVisitFrame(stack, definition, visiting, visited, frame.tableName);
    }
  }
};

export const topologicalTableOrder = (
  definition: AnyStoreDefinition
): readonly string[] => {
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: string[] = [];

  for (const tableName of definition.tableNames) {
    visitTableForSeeding(definition, visiting, visited, ordered, tableName);
  }

  return Object.freeze(ordered);
};

const parseSeedRow = <TTable extends AnyStoreTable>(
  table: TTable,
  row: FixtureInputOf<TTable>
): FixtureInputOf<TTable> => {
  const parsed = table.fixtureSchema.safeParse(row);
  if (!parsed.success) {
    throw new ValidationError(
      `Store table "${table.name}" seed row is invalid: ${formatIssues(parsed.error.issues)}`
    );
  }
  return normalizeWriteInput(
    parsed.data as Record<string, unknown>
  ) as FixtureInputOf<TTable>;
};

/**
 * Put a row after the rows of its own table that it refers to. Rows that refer
 * to each other in a circle keep their order, and the database refuses them.
 */
const orderBySelfReference = (
  table: AnyStoreTable,
  rows: readonly FixtureInputOf<AnyStoreTable>[]
): readonly FixtureInputOf<AnyStoreTable>[] => {
  const fields = Object.entries(table.references)
    .filter(([, target]) => target === table.name)
    .map(([field]) => field);
  if (fields.length === 0) {
    return rows;
  }

  const waiting = new Map(
    rows.map((row) => [row, (row as Row)[table.primaryKey]])
  );
  const ordered: FixtureInputOf<AnyStoreTable>[] = [];
  const isReady = (
    row: FixtureInputOf<AnyStoreTable>,
    pending: ReadonlySet<unknown>
  ): boolean => {
    const own = (row as Row)[table.primaryKey];
    return fields.every((field) => {
      const target = (row as Row)[field];
      return target === undefined || target === own || !pending.has(target);
    });
  };
  while (waiting.size > 0) {
    const pending = new Set(waiting.values());
    const ready = [...waiting.keys()].filter((row) => isReady(row, pending));
    for (const row of ready.length > 0 ? ready : waiting.keys()) {
      ordered.push(row);
      waiting.delete(row);
    }
  }
  return ordered;
};

/** Collect non-empty fixture arrays keyed by table name. */
export const collectFixtures = <TStore extends AnyStoreDefinition>(
  definition: TStore,
  seed?: StoreMockSeed<TStore>
): Map<string, readonly FixtureInputOf<AnyStoreTable>[]> => {
  const result = new Map<string, readonly FixtureInputOf<AnyStoreTable>[]>();
  for (const tableName of definition.tableNames) {
    const table = definition.tables[tableName];
    if (table === undefined) {
      continue;
    }
    const seeded = seed?.[tableName] as
      | readonly FixtureInputOf<typeof table>[]
      | undefined;
    // The store definition already parsed the table's own fixtures.
    const fixtures =
      seeded?.map((row) => parseSeedRow(table, row)) ?? table.fixtures;
    if (fixtures.length > 0) {
      result.set(tableName, orderBySelfReference(table, fixtures));
    }
  }
  return result;
};
