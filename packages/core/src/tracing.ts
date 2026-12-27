/**
 * Intrinsic tracing primitives.
 *
 * This module is the home for the trace record type, the sink interface,
 * the sink registry, and the helpers `executeTrail` uses to create root
 * trace records and child spans. Core keeps this minimal contract public so
 * `@ontrails/observability`, adapters, and tests share the
 * same intrinsic execution record shape.
 *
 * Tracing is intrinsic: every `executeTrail` call automatically produces a
 * root `TraceRecord`, `ctx.trace(label, fn)` creates nested child spans, and
 * the signal runtime records lifecycle points underneath the active producer
 * trace. A default no-op sink is installed at module load so core never
 * crashes when no real sink has been registered.
 */

import type { AsyncLocalStorage } from 'node:async_hooks';
import { loadRuntimeBuiltin } from './runtime-builtins.js';
import { createRuntimeUuid } from './runtime-uuid.js';
import { basePermitSchema } from './permits.js';
import type { SurfaceName } from './transport-error-map.js';
import type { z } from 'zod';

/**
 * Stored trace identity, including retained records with unknown actor evidence.
 *
 * This is not an execution permit: new execution permits require actors, while
 * historical traces may omit them. Absence must never become a fabricated [].
 *
 * @example
 * const legacy = tracePermitSchema.parse({ id: 'historical-subject' });
 */
export const tracePermitSchema = basePermitSchema
  .pick({
    actors: true,
    id: true,
    issuer: true,
    tenantId: true,
  })
  .partial({ actors: true })
  .readonly();

/** Signal lifecycle records emitted by the typed signal runtime. */
export type SignalTraceRecordName =
  | 'signal.fired'
  | 'signal.held'
  | 'signal.handler.completed'
  | 'signal.handler.failed'
  | 'signal.handler.invoked'
  | 'signal.handler.predicate_failed'
  | 'signal.handler.predicate_matched'
  | 'signal.handler.predicate_skipped'
  | 'signal.invalid';

/** Activation boundary records emitted by runtime materializers. */
export type ActivationTraceRecordName =
  | 'activation.cycle_detected'
  | 'activation.queue'
  | 'activation.scheduled'
  | 'activation.webhook'
  | 'activation.webhook.invalid';

/** Evidence of a single trail execution, manual span, activation boundary, or signal lifecycle point. */
export interface TraceRecord {
  readonly id: string;
  readonly traceId: string;
  readonly rootId: string;
  readonly parentId?: string | undefined;
  readonly kind: 'activation' | 'signal' | 'span' | 'trail';
  readonly name: string;
  readonly trailId?: string | undefined;
  readonly surface?: SurfaceName | 'tui' | 'ws' | undefined;
  readonly intent?: 'read' | 'write' | 'destroy' | undefined;
  readonly startedAt: number;
  readonly endedAt?: number | undefined;
  readonly status: 'ok' | 'err' | 'cancelled';
  readonly errorCategory?: string | undefined;
  readonly sampled?: boolean | undefined;
  readonly permit?: z.infer<typeof tracePermitSchema> | undefined;
  readonly attrs: Readonly<Record<string, unknown>>;
}

/**
 * Minimal shape a tracing sink must satisfy.
 *
 * Kept intentionally tiny so adapters in `@ontrails/observability`,
 * `@ontrails/observability`, and user code can all satisfy it without
 * additional dependencies.
 */
export interface TraceSink {
  /**
   * Run the work that a record covers, for a tracer whose spans have to be open
   * while the work happens. Call `action` once. Trails calls `write` with the
   * completed record before `action` settles.
   *
   * Trails calls this for trails and `ctx.trace` spans. Other records mark a
   * moment and only reach `write`. `action` never rejects, and the trail keeps
   * its own result whatever this method does.
   */
  readonly enter?:
    | ((
        record: TraceRecord,
        action: () => Promise<void>
      ) => void | Promise<void>)
    | undefined;
  readonly write: (record: TraceRecord) => void | Promise<void>;
}

/** Trace context carried through trail execution via `ctx.extensions`. */
export interface TraceContext {
  readonly permit?: TraceRecord['permit'];
  readonly traceId: string;
  readonly spanId: string;
  readonly rootId: string;
  readonly sampled: boolean;
}

/** Key used to store trace context in `ctx.extensions`. */
export const TRACE_CONTEXT_KEY = '__trace_context';

/** Read trace context from trail context extensions. */
export const getTraceContext = (ctx: {
  readonly extensions?: Readonly<Record<string, unknown>> | undefined;
}): TraceContext | undefined =>
  ctx.extensions?.[TRACE_CONTEXT_KEY] as TraceContext | undefined;

// ---------------------------------------------------------------------------
// Default no-op sink + sink registry
// ---------------------------------------------------------------------------

/** No-op sink installed by default so core never crashes without configuration. */
export const NOOP_SINK: TraceSink = {
  // oxlint-disable-next-line no-empty-function -- intentional no-op
  write: () => {},
};

// oxlint-disable-next-line eslint-plugin-jest/require-hook -- module-level sink registry, not test setup
let currentSink: TraceSink = NOOP_SINK;

/**
 * Register a trace sink globally.
 *
 * All trails executed via `executeTrail` will write their completed trace
 * records to this sink, as will every `ctx.trace(label, fn)` child span.
 * Registering `undefined` or calling {@link clearTraceSink} resets back to
 * the default no-op sink.
 */
export const registerTraceSink = (sink: TraceSink | undefined): void => {
  currentSink = sink ?? NOOP_SINK;
};

const addedSinks = new Set<Pick<TraceSink, 'write'>>();

/**
 * Send every completed record to one more sink, for a host that keeps its own
 * copy.
 *
 * The app still chooses its sink with `observe` or {@link registerTraceSink},
 * and both get each record. Adding the same sink again changes nothing. An added
 * sink cannot hold a span open, so its `enter` is never called.
 *
 * @returns A function that stops sending records to this sink.
 * @example
 * ```ts
 * import { addTraceSink } from '@ontrails/core';
 *
 * const remove = addTraceSink({ write: ({ name }) => console.log(name) });
 * remove();
 * ```
 */
export const addTraceSink = (sink: Pick<TraceSink, 'write'>): (() => void) => {
  addedSinks.add(sink);
  return () => {
    addedSinks.delete(sink);
  };
};

/** Retrieve the currently registered sink (never undefined). */
export const getTraceSink = (): TraceSink => currentSink;

interface TraceCapture {
  sink: TraceSink | undefined;
}

let captures: AsyncLocalStorage<TraceCapture> | undefined;

/**
 * Observe records from a single asynchronous operation, alongside host sinks.
 * Uses Bun or Node async context only when a caller requests capture.
 * A nested capture receives its own records until its callback settles.
 *
 * @example
 * ```ts
 * import { run, withTraceCapture } from '@ontrails/core';
 * const result = await withTraceCapture(sink, () => run(graph, 'work.list', {}));
 * ```
 */
export const withTraceCapture = async <T>(
  sink: TraceSink,
  action: () => Promise<T>
): Promise<T> => {
  if (!captures) {
    const { AsyncLocalStorage: Storage } =
      loadRuntimeBuiltin('node:async_hooks');
    captures = new Storage<TraceCapture>();
  }
  const capture: TraceCapture = { sink };
  try {
    return await captures.run(capture, action);
  } finally {
    // Detached work can inherit the async context beyond the invocation.
    capture.sink = undefined;
  }
};

/** True when tracing is effectively disabled and executeTrail should skip allocation. */
export const isTracingDisabled = (sink: TraceSink = currentSink): boolean =>
  sink === NOOP_SINK &&
  addedSinks.size === 0 &&
  captures?.getStore()?.sink === undefined;

/** Reset the sink registry back to the default no-op sink. */
export const clearTraceSink = (): void => {
  currentSink = NOOP_SINK;
};

// ---------------------------------------------------------------------------
// Record + span helpers
// ---------------------------------------------------------------------------

/** Options for creating a trail-scoped {@link TraceRecord}. */
interface CreateTraceRecordOptions {
  readonly trailId: string;
  readonly traceId?: string | undefined;
  readonly parentId?: string | undefined;
  readonly rootId?: string | undefined;
  readonly surface?: TraceRecord['surface'];
  readonly intent?: TraceRecord['intent'];
  readonly sampled?: boolean | undefined;
  readonly permit?: TraceRecord['permit'];
}

interface CreateActivationTraceRecordOptions {
  readonly attrs?: Readonly<Record<string, unknown>> | undefined;
  readonly parentId?: string | undefined;
  readonly permit?: TraceRecord['permit'];
  readonly rootId?: string | undefined;
  readonly traceId?: string | undefined;
  readonly sampled?: boolean | undefined;
}

/** Create a fresh trail-kind {@link TraceRecord}. */
export const createTraceRecord = (
  options: CreateTraceRecordOptions
): TraceRecord => {
  const id = createRuntimeUuid();
  const traceId = options.traceId ?? createRuntimeUuid();

  return {
    attrs: {},
    endedAt: undefined,
    id,
    intent: options.intent,
    kind: 'trail',
    name: options.trailId,
    parentId: options.parentId,
    permit: options.permit,
    rootId: options.rootId ?? id,
    sampled: options.sampled,
    startedAt: Date.now(),
    status: 'ok',
    surface: options.surface,
    traceId,
    trailId: options.trailId,
  };
};

/** Create an activation-kind {@link TraceRecord}. */
export const createActivationTraceRecord = (
  name: ActivationTraceRecordName,
  options: CreateActivationTraceRecordOptions = {}
): TraceRecord => {
  const id = createRuntimeUuid();
  const traceId = options.traceId ?? createRuntimeUuid();

  return {
    attrs: options.attrs ?? {},
    endedAt: undefined,
    errorCategory: undefined,
    id,
    intent: undefined,
    kind: 'activation',
    name,
    parentId: options.parentId,
    permit: options.permit,
    rootId: options.rootId ?? id,
    sampled: options.sampled,
    startedAt: Date.now(),
    status: 'ok',
    surface: undefined,
    traceId,
    trailId: undefined,
  };
};

/** Build a span record from a parent trace context. */
export const createSpanRecord = (
  parent: TraceContext,
  label: string
): TraceRecord => ({
  attrs: {},
  endedAt: undefined,
  errorCategory: undefined,
  id: createRuntimeUuid(),
  intent: undefined,
  kind: 'span',
  name: label,
  parentId: parent.spanId,
  permit: parent.permit,
  rootId: parent.rootId,
  sampled: parent.sampled,
  startedAt: Date.now(),
  status: 'ok',
  surface: undefined,
  traceId: parent.traceId,
  trailId: undefined,
});

/** Build a signal lifecycle record from a parent trace context. */
export const createSignalTraceRecord = (
  parent: TraceContext,
  name: SignalTraceRecordName,
  attrs: Readonly<Record<string, unknown>> = {}
): TraceRecord => ({
  attrs,
  endedAt: undefined,
  errorCategory: undefined,
  id: createRuntimeUuid(),
  intent: undefined,
  kind: 'signal',
  name,
  parentId: parent.spanId,
  permit: parent.permit,
  rootId: parent.rootId,
  sampled: parent.sampled,
  startedAt: Date.now(),
  status: 'ok',
  surface: undefined,
  traceId: parent.traceId,
  trailId: undefined,
});

/** Use a completed record as the current trace parent for subsequent trail execution. */
export const traceContextFromRecord = (record: TraceRecord): TraceContext => ({
  permit: record.permit,
  rootId: record.rootId,
  sampled: record.sampled ?? true,
  spanId: record.id,
  traceId: record.traceId,
});

/** Mark a record as completed with timing and status. */
export const completeRecord = (
  record: TraceRecord,
  status: TraceRecord['status'],
  errorCategory?: string | undefined
): TraceRecord => ({
  ...record,
  endedAt: Date.now(),
  errorCategory,
  status,
});

/**
 * Run `action` inside the sink's {@link TraceSink.enter}, when it has one.
 *
 * The action runs exactly once and its outcome is returned unchanged, even when
 * the sink fails or never calls it.
 *
 * @example
 * ```ts
 * import { enterTraceSink } from '@ontrails/core';
 *
 * const value = await enterTraceSink(sink, record, () => Promise.resolve(1));
 * ```
 */
export const enterTraceSink = async <T>(
  sink: TraceSink,
  record: TraceRecord,
  action: () => Promise<T>
): Promise<T> => {
  if (sink.enter === undefined) {
    return await action();
  }
  let running: Promise<T> | undefined;
  const start = (): Promise<T> => {
    // The wrapper turns a throw before the promise exists into a rejection, so
    // `running` is set and the action cannot start again.
    running ??= (async () => await action())();
    return running;
  };
  try {
    await sink.enter(record, async () => {
      await Promise.allSettled([start()]);
    });
  } catch {
    // Sink failures must never affect trail result delivery.
  }
  return await start();
};

const tryWrite = async (
  sink: Pick<TraceSink, 'write'>,
  record: TraceRecord
): Promise<boolean> => {
  try {
    await Promise.resolve(sink.write(record));
    return true;
  } catch {
    // Sink failures must never affect trail result delivery.
    return false;
  }
};

/**
 * Best-effort sink write that never throws.
 *
 * Returns `true` when the sink accepted the record, `false` when the write
 * threw. Most callers can ignore the return value -- it exists so that
 * callers that hand the written record back as a parent trace context
 * (e.g. {@link writeActivationTraceRecord}) can refuse to do so when the
 * record never actually made it to storage.
 */
export const writeToSink = async (
  sink: TraceSink,
  record: TraceRecord
): Promise<boolean> => {
  const others = new Set(addedSinks);
  const capture = captures?.getStore()?.sink;
  if (capture !== undefined) {
    others.add(capture);
  }
  others.delete(sink);
  const written = await Promise.all(
    [...others].map((other) => tryWrite(other, record))
  );
  return sink === NOOP_SINK && others.size > 0
    ? written.includes(true)
    : tryWrite(sink, record);
};

/** Best-effort write for signal lifecycle records, no-op when tracing is disabled. */
export const writeSignalTraceRecord = async (
  ctx: { readonly extensions?: Readonly<Record<string, unknown>> | undefined },
  name: SignalTraceRecordName,
  attrs: Readonly<Record<string, unknown>>,
  status: TraceRecord['status'] = 'ok',
  errorCategory?: string | undefined,
  sink: TraceSink = getTraceSink()
): Promise<void> => {
  const parent = getTraceContext(ctx);
  if (parent === undefined || isTracingDisabled(sink)) {
    return;
  }
  await writeToSink(
    sink,
    completeRecord(
      createSignalTraceRecord(parent, name, attrs),
      status,
      errorCategory
    )
  );
};

/** Best-effort write for activation boundary records, no-op when tracing is disabled. */
export const writeActivationTraceRecord = async (
  name: ActivationTraceRecordName,
  attrs: Readonly<Record<string, unknown>>,
  status: TraceRecord['status'] = 'ok',
  errorCategory?: string | undefined,
  parent?: TraceContext | undefined,
  sink: TraceSink = getTraceSink()
): Promise<TraceRecord | undefined> => {
  if (isTracingDisabled(sink)) {
    return undefined;
  }
  const record = completeRecord(
    createActivationTraceRecord(name, {
      attrs,
      parentId: parent?.spanId,
      permit: parent?.permit,
      rootId: parent?.rootId,
      // Parentless activations are the root span of their trace tree. Default
      // sampled to true so the activation boundary stays consistent with
      // child trail records, which default sampled=true via
      // traceContextFromRecord. Inconsistent sampled flags within a trace
      // break filters/exporters that gate on the activation boundary.
      sampled: parent?.sampled ?? true,
      traceId: parent?.traceId,
    }),
    status,
    errorCategory
  );
  const written = await writeToSink(sink, record);
  // When the sink dropped the record we must not hand it back to callers as
  // a parent trace context -- subsequent child writes would reference an
  // activation span that never reached storage, producing broken lineage.
  return written ? record : undefined;
};
