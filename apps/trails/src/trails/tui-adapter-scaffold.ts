import { readFileSync } from 'node:fs';

import { adapterSourceExports } from '@ontrails/adapter-kit';
import { isPlainObject, Result, ValidationError } from '@ontrails/core';

import defaultTuiAdapterManifest from '@ontrails/vercel-tui/package.json' with { type: 'json' };
import tuiTargetManifest from '@ontrails/tui/package.json' with { type: 'json' };
import { parseSemver } from '../release/semver.js';

export interface TuiAdapterChoice {
  readonly packageName: string;
  readonly scaffold: string;
  readonly runtimeDependencies: Readonly<Record<string, string>>;
  readonly version: string;
}

const DEFAULT_TUI_ADAPTER = '@ontrails/vercel-tui';

const bundledManifest = (
  packageName: string
): Record<string, unknown> | undefined => {
  if (packageName === '@ontrails/tui') {
    return tuiTargetManifest;
  }
  return packageName === DEFAULT_TUI_ADAPTER
    ? defaultTuiAdapterManifest
    : undefined;
};

const packageNamePattern =
  /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;

const resolveManifest = (
  packageName: string,
  cwd: string
): { path: string; root: string } | undefined => {
  let path: string | undefined;
  try {
    path = Bun.resolveSync(`${packageName}/package.json`, cwd);
  } catch {
    // The caller may use the manifest bundled with the operator.
  }
  return path === undefined ? undefined : { path, root: cwd };
};

const readInstalledPackageManifest = (
  packageName: string,
  cwd: string
): Result<
  {
    metadata: Record<string, unknown>;
    root: string | undefined;
  },
  ValidationError
> => {
  if (!packageNamePattern.test(packageName)) {
    return Result.err(
      new ValidationError('TUI adapter must be a package name.', {
        context: {
          adapter: packageName,
          reason: 'invalid-tui-adapter-package',
        },
      })
    );
  }

  const location = resolveManifest(packageName, cwd);
  if (location === undefined) {
    const metadata = bundledManifest(packageName);
    if (metadata !== undefined) {
      return Result.ok({ metadata, root: undefined });
    }
    return Result.err(
      new ValidationError(`TUI adapter "${packageName}" is not installed.`, {
        context: {
          adapter: packageName,
          reason: 'tui-adapter-not-installed',
        },
      })
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(location.path, 'utf8'));
  } catch (error) {
    return Result.err(
      new ValidationError(
        `Unable to read installed package manifest for "${packageName}".`,
        {
          cause: error instanceof Error ? error : new Error(String(error)),
          context: {
            adapter: packageName,
            reason: 'invalid-tui-adapter-manifest',
          },
        }
      )
    );
  }
  if (!isPlainObject(parsed) || parsed['name'] !== packageName) {
    return Result.err(
      new ValidationError(
        `Installed package manifest for "${packageName}" has the wrong package name.`,
        {
          context: {
            adapter: packageName,
            reason: 'invalid-tui-adapter-manifest',
          },
        }
      )
    );
  }
  return Result.ok({ metadata: parsed, root: location.root });
};

const resolveStarter = (
  packageName: string,
  root: string | undefined,
  adapter: unknown
): Result<string, ValidationError> => {
  let runtimePath: string | undefined;
  if (root !== undefined) {
    try {
      // Resolve the runtime and manifest from the same installation.
      runtimePath = Bun.resolveSync(packageName, root);
    } catch {
      return Result.err(
        new ValidationError(
          `Package "${packageName}" does not expose a public root runtime module.`,
          {
            context: {
              adapter: packageName,
              reason: 'missing-tui-adapter-runtime',
            },
          }
        )
      );
    }
  }
  const scaffold = isPlainObject(adapter) ? adapter['scaffold'] : undefined;
  if (
    typeof scaffold !== 'string' ||
    !/^[a-zA-Z_$][a-zA-Z0-9_$]*$/u.test(scaffold)
  ) {
    return Result.err(
      new ValidationError(
        `Package "${packageName}" must name a public TuiStarter export in trails.adapter.scaffold.`,
        {
          context: {
            adapter: packageName,
            reason: 'invalid-tui-adapter-scaffold',
          },
        }
      )
    );
  }
  // The operator can bundle the default manifest without bundling the renderer.
  // Check the named export against source whenever the consumer has it installed.
  if (
    runtimePath !== undefined &&
    !adapterSourceExports(runtimePath, scaffold, 'value')
  ) {
    return Result.err(
      new ValidationError(
        `Package "${packageName}" does not export the declared starter "${scaffold}" from its public root module.`,
        {
          context: {
            adapter: packageName,
            exportName: scaffold,
            reason: 'missing-tui-adapter-surface-export',
          },
        }
      )
    );
  }
  return Result.ok(scaffold);
};

export const resolveTuiAdapter = (
  cwd: string,
  requested: string | undefined
): Result<TuiAdapterChoice, ValidationError> => {
  const packageName = requested ?? DEFAULT_TUI_ADAPTER;
  const targetOwner = readInstalledPackageManifest('@ontrails/tui', cwd);
  if (targetOwner.isErr()) {
    return targetOwner;
  }
  const ownerTrails = targetOwner.value.metadata['trails'];
  const targets = isPlainObject(ownerTrails)
    ? ownerTrails['adapterTargets']
    : undefined;
  if (!isPlainObject(targets) || !isPlainObject(targets['tui'])) {
    return Result.err(
      new ValidationError(
        'Installed @ontrails/tui does not register the "tui" adapter target.',
        { context: { reason: 'missing-tui-adapter-target' } }
      )
    );
  }

  const manifest = readInstalledPackageManifest(packageName, cwd);
  if (manifest.isErr()) {
    return manifest;
  }
  const { peerDependencies, trails, version } = manifest.value.metadata;
  const adapter = isPlainObject(trails) ? trails['adapter'] : undefined;
  const target = isPlainObject(adapter) ? adapter['target'] : undefined;
  if (target !== 'tui') {
    return Result.err(
      new ValidationError(
        `Package "${packageName}" is not registered as a TUI adapter.`,
        {
          context: {
            actualTarget: typeof target === 'string' ? target : null,
            adapter: packageName,
            expectedTarget: 'tui',
            reason: 'tui-adapter-target-mismatch',
          },
        }
      )
    );
  }
  const starter = resolveStarter(packageName, manifest.value.root, adapter);
  if (starter.isErr()) {
    return starter;
  }
  if (typeof version !== 'string' || parseSemver(version) === undefined) {
    return Result.err(
      new ValidationError(
        `Package "${packageName}" does not declare a valid version.`,
        {
          context: {
            adapter: packageName,
            reason: 'invalid-tui-adapter-version',
          },
        }
      )
    );
  }
  const rendererPeer = isPlainObject(peerDependencies)
    ? peerDependencies['tui']
    : undefined;
  if (
    packageName === DEFAULT_TUI_ADAPTER &&
    (typeof rendererPeer !== 'string' || rendererPeer.length === 0)
  ) {
    return Result.err(
      new ValidationError(
        `Package "${packageName}" does not declare its required tui renderer peer.`,
        {
          context: {
            adapter: packageName,
            dependency: 'tui',
            reason: 'missing-tui-renderer-peer',
          },
        }
      )
    );
  }
  return Result.ok({
    packageName,
    runtimeDependencies:
      typeof rendererPeer === 'string' ? { tui: rendererPeer } : {},
    scaffold: starter.value,
    version,
  });
};

/** Render the starter declared by the adapter without loading its runtime. */
export const generateTuiEntry = (
  appImportPath: string,
  adapter: TuiAdapterChoice
): string =>
  `import { resolveTrailsOverlays } from '@ontrails/core';
import type { TuiStarter } from '@ontrails/tui';
import { ${adapter.scaffold} as start } from '${adapter.packageName}';

import * as appModule from '${appImportPath}';

const { app } = appModule;
const overlays = resolveTrailsOverlays(appModule, '${appImportPath}');
const launch: TuiStarter = start;
const result = await launch(app, { overlays });

if (result.isErr()) {
  console.error(result.error.message);
  process.exitCode = 1;
}
`;
