import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { adapterSourceExports } from '@ontrails/adapter-kit';
import { isPlainObject, Result, ValidationError } from '@ontrails/core';

import { parseSemver } from '../release/semver.js';

export interface TuiAdapterChoice {
  readonly packageName: string;
  readonly runtimeDependencies: Readonly<Record<string, string>>;
  readonly version: string;
}

export const DEFAULT_TUI_ADAPTER = '@ontrails/vercel-tui';

const packageNamePattern =
  /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;

const resolveManifest = (packageName: string, cwd: string) => {
  try {
    return {
      path: Bun.resolveSync(`${packageName}/package.json`, cwd),
      root: cwd,
    };
  } catch {
    // Only the target owner and default adapter ship with the CLI.
    if (packageName === '@ontrails/tui') {
      return {
        path: fileURLToPath(import.meta.resolve('@ontrails/tui/package.json')),
        root: import.meta.dir,
      };
    }
    if (packageName !== DEFAULT_TUI_ADAPTER) {
      return;
    }
    return {
      path: fileURLToPath(
        import.meta.resolve('@ontrails/vercel-tui/package.json')
      ),
      root: import.meta.dir,
    };
  }
};

const readInstalledPackageManifest = (
  packageName: string,
  cwd: string
): Result<
  { metadata: Record<string, unknown>; root: string },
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
  let runtimePath: string;
  try {
    // A broken project adapter must never borrow the CLI's runtime.
    runtimePath = Bun.resolveSync(packageName, manifest.value.root);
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
  if (!adapterSourceExports(runtimePath, 'surface', 'value')) {
    return Result.err(
      new ValidationError(
        `Package "${packageName}" does not export the managed surface function from its public root module.`,
        {
          context: {
            adapter: packageName,
            exportName: 'surface',
            reason: 'missing-tui-adapter-surface-export',
          },
        }
      )
    );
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
    version,
  });
};

/** Render the managed `surface(app, options)` convention shared by TUI adapters. */
export const generateTuiEntry = (
  appImportPath: string,
  adapterImport: string
): string =>
  adapterImport === DEFAULT_TUI_ADAPTER
    ? `import { resolveTrailsOverlays } from '@ontrails/core';
import type { TuiPaletteEntry } from '@ontrails/tui';
import { surface } from '${adapterImport}';
import { text } from 'tui';

import * as appModule from '${appImportPath}';

const { app } = appModule;
const overlays = resolveTrailsOverlays(appModule, '${appImportPath}');
const paletteLabel = (entry: TuiPaletteEntry): string => entry.label;

const result = await surface(app, {
  keys: (key, _frame, { stop }) => {
    if (key.text !== 'q') {
      return false;
    }
    stop();
    return true;
  },
  overlays,
  view: (frame, { palette }) => {
    text(frame, 0, 0, app.name);
    text(frame, 0, 2, palette.map(paletteLabel).join(' · ') || 'No trails available');
    text(frame, 0, 4, 'Press q to quit');
  },
});

if (result.isErr()) {
  console.error(result.error.message);
  process.exitCode = 1;
}
`
    : `import { resolveTrailsOverlays } from '@ontrails/core';
import type { RunTuiOptions } from '@ontrails/tui';
import { surface } from '${adapterImport}';

import * as appModule from '${appImportPath}';

const { app } = appModule;
const overlays = resolveTrailsOverlays(appModule, '${appImportPath}');
const options = { overlays } satisfies RunTuiOptions;

// Registered TUI adapters provide their default UI through this managed entrypoint.
const result = await surface(app, options);

if (result.isErr()) {
  console.error(result.error.message);
  process.exitCode = 1;
}
`;
