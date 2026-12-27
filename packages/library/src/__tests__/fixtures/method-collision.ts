import { resource, Result, trail } from '@ontrails/core';
import { z } from 'zod';

export { check, diagnose, get, ping } from './trails.js';

export const requireMethod = trail('require.method', {
  description: 'A public name that matches the generated method lookup.',
  implementation: () => Result.ok('method'),
  input: z.object({}),
  intent: 'read',
  output: z.string(),
});

export const requireMethod_ = trail('require.method_', {
  description: 'A public name that also occupies the first lookup alias.',
  implementation: () => Result.ok('method alias'),
  input: z.object({}),
  intent: 'read',
  output: z.string(),
});

/** How many times a run opened the parcel rates. */
export const ratesOpened = { count: 0 };

const parcelRates = resource('parcel.rates', {
  create: () => {
    ratesOpened.count += 1;
    return Result.ok({ centsPerGram: 1 });
  },
  mock: () => ({ centsPerGram: 1 }),
});

const quoteV1 = z.object({ kilograms: z.number() });

export const quote = trail('parcel.quote', {
  description: 'Quote a parcel. Version 1 took kilograms.',
  implementation: (input: { grams: number }, ctx) =>
    Result.ok({
      cents: input.grams * parcelRates.from(ctx).centsPerGram,
    }),
  input: z.object({ grams: z.number() }),
  intent: 'read',
  output: z.object({ cents: z.number() }),
  resources: [parcelRates],
  version: 2,
  versions: {
    1: {
      input: quoteV1,
      output: z.object({ dollars: z.number() }),
      transpose: {
        input: ({ input }: { input: unknown }) => ({
          grams: quoteV1.parse(input).kilograms * 1000,
        }),
        output: ({ output }) => ({ dollars: output.cents / 100 }),
      },
    },
  },
});
