/**
 * Shell completion infrastructure for the `trails` CLI.
 *
 * The completion model is a two-part system:
 *
 *  1. A small, static **shell script** registered with the user's shell. The
 *     script's only job is to invoke the binary's internal completion subcommand
 *     (`trails completions __complete`) with the partial argv at tab-press time
 *     and feed the resulting lines back to the shell.
 *  2. A dynamic **`__complete` trail** that parses the partial argv and emits
 *     a sorted list of suggestions (e.g. trail IDs).
 *
 * This split keeps the shell-side script tiny and standardish (no rich shell
 * DSL), while the heavy lifting stays in TypeScript where it can reuse
 * Config-owned app identities and live topos for accurate suggestions.
 */

import {
  deriveStructuredTrailExamples,
  RecoverableCompletionError,
  Result,
  ValidationError,
} from '@ontrails/core';
import { readTrailsProjectIdentity } from '@ontrails/config/workspace';

import { tryLoadFreshAppLease } from './trails/load-app.js';

interface CompletionApp {
  readonly configured: boolean;
  readonly id: string;
  readonly modulePath: string | undefined;
  readonly rootDir: string;
}

interface UnavailableCompletionApp {
  readonly appId: string;
  readonly error: Error;
}

interface CompletionOwnershipView {
  readonly owners: ReadonlyMap<string, readonly string[]>;
  readonly unavailableApps: readonly UnavailableCompletionApp[];
}

const completionApps = async (
  workspaceRoot: string,
  selectedAppId?: string | undefined,
  selectedModulePath?: string | undefined
): Promise<readonly CompletionApp[]> => {
  const identity = await readTrailsProjectIdentity({
    boundaryDir: workspaceRoot,
    startDir: workspaceRoot,
  });
  return identity.workspace === undefined
    ? [
        {
          configured: false,
          id: 'standalone',
          modulePath: selectedModulePath,
          rootDir: identity.rootDir,
        },
      ]
    : identity.apps
        .filter(
          (app) => selectedAppId === undefined || app.id === selectedAppId
        )
        .map((app) => ({
          configured: true,
          id: app.id,
          modulePath:
            app.id === selectedAppId && selectedModulePath !== undefined
              ? selectedModulePath
              : app.entry,
          rootDir: app.rootDir,
        }));
};

const completionOwners = async (
  workspaceRoot: string,
  trailId?: string | undefined,
  selectedAppId?: string | undefined,
  selectedModulePath?: string | undefined
): Promise<CompletionOwnershipView> => {
  const owners = new Map<string, string[]>();
  const unavailableApps: UnavailableCompletionApp[] = [];
  for (const app of await completionApps(
    workspaceRoot,
    selectedAppId,
    selectedModulePath
  )) {
    const loaded = await tryLoadFreshAppLease(app.modulePath, app.rootDir);
    if (loaded.isErr()) {
      unavailableApps.push({ appId: app.id, error: loaded.error });
      continue;
    }
    const lease = loaded.value;
    try {
      if (app.configured && lease.app.name !== app.id) {
        unavailableApps.push({
          appId: app.id,
          error: new ValidationError(
            `Configured app "${app.id}" loaded topo "${lease.app.name}" while completing shell input.`
          ),
        });
        continue;
      }
      const ids = trailId === undefined ? lease.app.ids() : [trailId];
      for (const id of ids) {
        if (lease.app.get(id) === undefined) {
          continue;
        }
        const current = owners.get(id) ?? [];
        current.push(app.id);
        owners.set(id, current);
      }
    } finally {
      lease.release();
    }
  }
  return { owners, unavailableApps };
};

const recoverableCompletionError = (
  message: string,
  context: Record<string, unknown>,
  cause?: unknown
): RecoverableCompletionError =>
  new RecoverableCompletionError(message, {
    ...(cause instanceof Error ? { cause } : {}),
    context,
  });

/**
 * Read trail IDs from the live workspace topo and return those matching
 * `prefix`, sorted lexicographically. Includes IDs that collide across multiple
 * apps — the shell only needs the unique set of identifiers, not their owners.
 *
 * @param workspaceRoot - workspace root directory used to resolve apps.
 * @param prefix - prefix to filter by; an empty prefix returns every ID.
 */
export const renderTrailIdCompletions = async (
  workspaceRoot: string,
  prefix: string,
  selectedAppId?: string | undefined,
  selectedModulePath?: string | undefined
): Promise<readonly string[]> => {
  let owners: ReadonlyMap<string, readonly string[]>;
  try {
    const ownership = await completionOwners(
      workspaceRoot,
      undefined,
      selectedAppId,
      selectedModulePath
    );
    ({ owners } = ownership);
  } catch {
    return [];
  }
  const matching: string[] = [];
  for (const id of owners.keys()) {
    if (id.startsWith(prefix)) {
      matching.push(id);
    }
  }
  matching.sort((a, b) => {
    if (a < b) {
      return -1;
    }
    if (a > b) {
      return 1;
    }
    return 0;
  });
  return matching;
};

/** Return Config-owned app IDs matching a shell prefix. */
export const renderAppIdCompletions = async (
  workspaceRoot: string,
  prefix: string
): Promise<readonly string[]> => {
  try {
    const apps = await completionApps(workspaceRoot);
    return apps
      .filter((app) => app.configured && app.id.startsWith(prefix))
      .map((app) => app.id)
      .toSorted();
  } catch {
    return [];
  }
};

// ---------------------------------------------------------------------------
// Example name completion
// ---------------------------------------------------------------------------

/**
 * Return example names for `trailId` matching `prefix`, sorted lexicographically.
 *
 * Resolves Config-owned app identity, requires one live owner, loads that app,
 * and reads the `name` of every structured example.
 *
 * Completion is best-effort for shell callers, but this helper preserves
 * load-time failures as `RecoverableCompletionError` so the internal bridge can
 * decide whether to suppress them for prompt safety.
 */
export const renderTrailExampleCompletions = async (
  workspaceRoot: string,
  trailId: string,
  prefix: string,
  selectedAppId?: string | undefined,
  selectedModulePath?: string | undefined
): Promise<Result<readonly string[], RecoverableCompletionError>> => {
  try {
    const ownership = await completionOwners(
      workspaceRoot,
      trailId,
      selectedAppId,
      selectedModulePath
    );
    const appIds = ownership.owners.get(trailId) ?? [];
    if (appIds.length === 0 && ownership.unavailableApps.length > 0) {
      const [firstUnavailable] = ownership.unavailableApps;
      return Result.err(
        recoverableCompletionError(
          'Cannot determine a live owner while completing example names',
          {
            trailId,
            unavailableAppIds: ownership.unavailableApps.map(
              (app) => app.appId
            ),
            workspaceRoot,
          },
          firstUnavailable?.error
        )
      );
    }
    if (appIds.length !== 1) {
      return Result.ok([]);
    }
    const [ownerId] = appIds;
    const apps = await completionApps(
      workspaceRoot,
      selectedAppId,
      selectedModulePath
    );
    const owner = apps.find((app) => app.id === ownerId);
    if (owner === undefined) {
      return Result.ok([]);
    }
    const leaseResult = await tryLoadFreshAppLease(
      owner.modulePath,
      owner.rootDir
    );
    if (leaseResult.isErr()) {
      return Result.err(
        recoverableCompletionError(
          'Cannot load app while completing example names',
          {
            appId: owner.id,
            modulePath: owner.modulePath,
            trailId,
            workspaceRoot,
          },
          leaseResult.error
        )
      );
    }
    const lease = leaseResult.value;
    try {
      if (owner.configured && lease.app.name !== owner.id) {
        return Result.err(
          recoverableCompletionError(
            'Configured app identity does not match its loaded topo while completing example names',
            {
              actualAppId: lease.app.name,
              expectedAppId: owner.id,
              modulePath: owner.modulePath,
              trailId,
              workspaceRoot,
            }
          )
        );
      }
      const target = lease.app.get(trailId);
      if (target === undefined) {
        return Result.err(
          recoverableCompletionError(
            'Indexed trail was not found in loaded app while completing example names',
            {
              appId: owner.id,
              modulePath: owner.modulePath,
              trailId,
              workspaceRoot,
            }
          )
        );
      }
      const structured = deriveStructuredTrailExamples(target.examples) ?? [];
      const matching: string[] = [];
      for (const example of structured) {
        if (example.name.startsWith(prefix)) {
          matching.push(example.name);
        }
      }
      matching.sort((a, b) => {
        if (a < b) {
          return -1;
        }
        if (a > b) {
          return 1;
        }
        return 0;
      });
      return Result.ok(matching);
    } finally {
      lease.release();
    }
  } catch (error) {
    return Result.err(
      recoverableCompletionError(
        'Cannot resolve workspace while completing example names',
        { trailId, workspaceRoot },
        error
      )
    );
  }
};
