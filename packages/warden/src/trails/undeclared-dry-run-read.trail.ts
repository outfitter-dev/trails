import { undeclaredDryRunRead } from '../rules/undeclared-dry-run-read.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports `ctx.dryRun` reads in trails that do not
 * support dry run.
 */
export const undeclaredDryRunReadTrail = wrapRule({
  examples: [
    {
      expected: {
        diagnostics: [
          {
            filePath: 'src/trails/note.ts',
            line: 4,
            message:
              'Trail "note.add" reads ctx.dryRun, but it does not support dry run because it declares no resources that could stand in for its writes. Trails refuses a dry run before the implementation starts, so this read never sees one. Set dryRun: true on the trail if it handles dry run itself, or move its writes behind resources that have a dryRun.',
            rule: 'undeclared-dry-run-read',
            severity: 'error',
          },
        ],
      },
      input: {
        dryRunSupportByTrailId: {
          'note.add': {
            reason:
              'it declares no resources that could stand in for its writes',
            source: 'unsupported',
          },
        },
        filePath: 'src/trails/note.ts',
        sourceCode: `trail('note.add', {
  intent: 'write',
  implementation: async (input, ctx) => {
    if (!ctx.dryRun) {
      await Bun.write('last-note.txt', input.text);
    }
    return Result.ok({});
  },
});
`,
      },
      name: 'A trail reads ctx.dryRun without supporting dry run',
    },
    {
      expected: { diagnostics: [] },
      input: {
        dryRunSupportByTrailId: { 'note.add': { source: 'declared' } },
        filePath: 'src/trails/note.ts',
        sourceCode: `trail('note.add', {
  dryRun: true,
  intent: 'write',
  implementation: async (_input, ctx) =>
    Result.ok({ saved: ctx.dryRun !== true }),
});
`,
      },
      name: 'A trail that declares dryRun reads ctx.dryRun',
    },
  ],
  rule: undeclaredDryRunRead,
});
