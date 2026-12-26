/**
 * Observe wiring on Cloudflare Workers: the console log sink alone, which
 * Workers Logs collects.
 *
 * The dev trace store in `observe.bun.ts` is SQLite in the process's memory.
 * A Worker has neither SQLite nor a process that outlives a request, so the
 * Worker leaves the `tracing.*` trails out.
 */

import { createConsoleSink } from '@ontrails/observability';
import type { ObserveConfig } from '@ontrails/observability';

export const observeConfig: ObserveConfig = { log: createConsoleSink() };
