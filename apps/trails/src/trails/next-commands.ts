/** The commands a trail suggests running after it, as data for every surface. */

import { z } from 'zod';

export const nextCommandSchema = z.object({
  command: z.string().describe('Shell command, to run in cwd'),
  cwd: z.string().describe('Absolute directory to run it in'),
  needsPerson: z
    .boolean()
    .describe('Whether a person has to do it or agree to it first'),
  reason: z.string(),
});

/** One command to run next, where, and why. */
export type NextCommand = z.output<typeof nextCommandSchema>;

/** Quote a value for a POSIX shell, but only when it needs it. */
export const quote = (value: string): string =>
  /^[\w./@:=^-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;

/** The command as a person in `from` would type it. */
export const formatNextCommand = (
  { command, cwd }: NextCommand,
  from: string
): string => (cwd === from ? command : `cd ${quote(cwd)} && ${command}`);

/** A local development permit for one scope, as a command-line flag. */
export const formatPermitFlag = (scope: string): string =>
  `--permit '{"actors":[],"id":"local-dev","scopes":["${scope}"]}'`;
