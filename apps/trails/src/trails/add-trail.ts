/**
 * `add.trail` trail -- Scaffold a new trail file with tests.
 */

import { resolve } from 'node:path';

import { Result, trail, ValidationError } from '@ontrails/core';
import { z } from 'zod';

import { createNewProjectFiles } from '../new-project-files.js';
import { projectFiles } from '../project-files.js';
import {
  isScaffoldSourceId,
  SCAFFOLD_SOURCE_ID_MESSAGE,
  trailIdToExportName,
  trailIdToModuleName,
  TRAIL_ID_MESSAGE,
  TRAIL_ID_PATTERN,
  validateTrailId,
} from '../project-writes.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Lowercase names the generated modules cannot export: words the language
 * reserves in a module, and the bindings the generated trail file imports.
 */
const UNAVAILABLE_EXPORT_NAMES = new Set(
  (
    'arguments await break case catch class const continue debugger default ' +
    'delete do else enum eval export extends false finally for function if ' +
    'implements import in instanceof interface let new null package private ' +
    'protected public return static super switch this throw trail true try ' +
    'typeof undefined var void while with yield z'
  ).split(' ')
);

/** Name the exported trail, adding `Trail` when the ID alone cannot be one. */
const deriveTrailExportName = (id: string): string => {
  const name = trailIdToExportName(id);
  return UNAVAILABLE_EXPORT_NAMES.has(name) ? `${name}Trail` : name;
};

const literal = (value: string): string => JSON.stringify(value);

const deriveExampleMessage = (id: string): string => `${id} completed`;

const generateTrailFile = (
  id: string,
  description: string,
  exampleName: string,
  intent: 'read' | 'write' | 'destroy'
): string => {
  const intentLine =
    intent === 'write' ? '' : `\n  intent: ${literal(intent)},`;
  const exampleMessage = deriveExampleMessage(id);
  const trailName = deriveTrailExportName(id);

  return `import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

export const ${trailName} = trail(${literal(id)}, {
  implementation: async () => {
    return Result.ok({ message: ${literal(exampleMessage)} });
  },
  description: ${literal(description)},
  examples: [
    {
      expected: { message: ${literal(exampleMessage)} },
      input: {},
      name: ${literal(exampleName)},
    },
  ],
  input: z.object({}),${intentLine}
  output: z.object({ message: z.string() }),
});
`;
};

const generateTestFile = (id: string, exampleName: string): string => {
  const moduleName = trailIdToModuleName(id);
  const trailName = deriveTrailExportName(id);
  const exampleMessage = deriveExampleMessage(id);
  return `import { testTrail } from '@ontrails/testing';
import { ${trailName} } from '../src/trails/${moduleName}.js';

testTrail(${trailName}, [
  {
    description: ${literal(exampleName)},
    expectValue: { message: ${literal(exampleMessage)} },
    input: {},
  },
]);
`;
};

// ---------------------------------------------------------------------------
// Trail definition
// ---------------------------------------------------------------------------

export const addTrail = trail('add.trail', {
  args: ['id'],
  description: 'Scaffold a new trail with tests and examples',
  implementation: async (input, ctx) => {
    const { id } = input;
    const validated = validateTrailId(id);
    if (validated.isErr()) {
      return validated;
    }
    if (!isScaffoldSourceId(id)) {
      return Result.err(new ValidationError(SCAFFOLD_SOURCE_ID_MESSAGE));
    }

    const moduleName = trailIdToModuleName(validated.value);

    const files = new Map<string, string>([
      [
        `src/trails/${moduleName}.ts`,
        generateTrailFile(
          id,
          input.description,
          input.exampleName,
          input.intent
        ),
      ],
      [
        `__tests__/${moduleName}.test.ts`,
        generateTestFile(id, input.exampleName),
      ],
    ]);

    return createNewProjectFiles(
      projectFiles.from(ctx),
      resolve(ctx.cwd ?? '.'),
      files
    );
  },
  input: z.object({
    description: z
      .string()
      .min(1, 'Trail description is required')
      .describe('Trail description'),
    exampleName: z
      .string()
      .min(1, 'Starter example name is required')
      .describe('Starter example name'),
    id: z
      .string()
      .min(1, 'Trail ID is required')
      .regex(TRAIL_ID_PATTERN, TRAIL_ID_MESSAGE)
      .refine(isScaffoldSourceId, SCAFFOLD_SOURCE_ID_MESSAGE)
      .describe('Trail ID (e.g., entity.update)'),
    intent: z
      .enum(['read', 'write', 'destroy'])
      .default('write')
      .describe('Trail intent'),
  }),
  output: z.object({
    created: z.array(z.string()),
  }),
  permit: { scopes: ['project:write'] },
  resources: [projectFiles],
});
