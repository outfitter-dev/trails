import type { ActionResultContext } from '@ontrails/cli';
import { deriveOutputMode } from '@ontrails/cli';

interface FormattedCheckResultValue {
  readonly formatted: string;
  readonly passed: boolean;
}

const isFormattedCheckResultValue = (
  value: unknown
): value is FormattedCheckResultValue => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['formatted'] === 'string' &&
    typeof candidate['passed'] === 'boolean'
  );
};

const wantsStructuredOutput = (ctx: ActionResultContext): boolean =>
  deriveOutputMode(ctx.flags, ctx.topoName).mode !== 'text';

/** Checks that report findings as data and fail the command when any block. */
const formattedCheckTrails = new Set(['adapter.check', 'deploy.check']);

const isFormattedCheckTrail = (ctx: ActionResultContext): boolean =>
  formattedCheckTrails.has(ctx.trail.id);

const readFormattedCheckResultValue = (
  ctx: ActionResultContext
): FormattedCheckResultValue | undefined => {
  if (!isFormattedCheckTrail(ctx) || ctx.result.isErr()) {
    return undefined;
  }

  return isFormattedCheckResultValue(ctx.result.value)
    ? ctx.result.value
    : undefined;
};

export const applyFormattedCheckExitCode = (
  ctx: ActionResultContext
): boolean => {
  if (!isFormattedCheckTrail(ctx)) {
    return false;
  }

  if (ctx.result.isErr()) {
    process.exitCode = 1;
    return true;
  }

  const value = readFormattedCheckResultValue(ctx);
  if (!value) {
    return false;
  }

  process.exitCode = value.passed ? 0 : 1;
  return true;
};

export const tryFormattedCheckOutput = (ctx: ActionResultContext): boolean => {
  const value = readFormattedCheckResultValue(ctx);
  if (!value) {
    return false;
  }

  applyFormattedCheckExitCode(ctx);
  if (wantsStructuredOutput(ctx)) {
    return false;
  }

  if (value.formatted.length > 0) {
    process.stdout.write(`${value.formatted}\n`);
  }
  return true;
};
