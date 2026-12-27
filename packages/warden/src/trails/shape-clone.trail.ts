import { shapeClone } from '../rules/shape-clone.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports one object shape exported by several published
 * packages under different names.
 */
export const shapeCloneTrail = wrapRule({
  examples: [
    {
      expected: {
        diagnostics: [
          {
            filePath: '/repo/packages/store/src/page.ts',
            line: 1,
            message:
              'Exported type "PageRequest" in @ontrails/store has the same fields as "PageInput" in @ontrails/core (/repo/packages/core/src/page.ts:1). Keep one owner and import or alias it, or record why the two contracts are separate in the rule\'s allowed groups.',
            rule: 'shape-clone',
            severity: 'warn',
          },
        ],
      },
      input: {
        exportedShapesBySignature: {
          'type{cursor?:string;limit:number}': [
            {
              filePath: '/repo/packages/core/src/page.ts',
              kind: 'type',
              line: 1,
              name: 'PageInput',
              workspaceName: '@ontrails/core',
            },
            {
              filePath: '/repo/packages/store/src/page.ts',
              kind: 'type',
              line: 1,
              name: 'PageRequest',
              workspaceName: '@ontrails/store',
            },
          ],
        },
        filePath: '/repo/packages/store/src/page.ts',
        knownTrailIds: [],
        sourceCode:
          'export interface PageRequest { cursor?: string; limit: number }',
      },
      name: 'Flags one object shape exported under two names',
    },
  ],
  rule: shapeClone,
});
