import { cloudflareScaffold } from '@ontrails/cloudflare/scaffold';
import type { DeployScaffold, DeployScaffoldApp } from '@ontrails/deploy';

import { ontrailsPackageRange } from '../versions.js';

/** Deploy providers `trails create` can set a new app up for. */
export const deployScaffoldProviders = ['cloudflare'] as const;

export type DeployScaffoldProvider = (typeof deployScaffoldProviders)[number];

const deployScaffolds: Record<DeployScaffoldProvider, DeployScaffold> = {
  cloudflare: cloudflareScaffold,
};

/** Where the new app is, and which shared files its owner already had. */
interface DeployGuidanceInput {
  readonly appFile: string;
  readonly isWritten: (path: string) => boolean;
  readonly name: string;
  readonly provider: DeployScaffoldProvider;
  readonly workspace: boolean;
}

/** The commands that ship a new app once it is installed and compiled. */
export const deriveDeployCommands = ({
  name,
  provider,
  workspace,
}: Pick<DeployGuidanceInput, 'name' | 'provider' | 'workspace'>): readonly [
  signIn: string,
  deploy: string,
] => {
  const { bin, signIn } = deployScaffolds[provider].provider.engine;
  const permit =
    '--permit \'{"actors":[],"id":"local-dev","scopes":["deploy:write"]}\'';
  return [
    `bunx ${[bin, ...signIn].join(' ')}`,
    workspace
      ? `bunx trails deploy --app ${name} ${permit}`
      : `bun run deploy ${permit}`,
  ];
};

export const deriveDeployGuidance = (
  input: DeployGuidanceInput
): readonly string[] => {
  const { gitignore, overlay } = deployScaffolds[input.provider];
  const [signIn, deploy] = deriveDeployCommands(input);
  return [
    `To deploy, sign in once with \`${signIn}\`${input.workspace ? ` from apps/${input.name}` : ''}, then run \`${deploy}\`${input.workspace ? ' from the workspace root' : ''}.`,
    ...(input.isWritten(input.appFile)
      ? []
      : [
          `${input.appFile} was kept as it was. Export \`deployOverlay\` from @ontrails/deploy and \`${overlay.name}\` from ${overlay.from} in its \`trailsOverlays\`, or the app cannot deploy.`,
        ]),
    ...(input.isWritten('.gitignore')
      ? []
      : [
          `.gitignore was kept as it was. Make sure it ignores ${gitignore.map((line) => `\`${line}\``).join(', ')}.`,
        ]),
  ];
};

/** One provider's additions to the files that `create.scaffold` generates. */
export interface DeployAdditions {
  readonly dependencies: Readonly<Record<string, string>>;
  readonly devDependencies: Readonly<Record<string, string>>;
  /** App-relative path and content of each file. */
  readonly files: readonly (readonly [path: string, content: string])[];
  readonly gitignore: readonly string[];
  readonly overlays: readonly DeployScaffold['overlay'][];
  readonly scripts: Readonly<Record<string, string>>;
}

export const noDeployAdditions: DeployAdditions = {
  dependencies: {},
  devDependencies: {},
  files: [],
  gitignore: [],
  overlays: [],
  scripts: {},
};

export const deriveDeployAdditions = (
  provider: DeployScaffoldProvider,
  app: DeployScaffoldApp,
  { tests }: { readonly tests: boolean }
): DeployAdditions => {
  const scaffold = deployScaffolds[provider];
  const parts = tests ? [scaffold, scaffold.tests] : [scaffold];
  return {
    dependencies: Object.fromEntries(
      ['@ontrails/deploy', ...scaffold.packages].map((name) => [
        name,
        ontrailsPackageRange,
      ])
    ),
    devDependencies: Object.assign(
      {},
      ...parts.map((part) => part.devDependencies)
    ),
    files: parts.flatMap((part) => Object.entries(part.files(app))),
    gitignore: scaffold.gitignore,
    overlays: [
      { from: '@ontrails/deploy', name: 'deployOverlay' },
      scaffold.overlay,
    ],
    scripts: { deploy: 'trails deploy' },
  };
};
