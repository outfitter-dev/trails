import type { DeployProvider } from './provider.js';

/** What a new app tells a deploy provider about itself. */
export interface DeployScaffoldApp {
  readonly name: string;
  /**
   * Whether some trails need a permit. A new app cannot check one yet, so the
   * provider must leave those trails unserved.
   */
  readonly hasProtectedTrails: boolean;
  /** A `GET` request the new app can answer, and the status it answers with. */
  readonly probe: { readonly path: string; readonly status: number };
}

/** Files and packages, with file paths relative to the app root. */
export interface DeployScaffoldPart {
  readonly devDependencies: Readonly<Record<string, string>>;
  readonly files: (app: DeployScaffoldApp) => Readonly<Record<string, string>>;
}

/**
 * What a deploy provider adds to a new app so that `trails deploy` can ship it.
 *
 * `trails create --deploy <provider>` writes these files once. From then on
 * they belong to the app, and Trails never writes them again.
 */
export interface DeployScaffold extends DeployScaffoldPart {
  readonly provider: DeployProvider;
  /** The provider overlay the app exports in `trailsOverlays`. */
  readonly overlay: { readonly from: string; readonly name: string };
  /** `@ontrails/*` packages the app imports. They share the Trails version. */
  readonly packages: readonly string[];
  /** `.gitignore` lines for what the provider's tool writes. */
  readonly gitignore: readonly string[];
  /** Left out when the app is created without tests. */
  readonly tests: DeployScaffoldPart;
}
