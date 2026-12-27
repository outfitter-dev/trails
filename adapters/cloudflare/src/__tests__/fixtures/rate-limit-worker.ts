import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

import { cloudflareRateLimit, rateLimitLayer } from '../../rate-limit/index.js';
import { createWorkersHandler } from '../../workers/index.js';

const searches = cloudflareRateLimit('searches', {
  binding: 'SEARCH_LIMIT',
  limit: 2,
  period: 60,
});

const search = trail('gear.search', {
  implementation: ({ term }) => Result.ok({ term }),
  input: z.object({ term: z.string() }),
  intent: 'read',
  layers: [rateLimitLayer(searches)],
  output: z.object({ term: z.string() }),
  permit: 'public',
  resources: [searches],
});

export default createWorkersHandler(
  topo('rate-limit-worker', { search, searches })
);
