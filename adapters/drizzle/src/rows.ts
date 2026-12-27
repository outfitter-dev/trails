import type { AnyStoreTable, EntityOf } from '@ontrails/store';
import type { z } from 'zod';

import { parseEntity } from './entities.js';
import { deriveFieldSpec } from './fields.js';

type Row = Readonly<Record<string, unknown>>;

/** Fields that hold NULL when the caller left them out, not a `null` value. */
const omittedFields = (table: AnyStoreTable): readonly string[] =>
  Object.entries(table.schema.shape)
    .filter(([field, schema]) => {
      const spec = deriveFieldSpec(field, schema as z.ZodType);
      return spec.optional && !spec.nullable;
    })
    .map(([field]) => field);

/** Turn a database row of a table back into the entity that was saved. */
export const createRowReader = <TTable extends AnyStoreTable>(
  table: TTable
): ((row: Row) => EntityOf<TTable>) => {
  const omitted = new Set(omittedFields(table));
  return (row) =>
    parseEntity(
      table,
      Object.fromEntries(
        Object.entries(row).filter(
          ([field, value]) => value !== null || !omitted.has(field)
        )
      )
    );
};
