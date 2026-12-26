/**
 * Infrastructure trail that validates config values against a schema.
 *
 * Returns structured field reports indicating which fields are valid,
 * missing, invalid, deprecated, or using defaults.
 */
import { Result, trail } from '@ontrails/core';
import { z } from 'zod';

import { configResource } from '../config-resource.js';
import { checkConfig } from '../doctor.js';
import { deepMerge } from '../merge.js';
import { collectSensitivePaths } from '../sensitive-fields.js';

const fieldReportSchema = z.object({
  message: z.string(),
  path: z.string(),
  redacted: z.boolean().optional(),
  status: z.enum(['valid', 'missing', 'invalid', 'deprecated', 'default']),
  value: z.unknown().optional(),
});

const outputSchema = z.object({
  fields: z.array(fieldReportSchema),
  valid: z.boolean(),
});

type ConfigCheckFieldReport = ReturnType<typeof checkConfig>['fields'][number] &
  Readonly<{
    redacted?: boolean;
  }>;

/** Merge input values on top of resolved config values. */
const mergeValues = (
  resolved: Record<string, unknown>,
  overrides: Record<string, unknown>
): Record<string, unknown> => {
  const hasOverrides = Object.keys(overrides).length > 0;
  return hasOverrides ? deepMerge(resolved, overrides) : resolved;
};

/** Whether the path, or a field around it, is sensitive. */
const isWithinSensitive = (
  path: string,
  sensitivePaths: ReadonlySet<string>
): boolean => {
  const parts = path.split('.');
  return parts.some((_part, index) =>
    sensitivePaths.has(parts.slice(0, index + 1).join('.'))
  );
};

const redactSecretFields = (
  schema: z.ZodObject<Record<string, z.ZodType>>,
  fields: ReturnType<typeof checkConfig>['fields']
): ConfigCheckFieldReport[] => {
  const sensitivePaths = collectSensitivePaths(schema);
  return fields.map((field) => {
    // An object inside itself is sensitive as a whole but reported by field.
    if (
      field.value === undefined ||
      !isWithinSensitive(field.path, sensitivePaths)
    ) {
      return field;
    }

    return { ...field, redacted: true, value: '[REDACTED]' };
  });
};

/** Trail that validates config values against the registered schema. */
export const configCheck = trail('config.check', {
  examples: [
    {
      input: {},
      name: 'Check current config',
    },
  ],
  implementation: (input, ctx) => {
    const state = configResource.from(ctx);
    const effective = mergeValues(state.resolved, input.values);
    const checked = checkConfig(state.schema, effective);
    return Result.ok({
      fields: redactSecretFields(state.schema, checked.fields),
      valid: checked.valid,
    });
  },
  input: z.object({
    values: z
      .record(z.string(), z.unknown())
      .describe('Config values to check (merged with resolved)')
      .default({}),
  }),
  intent: 'read',
  meta: { category: 'infrastructure' },
  output: outputSchema,
  resources: [configResource],
});
