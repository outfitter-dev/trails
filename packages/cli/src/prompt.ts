/**
 * Surface-agnostic input resolution contracts for CLI commands.
 *
 * The core CLI package does not depend on any concrete prompt library.
 * Callers can provide a resolver that gathers missing input however they want
 * (Clack, forms, conversational UI, or no prompting at all).
 */

import type { Field } from '@ontrails/core';

import { deriveOutputMode } from './output.js';

/**
 * Options passed to an input resolver.
 *
 * `isTTY` is provided so callers can override interactivity in tests.
 */
export interface ResolveInputOptions {
  readonly isTTY?: boolean | undefined;
  /** Explicitly disabled, including structured and quiet output modes. */
  readonly noInput?: boolean | undefined;
}

/**
 * A resolver that fills in missing values for derived schema fields.
 *
 * The resolver receives the current input as field-name keyed values and
 * returns a merged record with any newly gathered answers.
 */
export type InputResolver = (
  fields: readonly Field[],
  provided: Record<string, unknown>,
  options?: ResolveInputOptions
) => Promise<Record<string, unknown>>;

/**
 * Return whether parsed CLI state disables all input prompts.
 *
 * @example
 * ```ts
 * import { isInputPromptDisabled } from '@ontrails/cli';
 *
 * isInputPromptDisabled({ 'no-input': true }, 'demo'); // true
 * ```
 */
export const isInputPromptDisabled = (
  flags: Record<string, unknown>,
  topoName: string
): boolean =>
  flags['noInput'] === true ||
  flags['no-input'] === true ||
  flags['quiet'] === true ||
  deriveOutputMode(flags, topoName).mode !== 'text';

/**
 * Default passthrough resolver for non-interactive execution.
 *
 * @example
 * ```ts
 * import { passthroughResolver } from '@ontrails/cli';
 *
 * const resolved = await passthroughResolver([], { name: 'Ada' });
 * // resolved.name === 'Ada'
 * ```
 */
export const passthroughResolver: InputResolver = async (_fields, provided) =>
  await provided;

/**
 * Shared TTY check for resolver implementations.
 *
 * @example
 * ```ts
 * import { isInteractive } from '@ontrails/cli';
 *
 * const canPrompt = isInteractive({ isTTY: true });
 * // canPrompt === true
 * ```
 */
export const isInteractive = (options?: ResolveInputOptions): boolean =>
  options?.noInput !== true &&
  (options?.isTTY ??
    (process.stdin.isTTY === true && process.stdout.isTTY === true));

export type { Field };
