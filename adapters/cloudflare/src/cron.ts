/**
 * Mirrors core's cron normalization (`packages/core/src/schedule.ts:41-42`):
 * trimmed, single-spaced fields, so a firing cron compares equal to the
 * schedule that declared it however either was spelled.
 */
export const normalizeCron = (cron: string): string =>
  cron.trim().replaceAll(/\s+/g, ' ');

/** Shared runtime/deploy constraints imposed by Workers Cron Triggers. */
export const isCloudflareCronUtc = (timezone: string | undefined): boolean =>
  timezone === undefined || timezone === 'UTC' || timezone === 'Etc/UTC';

export const hasCloudflareWildcardWeekday = (cron: string): boolean =>
  normalizeCron(cron).split(' ')[4] === '*';
