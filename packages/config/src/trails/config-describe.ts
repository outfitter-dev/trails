/**
 * Infrastructure trail that describes all config fields in a schema.
 *
 * Returns a structured catalog of field definitions suitable for
 * CLI rendering or agent inspection.
 */
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { configResource } from '../config-resource.js';
import { deriveConfigFields } from '../derive-fields.js';

const fieldSchema = z.object({
  deprecated: z.string().optional(),
  description: z.string().optional(),
  env: z.string().optional(),
  path: z.string(),
  required: z.boolean(),
  secret: z.boolean().optional(),
  type: z.string(),
});

const outputSchema = z.object({
  fields: z.array(fieldSchema),
});

/** Trail that describes every field in the registered config schema. */
export const configDescribe = trail('config.describe', {
  examples: [
    {
      input: {},
      name: 'Describe all config fields',
    },
  ],
  implementation: (_input, ctx) => {
    const state = configResource.from(ctx);
    const fields = deriveConfigFields(state.schema);
    return Result.ok({ fields: [...fields] });
  },
  input: z.object({}),
  intent: 'read',
  meta: { category: 'infrastructure' },
  output: outputSchema,
  resources: [configResource],
});
