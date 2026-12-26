/**
 * Plain text output for the commands people run by hand in a new project.
 *
 * `--json` and `--jsonl` bypass these and print the trail's output unchanged.
 */

import { relative } from 'node:path';

import { output, textRenderer } from '@ontrails/cli';
import type { ActionResultContext, CliTextRendererMap } from '@ontrails/cli';
import { wayfindOverviewTrail } from '@ontrails/topography';

import { addSurface } from './trails/add-surface.js';
import { createTrail } from './trails/create.js';
import { wayfindTrail } from './trails/wayfind.js';

const isDryRun = (ctx: ActionResultContext): boolean =>
  ctx.flags['dryRun'] === true || ctx.flags['dry-run'] === true;

const formatList = (items: readonly string[]): string[] =>
  items.map((item) => `  ${item}`);

const formatCount = (count: number, noun: string): string =>
  `${count.toString()} ${count === 1 ? noun : `${noun}s`}`;

/** Format a wayfind result as an overview, or nothing when it is another view. */
const formatOverview = (
  view: string,
  mode: string,
  value: unknown
): string | undefined => {
  const parsed =
    view === 'overview'
      ? wayfindOverviewTrail.output?.safeParse(value)
      : undefined;
  if (parsed?.success !== true) {
    return undefined;
  }
  const { counts, drift, source, workspace } = parsed.data;
  const rows: readonly (readonly [string, number])[] = [
    ['Trails', counts.trails],
    ['Examples', counts.examples],
    ['Resources', counts.resources],
    ['Signals', counts.signals],
    ['Entities', counts.entities],
    ['Trailheads', counts.trailheads],
    ['Versions', counts.versions],
    ...(workspace === null
      ? []
      : ([['ID collisions', workspace.collisionCount]] as const)),
  ];
  const width = Math.max(...rows.map(([label]) => label.length));
  const location = source.path && relative(process.cwd(), source.path);
  return [
    ...rows.map(
      ([label, count]) => `${label.padEnd(width)}  ${count.toString()}`
    ),
    '',
    `Source: ${location ? `${location} (${mode})` : mode}`,
    `Drift: ${drift.status}`,
  ].join('\n');
};

/** Text output for the operator CLI, keyed by trail ID. */
export const trailsTextRenderers: CliTextRendererMap = {
  [addSurface.id]: textRenderer(addSurface, (result, ctx) => {
    if (result.created === null) {
      return [
        'The surface entry file already exists.',
        ...result.guidance,
      ].join('\n');
    }
    return isDryRun(ctx)
      ? `Would create ${result.created}. Nothing was written.`
      : [`Created ${result.created}.`, ...result.guidance].join('\n');
  }),
  [createTrail.id]: textRenderer(createTrail, (result) => {
    if (result.dryRun) {
      return [
        `Would create ${result.name} in ${result.dir}. Nothing was written.`,
        ...formatList(
          result.plannedOperations.map((operation) => {
            switch (operation.kind) {
              case 'rename': {
                return `rename ${operation.from} to ${operation.to}`;
              }
              default: {
                return `${operation.kind} ${operation.path}`;
              }
            }
          })
        ),
      ].join('\n');
    }
    return [
      `Created ${result.name} in ${result.dir} (${formatCount(result.created.length, 'file')}).`,
      ...formatList(result.created),
      '',
      ...result.guidance,
    ].join('\n');
  }),
  [wayfindTrail.id]: textRenderer(wayfindTrail, (result) => {
    // The overview has no text for facts asked for with `--include`.
    const overview =
      result.includes === undefined
        ? formatOverview(result.view, result.source, result.result)
        : undefined;
    if (overview === undefined) {
      output(result, 'text');
    }
    return overview;
  }),
};
