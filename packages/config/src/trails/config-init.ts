/**
 * Infrastructure trail that generates an example config file.
 *
 * Produces TOML, JSON, JSONC, or YAML output from the registered
 * config schema, with defaults shown and deprecated fields annotated.
 *
 * When `dir` is provided, also writes `.env.example` and `.schema.json`
 * to the specified directory.
 */
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';

import { Result, trail } from '@ontrails/core';
import type { z } from 'zod';
import { z as zod } from 'zod';

import { configResource } from '../config-resource.js';
import {
  deriveConfigEnvExample,
  deriveConfigExample,
  deriveConfigJsonSchema,
} from '../derive/index.js';

const formatEnum = zod.enum(['toml', 'json', 'jsonc', 'yaml']);

const outputSchema = zod.object({
  content: zod.string(),
  format: zod.string(),
  writtenFiles: zod.array(zod.string()).optional(),
});

/** Collect artifacts to write: [relativeName, content] pairs. */
const collectArtifacts = (
  schema: z.ZodObject<Record<string, z.ZodType>>
): [string, string][] => {
  const artifacts: [string, string][] = [];
  const envContent = deriveConfigEnvExample(schema);
  if (envContent.length > 0) {
    artifacts.push(['.env.example', envContent]);
  }
  artifacts.push([
    '.schema.json',
    JSON.stringify(deriveConfigJsonSchema(schema), null, 2),
  ]);
  return artifacts;
};

/** Write generated artifacts to the target directory. */
const writeArtifacts = async (
  dir: string,
  schema: z.ZodObject<Record<string, z.ZodType>>
): Promise<string[]> => {
  await mkdir(dir, { recursive: true });
  const artifacts = collectArtifacts(schema);
  const written: string[] = [];
  for (const [name, content] of artifacts) {
    const fullPath = join(dir, name);
    await Bun.write(fullPath, content);
    written.push(fullPath);
  }
  return written;
};

/**
 * Trail that generates example config from the schema. Given a directory, it
 * also writes `.schema.json` there, and `.env.example` when the schema has
 * environment fields.
 */
export const configInit = trail('config.init', {
  examples: [
    {
      input: {},
      name: 'Generate TOML example',
    },
  ],
  implementation: async (input, ctx) => {
    const state = configResource.from(ctx);
    const schema = state.schema as z.ZodObject<Record<string, z.ZodType>>;
    const content = deriveConfigExample(schema, input.format);

    if (input.dir) {
      const writtenFiles = await writeArtifacts(input.dir, schema);
      return Result.ok({ content, format: input.format, writtenFiles });
    }

    return Result.ok({ content, format: input.format });
  },
  input: zod.object({
    dir: zod
      .string()
      .describe('Directory to write generated artifacts to')
      .optional(),
    format: formatEnum
      .describe('Output format for the example config file')
      .default('toml'),
  }),
  intent: 'write',
  meta: { category: 'infrastructure' },
  output: outputSchema,
  resources: [configResource],
});
