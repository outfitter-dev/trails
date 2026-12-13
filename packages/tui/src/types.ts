import type { AnyTrail, Result, Topo } from '@ontrails/core';
import type { z } from 'zod';

/** Input accepted by a trail's authored Zod schema. */
export type TuiTrailInput<T extends AnyTrail> = z.input<T['input']>;

/** Output returned by a trail implementation. */
export type TuiTrailOutput<T extends AnyTrail> = T extends {
  readonly output?: z.ZodType<infer O> | undefined;
}
  ? O
  : unknown;

/** Per-invocation values a view may safely vary. Surface identity and permit stay surface-owned. */
export interface TuiInvokeOptions {
  readonly abortSignal?: AbortSignal | undefined;
  readonly requestId?: string | undefined;
}

/** A typed, renderer-independent invocation boundary for one trail. */
export interface TuiTrailAction<T extends AnyTrail = AnyTrail> {
  readonly id: T['id'];
  readonly input: T['input'];
  readonly intent: T['intent'];
  readonly trail: T;
  readonly invoke: (
    input: TuiTrailInput<T>,
    options?: TuiInvokeOptions
  ) => Promise<Result<TuiTrailOutput<T>, Error>>;
}

/** A command-palette entry derived from a visible trail contract. */
export interface TuiPaletteEntry<T extends AnyTrail = AnyTrail> {
  readonly action: TuiTrailAction<T>;
  readonly description?: string | undefined;
  readonly id: string;
  readonly label: string;
  readonly section?: string | undefined;
  readonly shortcut?: string | undefined;
  readonly tab?: string | undefined;
  readonly view?: string | undefined;
}

/** Renderer-independent TUI rendering of a topo. */
export interface TuiSurface {
  readonly actions: readonly TuiTrailAction[];
  readonly graph: Topo;
  readonly palette: readonly TuiPaletteEntry[];
}

/** Minimal headless-compatible terminal input port. */
export interface TuiInput {
  readonly read: () => Promise<string | Uint8Array | null>;
}

/** Minimal headless-compatible terminal output port. */
export interface TuiOutput {
  readonly write: (chunk: string | Uint8Array) => void | Promise<void>;
}

/** Renderer-neutral mount options shared by frame and retained runtimes. */
export interface TuiAdapterMountOptions {
  readonly input?: TuiInput | undefined;
  readonly output?: TuiOutput | undefined;
}

/** Optional agent-facing controls exposed by an adapter session. */
export interface TuiAgentHooks<TSnapshot = unknown, TAction = unknown> {
  readonly act: (action: TAction) => void | Promise<void>;
  readonly inspect: () => TSnapshot | Promise<TSnapshot>;
}

/** A mounted renderer session with explicit run, invalidation, stop, and teardown lanes. */
export interface TuiAdapterSession<TSnapshot = unknown, TAction = unknown> {
  readonly agent?: TuiAgentHooks<TSnapshot, TAction> | undefined;
  readonly invalidate: () => void;
  readonly runLoop: () => Promise<void>;
  /** Request exit. On success, runLoop must settle before the session can unmount. */
  readonly stop: (
    reason?: 'SIGINT' | 'SIGTERM' | 'normal'
  ) => void | Promise<void>;
  readonly unmount: () => void | Promise<void>;
}

/** Adapter contract implemented by renderer-specific TUI packages. */
export interface TuiAdapter<TSnapshot = unknown, TAction = unknown> {
  readonly name: string;
  readonly mount: (
    surface: TuiSurface,
    options?: TuiAdapterMountOptions
  ) =>
    | TuiAdapterSession<TSnapshot, TAction>
    | Promise<TuiAdapterSession<TSnapshot, TAction>>;
}
