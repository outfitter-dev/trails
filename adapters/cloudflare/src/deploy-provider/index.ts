import { Result, ValidationError } from '@ontrails/core';
import type { DeployProvider } from '@ontrails/deploy';

import { cloudflareFactsSchema } from '../deploy-schema.js';
import type { CloudflareLockFacts } from '../deploy-schema.js';
import { checkCloudflareFacts } from './facts.js';
import { verifyCloudflareOutput } from './output.js';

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

/**
 * Checks an app's deploy facts against Cloudflare Workers.
 *
 * `cloudflareOverlay` and `createCloudflareOverlay` carry it already, so
 * `trails deploy check` finds it without further setup.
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
  id: 'cloudflare',
  verifyOutput: async ({ output, profile, providerFacts }) => {
    const parsed = parseFacts(providerFacts);
    return parsed.isErr()
      ? parsed
      : await verifyCloudflareOutput(parsed.value, output, profile);
  },
};
