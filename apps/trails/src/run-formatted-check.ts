import type { ActionResultContext } from '@ontrails/cli';
import { deriveOutputMode } from '@ontrails/cli';

interface FormattedCheckResultValue {
  readonly formatted: string;
  /** Present on checks. */
  readonly passed?: boolean;
  /** Present on `deploy` and `add.deploy`, where a `handoff` did nothing. */
  readonly status?: string;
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
    (typeof candidate['passed'] === 'boolean' ||
      typeof candidate['status'] === 'string')
  );
};

const wantsStructuredOutput = (ctx: ActionResultContext): boolean =>
  deriveOutputMode(ctx.flags, ctx.topoName).mode !== 'text';

/** Trails that print `formatted` and can fail the command without an error. */
const formattedCheckTrails = new Set([
  'adapter.check',
  'add.deploy',
  'deploy',
  'deploy.check',
]);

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

  process.exitCode =
    value.passed === false || value.status === 'handoff' ? 1 : 0;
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
