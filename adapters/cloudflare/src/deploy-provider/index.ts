import { Result, ValidationError } from '@ontrails/core';
import type { DeployProvider } from '@ontrails/deploy';

import { cloudflareFactsSchema } from '../deploy-schema.js';
import type { CloudflareLockFacts } from '../deploy-schema.js';
import { checkCloudflareFacts } from './facts.js';
import {
  BUILD_CONFIG_FILE,
  BUILD_DIRECTORY,
  verifyCloudflareOutput,
} from './output.js';

const parseFacts = (
  value: unknown
): Result<CloudflareLockFacts, ValidationError> => {
  const parsed = cloudflareFactsSchema.safeParse(value);
  return parsed.success
    ? Result.ok(parsed.data)
    : Result.err(
        new ValidationError(
          'The "deploy.cloudflare" overlay facts are not valid.',
          { cause: parsed.error }
        )
      );
};

const withMode = (
  args: readonly string[],
  mode: string | undefined
): readonly string[] => (mode === undefined ? args : [...args, '--mode', mode]);

/**
 * Checks an app's deploy facts against Cloudflare Workers, and names the `cf`
 * commands that build and ship it.
 *
 * `cloudflareOverlay` and `createCloudflareOverlay` carry it already, so
 * `trails deploy` and `trails deploy check` find it without further setup.
 *
 * @example
 * ```ts
 * import { cloudflareDeployProvider } from '@ontrails/cloudflare';
 *
 * const findings = cloudflareDeployProvider.checkFacts({ facts, providerFacts });
 * ```
 */
export const cloudflareDeployProvider: DeployProvider = {
  checkFacts: ({ facts, providerFacts }) =>
    parseFacts(providerFacts).map((parsed) =>
      checkCloudflareFacts(facts, parsed)
    ),
  engine: {
    bin: 'cf',
    build: (profile) => withMode(['build'], profile),
    deploy: (profile) => withMode(['deploy', '--prebuilt'], profile),
    installSpec: 'cf@^1.0.0',
    outputDirectory: BUILD_DIRECTORY,
    outputFile: BUILD_CONFIG_FILE,
    signIn: ['auth', 'login'],
  },
  id: 'cloudflare',
  verifyOutput: async ({ output, profile, providerFacts }) => {
    const parsed = parseFacts(providerFacts);
    return parsed.isErr()
      ? parsed
      : await verifyCloudflareOutput(parsed.value, output, profile);
  },
};
