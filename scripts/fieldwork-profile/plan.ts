import { isPlainObject } from '@ontrails/core';
import { basename, dirname } from 'node:path';

import { installDeclarations, peerNames } from './consumer.ts';
import type { Consumer } from './consumer.ts';
import { packageClosure } from './pack.ts';
import type { PackedCheckout } from './pack.ts';

/** One value that a profile adds, replaces or removes in a manifest. */
export interface ProfileChange {
  readonly field: string;
  readonly file: string;
  readonly from?: string | undefined;
  readonly name: string;
  readonly to?: string | undefined;
}

/** What a profile would change. The new text of each manifest is ready to write. */
export interface ProfilePlan {
  readonly changes: readonly ProfileChange[];
  readonly files: readonly {
    readonly after: string;
    readonly before: string;
    readonly file: string;
  }[];
  readonly next: string;
  readonly notes: readonly string[];
  readonly previous: string;
}

/** Bins that fieldwork runs, so their packages get an override in every local profile. */
const TOOL_PACKAGES = ['@ontrails/trails', '@ontrails/warden'];

const SIMPLE_RANGE = /^(?<prefix>[\^~]?)\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;

const isTrailsName = (name: string): boolean => name.startsWith('@ontrails/');

/** True for an override that a local profile wrote. */
export const isLocalTarball = (specifier: unknown): specifier is string =>
  typeof specifier === 'string' &&
  specifier.startsWith('file:') &&
  specifier.endsWith('.tgz');

const trailsDeclarations = (consumer: Consumer) =>
  installDeclarations(consumer).flatMap(({ declarations, field, file }) =>
    Object.entries(declarations).flatMap(([name, specifier]) => {
      if (
        typeof specifier === 'string' &&
        specifier.startsWith('npm:@ontrails/')
      ) {
        throw new Error(
          `${file} ${field}.${name} is an alias (${specifier}). Declare the package under its own name first.`
        );
      }
      return isTrailsName(name) && !consumer.localNames.has(name)
        ? [{ declarations, field, file, name, specifier: String(specifier) }]
        : [];
    })
  );

/** The repository's `overrides`, created when missing, with only plain Trails entries. */
const readOverrides = (consumer: Consumer): Record<string, unknown> => {
  const [{ manifest }] = consumer.manifests;
  const { overrides = {}, resolutions } = manifest;
  if (!isPlainObject(overrides)) {
    throw new Error('`overrides` in package.json must be an object.');
  }
  if (JSON.stringify(resolutions ?? {}).includes('@ontrails/')) {
    throw new Error(
      '`resolutions` in package.json names Trails packages, and it competes with `overrides`. Move those entries to `overrides` first.'
    );
  }
  for (const [name, specifier] of Object.entries(overrides)) {
    const isPlain = isTrailsName(name) && typeof specifier === 'string';
    if (
      !isPlain &&
      `${name} ${JSON.stringify(specifier)}`.includes('@ontrails/')
    ) {
      throw new Error(
        `\`overrides.${name}\` in package.json is nested or uses a selector. Only entries such as \`"@ontrails/core": "0.9.0"\` are supported.`
      );
    }
  }
  return overrides;
};

const describeProfile = (consumer: Consumer): string => {
  const tarball = Object.values(readOverrides(consumer)).find(isLocalTarball);
  if (tarball) {
    return `local-tarball (${basename(dirname(tarball))})`;
  }
  const ranges = new Set(
    trailsDeclarations(consumer)
      .map(({ specifier }) => specifier)
      .filter((specifier) => !specifier.startsWith('catalog:'))
  );
  return `published (${[...ranges].toSorted().join(', ') || 'no Trails packages declared'})`;
};

const setOverrides = (
  consumer: Consumer,
  desired: (name: string, current: string | undefined) => string | undefined,
  names: readonly string[]
): readonly ProfileChange[] => {
  const [{ file, manifest }] = consumer.manifests;
  const overrides = readOverrides(consumer);
  const current = Object.keys(overrides).filter(isTrailsName);
  const changes: ProfileChange[] = [];
  for (const name of new Set([...current, ...names])) {
    const from = overrides[name] as string | undefined;
    const to = desired(name, from);
    if (to === from) {
      continue;
    }
    if (to === undefined) {
      Reflect.deleteProperty(overrides, name);
    } else {
      overrides[name] = to;
    }
    changes.push({ field: 'overrides', file, from, name, to });
  }
  if (Object.keys(overrides).length === 0) {
    Reflect.deleteProperty(manifest, 'overrides');
  } else {
    manifest['overrides'] = overrides;
  }
  return changes;
};

const serialize = (before: string, manifest: object): string => {
  const indent = /^[ \t]+(?=")/mu.exec(before)?.[0] ?? '  ';
  const end = before.endsWith('\n') ? '\n' : '';
  return `${JSON.stringify(manifest, null, indent)}${end}`;
};

const finish = (
  consumer: Consumer,
  plan: Omit<ProfilePlan, 'files'>
): ProfilePlan => {
  const changed = new Set(plan.changes.map(({ file }) => file));
  return {
    ...plan,
    files: consumer.manifests
      .filter(({ file }) => changed.has(file))
      .map(({ before, file, manifest }) => ({
        after: serialize(before, manifest),
        before,
        file,
      })),
  };
};

/** Point every Trails package the repository can install at one packed checkout. */
export const planLocalProfile = (
  consumer: Consumer,
  packed: PackedCheckout
): ProfilePlan => {
  const previous = describeProfile(consumer);
  const declared = new Set(
    trailsDeclarations(consumer).map(({ name }) => name)
  );
  const { missing, names } = packageClosure(packed, [
    ...declared,
    ...peerNames(consumer).filter(
      (name) => isTrailsName(name) && !consumer.localNames.has(name)
    ),
    ...TOOL_PACKAGES,
  ]);
  if (missing.length > 0) {
    throw new Error(
      `The Trails checkout at ${packed.key} has no public package named ${missing.join(', ')}.`
    );
  }
  const closure = new Set(names);
  const changes = setOverrides(
    consumer,
    (name, current) => {
      const entry = closure.has(name) ? packed.packages.get(name) : undefined;
      if (entry) {
        return `file:${entry.tarball}`;
      }
      return isLocalTarball(current) ? undefined : current;
    },
    names
  );
  const undeclared = TOOL_PACKAGES.filter((name) => !declared.has(name));
  return finish(consumer, {
    changes,
    next: `local-tarball (${packed.key})`,
    notes: [
      `The packed packages are in ${packed.directory}.`,
      'The overrides hold paths on this machine. Do not commit package.json or bun.lock while this profile is active.',
      ...undeclared.map(
        (name) =>
          `${name} is not a dependency of this repository, so its command is not installed. To test it, run \`bun add -d ${name}\` after you apply the profile.`
      ),
    ],
    previous,
  });
};

/**
 * Return to the npm registry. Without a version, the declared ranges decide, and
 * the overrides that a local profile replaced come back through `displaced`. With
 * one, the ranges move to it and keep their `^` or `~`.
 */
export const planPublishedProfile = (
  consumer: Consumer,
  version: string | undefined,
  displaced: (name: string) => string | undefined
): ProfilePlan => {
  const previous = describeProfile(consumer);
  const changes = [
    ...setOverrides(
      consumer,
      (name, current) => {
        if (version !== undefined) {
          return;
        }
        return isLocalTarball(current) ? displaced(name) : current;
      },
      []
    ),
  ];
  for (const { declarations, field, file, name, specifier } of version ===
  undefined
    ? []
    : trailsDeclarations(consumer)) {
    if (specifier.startsWith('catalog:')) {
      // The catalog entry itself is one of the declarations.
      continue;
    }
    const range = SIMPLE_RANGE.exec(specifier);
    if (!range) {
      throw new Error(
        `${file} ${field}.${name} is ${specifier}. Only exact, \`^\` and \`~\` versions can move to ${version}.`
      );
    }
    const to = `${range.groups?.['prefix'] ?? ''}${version}`;
    if (to !== specifier) {
      declarations[name] = to;
      changes.push({ field, file, from: specifier, name, to });
    }
  }
  return finish(consumer, {
    changes,
    next: describeProfile(consumer),
    notes: [],
    previous,
  });
};
