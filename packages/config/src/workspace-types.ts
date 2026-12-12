/** One authored lock-owning app in a Trails workspace. */
export interface TrailsWorkspaceAppConfig {
  /** App-root-relative entry override. Omit to use the shared convention. */
  readonly entry?: string | undefined;
  /** Project-relative app root. */
  readonly root: string;
}

/** Static workspace identity authored outside runtime config resolution. */
export interface TrailsWorkspaceConfig {
  readonly apps: Readonly<Record<string, TrailsWorkspaceAppConfig>>;
}

/** A normalized workspace app ready for downstream project consumers. */
export interface ResolvedTrailsWorkspaceApp {
  /** Normalized app-root-relative app entry. */
  readonly entry: string;
  /** Absolute resolved app entry path. */
  readonly entryPath: string;
  /** Whether the entry was authored or supplied by convention. */
  readonly entrySource: 'convention' | 'explicit';
  /** Deterministic stable app ID from the authored map key. */
  readonly id: string;
  /** Normalized project-relative module path. */
  readonly modulePath: string;
  /** Normalized project-relative app root. */
  readonly root: string;
  /** Absolute resolved app root. */
  readonly rootDir: string;
}

/** Non-executing static identity read from the nearest authored config. */
export interface ReadTrailsProjectIdentityResult {
  readonly apps: readonly ResolvedTrailsWorkspaceApp[];
  readonly configPath?: string | undefined;
  readonly rootDir: string;
  readonly workspace?: TrailsWorkspaceConfig | undefined;
}

/** Inputs for bounded, non-executing workspace identity inspection. */
export interface ReadTrailsProjectIdentityOptions {
  /** Inclusive discovery ceiling supplied by the collection-boundary owner. */
  readonly boundaryDir: string;
  /** Explicit config path, resolved from `startDir`. */
  readonly configPath?: string | undefined;
  /** Directory from which authored config discovery starts. */
  readonly startDir?: string | undefined;
}
