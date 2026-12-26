import type { DeployEngineArgs, DeployProvider } from './provider.js';

/** What an app tells a deploy provider about itself. */
export interface DeployScaffoldApp {
  readonly name: string;
  /** Where the topo is: a path from the app root, and the name it exports. */
  readonly module: { readonly exportName: string; readonly path: string };
  /**
   * Public trails that need a permit. The new files cannot check one yet, so
   * the provider must leave these trails unserved.
   */
  readonly protectedTrails: readonly string[];
  /** A `GET` request the app can answer, and the status it answers with. */
  readonly probe: { readonly path: string; readonly status: number };
}

/** Files and packages, with file paths relative to the app root. */
export interface DeployScaffoldPart {
  readonly devDependencies: Readonly<Record<string, string>>;
  readonly files: (app: DeployScaffoldApp) => Readonly<Record<string, string>>;
}

/** How a provider's tool converts an app set up for an older tool. */
export interface DeployScaffoldMigration {
  /** Files that mark such an app, relative to the app root. */
  readonly configFiles: readonly string[];
  /** Convert the app without asking questions. */
  readonly args: DeployEngineArgs;
}

/**
 * What a deploy provider adds to an app so that `trails deploy` can ship it.
 *
 * `trails create --deploy <provider>` and `trails add deploy <provider>` write
 * these files once. From then on they belong to the app, and Trails never
 * writes them again.
 */
export interface DeployScaffold extends DeployScaffoldPart {
  readonly provider: DeployProvider;
  /**
   * The provider's own config file. An app that has it is already set up, so
   * none of `files` are written.
   */
  readonly configFile: string;
  /**
   * What the owner of an existing or converted config still has to do, given its
   * source. Undefined when the config already reads the app's facts.
   */
  readonly deriveConfigFollowUp: (source: string) => string | undefined;
  readonly migration?: DeployScaffoldMigration | undefined;
  /** The provider overlay the app exports in `trailsOverlays`. */
  readonly overlay: { readonly from: string; readonly name: string };
  /** `@ontrails/*` packages the app imports. They share the Trails version. */
  readonly packages: readonly string[];
  /**
   * `.gitignore` lines for what the provider's tool writes, and for the files it
   * reads secrets from. Put an exception (`!`) right after its pattern.
   */
  readonly gitignore: readonly string[];
  /** Left out when the app is created without tests. */
  readonly tests: DeployScaffoldPart;
}
