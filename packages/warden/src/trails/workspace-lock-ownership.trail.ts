import { workspaceLockOwnership } from '../rules/workspace-lock-ownership.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports `trails.lock` files that no configured app
 * owns.
 */
export const workspaceLockOwnershipTrail = wrapRule({
  examples: [
    {
      expected: { diagnostics: [] },
      input: {
        filePath: 'src/app.ts',
        sourceCode: '',
      },
      name: 'File-scoped wrapper defers project ownership checks',
    },
  ],
  rule: workspaceLockOwnership,
});
