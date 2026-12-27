/** The file changes `trails add deploy` makes to an app. */

import {
  isPlainObject,
  NotFoundError,
  Result,
  ValidationError,
} from '@ontrails/core';
import type { DeployScaffold, DeployScaffoldApp } from '@ontrails/deploy';

import type { ProjectFileChanges } from '../project-files.js';
import { ontrailsPackageRange } from '../versions.js';
import { addOverlaysToSource } from './app-overlays-source.js';
import type { OverlayImport } from './app-overlays-source.js';
import { deriveDeployAdditions } from './create-deploy.js';
import type {
  DeployAdditions,
  DeployScaffoldProvider,
} from './create-deploy.js';
import { parsePackageJson } from './scaffold-json.js';

/** The app being set up. */
export interface AddDeployApp {
  readonly appRoot: string;
  /** The app's id in a workspace, however it was selected. */
  readonly configuredAppId: string | undefined;
  /** The absolute `--root-dir` of this run, which bounds config discovery. */
  readonly explicitRoot: string | undefined;
  readonly facts: DeployScaffoldApp;
  /** Whether the app or its workspace already installs the Trails CLI. */
  readonly hasCli: boolean;
  readonly missingOverlays: readonly OverlayImport[];
  readonly projectRoot: string;
  readonly scaffold: DeployScaffold;
  /** Directories whose installed tools the app uses, nearest first. */
  readonly toolRoots: readonly string[];
  /** Where `bunx trails` finds the installed CLI once the setup is done. */
  readonly trailsRoot: string;
}

/** What one part of the setup changed, and what it left to the owner. */
export interface SetupStep {
  readonly created?: readonly string[];
  readonly guidance?: readonly string[];
  readonly updated?: readonly string[];
}

type StepResult = Result<SetupStep, Error>;

const toRecord = (value: unknown): Record<string, unknown> =>
  isPlainObject(value) ? { ...value } : {};

const isSorted = (names: readonly string[]): boolean =>
  names.every((name, index) => index === 0 || (names[index - 1] ?? '') <= name);

/** Add entries to a package.json map. A sorted map stays sorted. */
const addEntries = (
  current: Readonly<Record<string, unknown>>,
  additions: Readonly<Record<string, unknown>>
): Record<string, unknown> => {
  const merged = { ...current, ...additions };
  return isSorted(Object.keys(current))
    ? Object.fromEntries(
        Object.keys(merged)
          .toSorted()
          .map((name) => [name, merged[name]])
      )
    : merged;
};

/** Rewrite an owner's package.json with the indentation it already has. */
const stringifyLike = (source: string, manifest: object): string => {
  const indent = /^[^\S\n]+(?=")/m.exec(source)?.[0] ?? 2;
  return `${JSON.stringify(manifest, null, indent)}\n`;
};

/** Use the range the app already has for Trails, so the versions match. */
const alignTrailsRange = (
  dependencies: Readonly<Record<string, string>>,
  installed: Readonly<Record<string, unknown>>
): Record<string, string> => {
  const range = installed['@ontrails/core'];
  // A `file:` or `catalog:` range names one package, so it cannot be shared.
  return typeof range === 'string' && /^(?:workspace:|[~^]?\d)/.test(range)
    ? Object.fromEntries(Object.keys(dependencies).map((name) => [name, range]))
    : { ...dependencies };
};

const omitKeys = <T>(
  record: Readonly<Record<string, T>>,
  present: Readonly<Record<string, unknown>>
): Record<string, T> =>
  Object.fromEntries(
    Object.entries(record).filter(([name]) => !(name in present))
  );

const parseManifest = (
  source: string
): Result<Record<string, unknown>, Error> => {
  try {
    const manifest = parsePackageJson(source);
    return isPlainObject(manifest)
      ? Result.ok(manifest)
      : Result.err(new ValidationError('package.json must be an object.'));
  } catch (error) {
    return Result.err(
      new ValidationError('Unable to read package.json before adding deploy.', {
        cause: error instanceof Error ? error : new Error(String(error)),
      })
    );
  }
};

const updateManifest = (
  changes: ProjectFileChanges,
  additions: DeployAdditions,
  hasCli: boolean
): StepResult => {
  const source = changes.read('package.json');
  if (source.isErr()) {
    return source;
  }
  if (source.value === undefined) {
    return Result.err(
      new NotFoundError(
        'The app has no package.json, so its deploy packages have no place to go.'
      )
    );
  }
  const parsed = parseManifest(source.value);
  if (parsed.isErr()) {
    return parsed;
  }
  const manifest = parsed.value;
  const dependencies = toRecord(manifest['dependencies']);
  const devDependencies = toRecord(manifest['devDependencies']);
  const scripts = toRecord(manifest['scripts']);
  const installed = { ...dependencies, ...devDependencies };
  const runtime = omitKeys(
    alignTrailsRange(additions.dependencies, installed),
    dependencies
  );
  const missing = {
    // A Worker needs these at runtime, so a development install moves over
    // with the range the app already chose.
    dependencies: Object.fromEntries(
      Object.entries(runtime).map(([name, range]) => [
        name,
        devDependencies[name] ?? range,
      ])
    ),
    devDependencies: omitKeys(
      {
        ...additions.devDependencies,
        // The deploy script runs the app's own `trails`.
        ...(hasCli
          ? {}
          : alignTrailsRange(
              { '@ontrails/trails': ontrailsPackageRange },
              installed
            )),
      },
      installed
    ),
    scripts: omitKeys(additions.scripts, scripts),
  };
  const guidance = Object.entries(additions.scripts)
    .filter(([name, command]) => name in scripts && scripts[name] !== command)
    .map(
      ([name, command]) =>
        `package.json already has a \`${name}\` script. Trails deploys with \`${command}\`.`
    );
  if (
    Object.values(missing).every((added) => Object.keys(added).length === 0)
  ) {
    return Result.ok({ guidance });
  }
  const written = changes.write(
    'package.json',
    stringifyLike(source.value, {
      ...manifest,
      dependencies: addEntries(dependencies, missing.dependencies),
      devDependencies: addEntries(
        omitKeys(devDependencies, runtime),
        missing.devDependencies
      ),
      scripts: addEntries(scripts, missing.scripts),
    })
  );
  return written.isErr()
    ? written
    : Result.ok({ guidance, updated: ['package.json'] });
};

const updateOverlays = (
  changes: ProjectFileChanges,
  { facts, missingOverlays }: AddDeployApp
): StepResult => {
  if (missingOverlays.length === 0) {
    return Result.ok({});
  }
  const { path } = facts.module;
  const source = changes.read(path);
  if (source.isErr()) {
    return source;
  }
  const updated =
    source.value === undefined
      ? undefined
      : addOverlaysToSource(source.value, missingOverlays);
  if (updated === undefined) {
    const imports = missingOverlays
      .map(({ from, name }) => `\`${name}\` from ${from}`)
      .join(' and ');
    return Result.ok({
      guidance: [
        `${path} has a \`trailsOverlays\` that Trails cannot edit safely. Add ${imports} to it, or the app cannot deploy.`,
      ],
    });
  }
  const written = changes.write(path, updated);
  return written.isErr() ? written : Result.ok({ updated: [path] });
};

const updateGitignore = (
  changes: ProjectFileChanges,
  lines: readonly string[]
): StepResult => {
  const source = changes.read('.gitignore');
  if (source.isErr()) {
    return source;
  }
  const current = source.value ?? '';
  const present = new Set(current.split('\n').map((line) => line.trim()));
  // Git obeys the last line that matches, so an exception (`!`) that is already
  // there has to be repeated after a pattern added below it.
  const missing = lines.filter(
    (line, index) =>
      !present.has(line) ||
      (line.startsWith('!') && !present.has(lines[index - 1] ?? line))
  );
  if (missing.length === 0) {
    return Result.ok({});
  }
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  const written = changes.write(
    '.gitignore',
    `${current}${separator}${missing.join('\n')}\n`
  );
  if (written.isErr()) {
    return written;
  }
  return Result.ok(
    source.value === undefined
      ? { created: ['.gitignore'] }
      : { updated: ['.gitignore'] }
  );
};

const createFiles = (
  changes: ProjectFileChanges,
  { files }: DeployAdditions
): StepResult => {
  const created: string[] = [];
  const guidance: string[] = [];
  for (const [path, content] of files) {
    const current = changes.read(path);
    if (current.isErr()) {
      return current;
    }
    if (current.value === undefined) {
      const staged = changes.create(path, content);
      if (staged.isErr()) {
        return staged;
      }
      created.push(path);
    } else {
      guidance.push(
        `${path} was kept as it was. Check that it does what the new deploy files expect.`
      );
    }
  }
  return Result.ok({ created, guidance });
};

/** Say what an existing config still lacks. A dry run has no converted one yet. */
const explainConfig = (
  changes: ProjectFileChanges,
  { configFile, deriveConfigFollowUp }: DeployScaffold
): StepResult =>
  changes.read(configFile).map((source = '') => {
    const followUp = deriveConfigFollowUp(source);
    return { guidance: followUp === undefined ? [] : [followUp] };
  });

/** Whether the app has the provider's config, or will once a migration ran. */
export type ConfigState = 'absent' | 'migrated' | 'present';

export const stageSetup = (
  changes: ProjectFileChanges,
  app: AddDeployApp,
  provider: DeployScaffoldProvider,
  config: ConfigState
): Result<Required<SetupStep>, Error> => {
  const hasConfig = config !== 'absent';
  // The Worker test covers the new entry, so it goes only where that does.
  const additions = deriveDeployAdditions(provider, app.facts, {
    tests: !hasConfig,
  });
  const steps = [
    ...(hasConfig ? [] : [() => createFiles(changes, additions)]),
    () => updateManifest(changes, additions, app.hasCli),
    () => updateOverlays(changes, app),
    () => updateGitignore(changes, additions.gitignore),
    ...(hasConfig ? [() => explainConfig(changes, app.scaffold)] : []),
  ];
  const done: SetupStep[] = [];
  for (const step of steps) {
    const result = step();
    if (result.isErr()) {
      return result;
    }
    done.push(result.value);
  }
  return Result.ok({
    created: done.flatMap(({ created = [] }) => created),
    guidance: done.flatMap(({ guidance = [] }) => guidance),
    updated: done.flatMap(({ updated = [] }) => updated),
  });
};
