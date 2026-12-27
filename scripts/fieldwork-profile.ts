#!/usr/bin/env bun
/**
 * Switches another repository between published `@ontrails/*` packages and
 * packages packed from a Trails checkout. Guide: docs/contributing/fieldwork-profiles.md
 */
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { readConsumer } from './fieldwork-profile/consumer.ts';
import {
  applyPlan,
  displacedOverride,
  lastProfileChange,
  restoreLast,
} from './fieldwork-profile/history.ts';
import type { Install } from './fieldwork-profile/history.ts';
import { packCheckout } from './fieldwork-profile/pack.ts';
import {
  isLocalTarball,
  planLocalProfile,
  planPublishedProfile,
} from './fieldwork-profile/plan.ts';
import type { ProfileChange, ProfilePlan } from './fieldwork-profile/plan.ts';
import { runCommand } from './fieldwork-profile/run-command.ts';

const USAGE = `Usage: bun run fieldwork:profile <profile> --root <repository> [options]

Profiles:
  local       Use packages packed from a Trails checkout, through overrides
  published   Use the npm registry again
  restore     Undo the last applied profile

Options:
  --root <dir>       Repository to change
  --apply            Write the changes and run \`bun install\`. The default only shows them
  --ref <ref>        local: pack this commit, branch or tag instead of the checkout as it is
  --trails <dir>     local: Trails checkout to pack. The default is this one
  --version <v>      published: move the declared versions to this one, or to \`latest\`
  --cache <dir>      Where packed packages and the restore history go. The default is
                     $XDG_CACHE_HOME/trails-fieldwork or ~/.cache/trails-fieldwork`;

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;

class UsageError extends Error {}

const parseOptions = (args: readonly string[]) => {
  try {
    return parseArgs({
      allowPositionals: true,
      args: [...args],
      options: {
        apply: { default: false, type: 'boolean' },
        cache: { type: 'string' },
        help: { default: false, short: 'h', type: 'boolean' },
        ref: { type: 'string' },
        root: { type: 'string' },
        trails: { type: 'string' },
        version: { type: 'string' },
      },
    });
  } catch (error) {
    throw new UsageError(
      error instanceof Error ? error.message : String(error)
    );
  }
};

type Options = ReturnType<typeof parseOptions>['values'];

const PROFILE_OPTIONS: Readonly<Record<string, readonly (keyof Options)[]>> = {
  local: ['ref', 'trails'],
  published: ['version'],
  restore: [],
};

const checkOptions = (profile: string | undefined, values: Options): void => {
  const allowed = profile === undefined ? undefined : PROFILE_OPTIONS[profile];
  if (!allowed) {
    throw new UsageError(
      profile ? `Unknown profile: ${profile}` : 'Name a profile.'
    );
  }
  for (const option of ['ref', 'trails', 'version'] as const) {
    if (values[option] !== undefined && !allowed.includes(option)) {
      throw new UsageError(`--${option} does not apply to ${profile}.`);
    }
  }
};

const resolveVersion = (root: string, requested: string): string => {
  if (requested !== 'latest' && !VERSION.test(requested)) {
    throw new UsageError(
      '--version takes `latest` or a version such as 0.9.0.'
    );
  }
  // Every Trails package has the same version, so one lookup answers for all.
  const version = runCommand(
    ['bun', 'pm', 'view', `@ontrails/core@${requested}`, 'version'],
    root
  );
  if (!VERSION.test(version)) {
    throw new Error(`The registry has no @ontrails/core@${requested}.`);
  }
  return version;
};

const shorten = (specifier: string): string =>
  isLocalTarball(specifier) ? basename(specifier) : specifier;

const describeChange = ({ field, file, from, name, to }: ProfileChange) => {
  const target = `${file} ${field} ${name}`;
  if (to === undefined) {
    return `  - ${target}: ${shorten(from ?? '')}`;
  }
  return from === undefined
    ? `  + ${target}: ${shorten(to)}`
    : `  ~ ${target}: ${shorten(from)} -> ${shorten(to)}`;
};

const quote = (value: string): string =>
  /^[\w./@:+-]+$/u.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;

const restoreCommand = (root: string, cache: string | undefined): string =>
  [
    'bun',
    join(import.meta.dir, 'fieldwork-profile.ts'),
    'restore',
    '--root',
    root,
    ...(cache === undefined ? [] : ['--cache', resolve(cache)]),
    '--apply',
  ]
    .map(quote)
    .join(' ');

const printPlan = (plan: ProfilePlan): void => {
  console.log(`Previous profile: ${plan.previous}`);
  console.log(`Next profile:     ${plan.next}`);
  console.log(
    plan.changes.length === 0 ? 'No changes.' : 'Changes to the manifests:'
  );
  for (const change of plan.changes) {
    console.log(describeChange(change));
  }
  for (const note of plan.notes) {
    console.log(`Note: ${note}`);
  }
};

const run = (args: readonly string[], install: Install | undefined): void => {
  const {
    positionals: [profile, ...extra],
    values,
  } = parseOptions(args);
  if (values.help) {
    console.log(USAGE);
    return;
  }
  checkOptions(profile, values);
  if (extra.length > 0) {
    throw new UsageError(`Unexpected argument: ${extra.join(' ')}`);
  }
  if (!values.root) {
    throw new UsageError('--root is required.');
  }
  const cacheRoot = values.cache
    ? resolve(values.cache)
    : join(
        process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache'),
        'trails-fieldwork'
      );
  const consumer = readConsumer(resolve(values.root));
  const target = { cacheRoot, install, root: consumer.root };
  const preview = 'Nothing was changed. Add --apply to do this.';

  if (profile === 'restore') {
    const last = lastProfileChange(target);
    if (!last) {
      throw new Error(`No applied profile is recorded for ${consumer.root}.`);
    }
    console.log(`Previous profile: ${last.next}`);
    console.log(`Next profile:     ${last.previous}`);
    if (values.apply) {
      restoreLast(target);
    }
    console.log(
      values.apply ? 'Restored the manifests and the lockfile.' : preview
    );
    return;
  }

  const plan =
    profile === 'local'
      ? planLocalProfile(
          consumer,
          packCheckout({
            cacheRoot,
            checkout: resolve(values.trails ?? join(import.meta.dir, '..')),
            ref: values.ref,
          })
        )
      : planPublishedProfile(
          consumer,
          values.version === undefined
            ? undefined
            : resolveVersion(consumer.root, values.version),
          (name) => displacedOverride(target, name)
        );
  printPlan(plan);
  if (plan.changes.length === 0) {
    return;
  }
  if (!values.apply) {
    console.log(preview);
    return;
  }
  console.log(
    `Roll back with:   ${restoreCommand(consumer.root, values.cache)}`
  );
  applyPlan(plan, target);
  console.log('Applied, and `bun install` finished.');
};

export const runFieldworkProfileCli = (
  args: readonly string[],
  install?: Install
): number => {
  try {
    run(args, install);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    if (error instanceof UsageError) {
      console.error(USAGE);
      return 2;
    }
    return 1;
  }
};

if (import.meta.main) {
  process.exit(runFieldworkProfileCli(process.argv.slice(2)));
}
