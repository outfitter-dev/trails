// GENERATED FILE — do not edit by hand. Run `bun run scaffold-versions:sync` to regenerate.

export const scaffoldDependencyVersions = {
  bunTypes: '^1.4.4',
  commander: '^14.0.3',
  lefthook: '^2.3.3',
  nodeTypes: '^25.9.9',
  oxfmt: '0.47.0',
  oxlint: '1.93.0',
  typescript: '^5.9.3',
  ultracite: '7.6.2',
  zod: '^4.3.5',
} as const;

type VersionHistory = Readonly<Record<string, readonly string[]>>;

/** Versions that earlier scaffolds wrote. */
export const priorScaffoldDependencyVersions: VersionHistory = {
  bunTypes: ['^1.4.3'],
  lefthook: ['^2.1.1'],
  nodeTypes: ['^25.5.0'],
  oxlint: ['1.62.0'],
};
