import { orphanedSignal } from '../rules/orphaned-signal.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports store tables with a change signal that no
 * trail consumes.
 *
 * Only tables with CRUD trails are checked.
 */
export const orphanedSignalTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        // Composite keys: `${storeBinding}:${tableName}` so two stores with
        // the same table name don't collide.
        crudTableIds: ['definition:notes'],
        filePath: 'clean.ts',
        knownTrailIds: ['notes.notify'],
        onTargetSignalIds: [
          'definition:notes.created',
          'definition:notes.updated',
          'definition:notes.removed',
        ],
        sourceCode: `import { store } from '@ontrails/store';
import { z } from 'zod';

const definition = store({
  notes: {
    identity: 'id',
    schema: z.object({
      id: z.string(),
      title: z.string(),
    }),
  },
});`,
      },
      name: 'Derived store signals stay quiet when trail on consumers exist',
    },
  ],
  rule: orphanedSignal,
});
