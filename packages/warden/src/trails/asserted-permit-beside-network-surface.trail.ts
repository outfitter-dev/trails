import { assertedPermitBesideNetworkSurface } from '../rules/asserted-permit-beside-network-surface.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports files that set up an asserted permit and also
 * mount a network surface.
 */
export const assertedPermitBesideNetworkSurfaceTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'apps/example/src/mcp.ts',
        sourceCode: `import { surface } from '@ontrails/mcp';
import { app, operatorPermit } from './app.js';

await surface(app, { launchCredentials: { permit: operatorPermit } });
`,
      },
      name: 'A stdio host in its own file is clean',
    },
  ],
  rule: assertedPermitBesideNetworkSurface,
});
