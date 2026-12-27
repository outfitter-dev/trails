import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import type { KnipConfig } from 'knip';

type WorkspaceConfig = NonNullable<KnipConfig['workspaces']>[string];

const ifFile = (workspace: string, pattern: string): string[] =>
  existsSync(join(workspace, pattern)) ? [pattern] : [];

const ifDirectory = (
  workspace: string,
  directory: string,
  pattern: string
): string[] => (existsSync(join(workspace, directory)) ? [pattern] : []);

const packageWorkspaceDirs = (base: string): string[] => {
  if (!existsSync(base)) {
    throw new Error(
      `knip config expected workspace directory "${base}" to exist`
    );
  }
  return readdirSync(base, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(join(base, entry.name, 'package.json'))
    )
    .map((entry) => `${base}/${entry.name}`)
    .toSorted();
};

const createLibraryWorkspace = (workspace: string): WorkspaceConfig => ({
  // Knip reads the runtime module `cloudflare:workers` as a `cloudflare` package.
  ...(workspace === 'adapters/cloudflare'
    ? { ignoreDependencies: ['cloudflare'] }
    : {}),
  entry: [
    ...ifFile(workspace, 'src/type-checks.test-d.ts'),
    ...ifDirectory(workspace, 'src/__tests__', 'src/__tests__/**/*.ts'),
    ...ifDirectory(workspace, 'bin', 'bin/**/*.ts'),
    ...ifDirectory(workspace, 'scripts', 'scripts/**/*.ts'),
    ...ifDirectory(workspace, '__tests__', '__tests__/**/*.ts'),
  ],
  project: [
    ...ifDirectory(workspace, 'src', 'src/**/*.ts'),
    ...ifDirectory(workspace, 'bin', 'bin/**/*.ts'),
    ...ifDirectory(workspace, 'scripts', 'scripts/**/*.ts'),
    ...ifDirectory(workspace, '__tests__', '__tests__/**/*.ts'),
  ],
});

// Cloudflare's own tools read these, so no source file imports them: `cf build`
// bundles the Worker entry that cloudflare.config.ts names, and looks for
// Wrangler in package.json.
const cloudflareEntries = (workspace: string): string[] =>
  existsSync(join(workspace, 'cloudflare.config.ts'))
    ? ifFile(workspace, 'src/worker.ts')
    : [];

const cloudflareToolDependencies = (
  workspace: string
): Pick<WorkspaceConfig, 'ignoreDependencies'> =>
  existsSync(join(workspace, 'cloudflare.config.ts'))
    ? { ignoreDependencies: ['wrangler'] }
    : {};

const createAppWorkspace = (workspace: string): WorkspaceConfig => ({
  ...cloudflareToolDependencies(workspace),
  entry: [
    ...ifFile(workspace, 'src/type-checks.test-d.ts'),
    ...ifDirectory(workspace, 'bin', 'bin/**/*.ts'),
    ...ifFile(workspace, 'src/mcp.ts'),
    ...cloudflareEntries(workspace),
    ...ifDirectory(workspace, 'src/__tests__', 'src/__tests__/**/*.ts'),
    ...ifDirectory(workspace, '__tests__', '__tests__/**/*.ts'),
  ],
  project: [
    ...ifDirectory(workspace, 'src', 'src/**/*.ts'),
    ...ifDirectory(workspace, 'bin', 'bin/**/*.ts'),
    ...ifDirectory(workspace, '__tests__', '__tests__/**/*.ts'),
  ],
});

const workspaceEntries = [
  ...packageWorkspaceDirs('packages').map(
    (workspace) => [workspace, createLibraryWorkspace(workspace)] as const
  ),
  ...packageWorkspaceDirs('adapters').map(
    (workspace) => [workspace, createLibraryWorkspace(workspace)] as const
  ),
  ...packageWorkspaceDirs('apps').map(
    (workspace) => [workspace, createAppWorkspace(workspace)] as const
  ),
  ...packageWorkspaceDirs('examples').map(
    (workspace) => [workspace, createAppWorkspace(workspace)] as const
  ),
];

const workspaceMap = Object.fromEntries(workspaceEntries);

const config: KnipConfig = {
  ignore: ['scripts/__fixtures__/**'],
  // Knip does not know the built-in command `bun dedupe`.
  ignoreBinaries: ['dedupe'],
  ignoreExportsUsedInFile: true,
  treatConfigHintsAsErrors: true,
  workspaces: {
    '.': {
      entry: [
        'scripts/adr-markdown-parser.ts',
        'scripts/bootstrap/main.ts',
        'scripts/migrate-consumer-to-0x.ts',
        'scripts/verify-oxc-resolver-published.ts',
        'scripts/__tests__/**/*.ts',
        'trails.config.ts',
      ],
      // Ropes runs the rumdl binary for its Markdown check.
      ignoreDependencies: ['rumdl'],
      project: ['scripts/**/*.ts'],
    },
    ...workspaceMap,
  },
};

export default config;
