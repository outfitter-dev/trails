import { dryRunDirectWrite } from '../rules/dry-run-direct-write.js';
import { wrapRule } from './wrap-rule.js';

/**
 * Warden rule trail that reports direct writes in trails whose dry run comes
 * from their resources.
 *
 * A dry run would still make those filesystem, subprocess, or network changes.
 */
export const dryRunDirectWriteTrail = wrapRule({
  examples: [
    {
      expected: {
        diagnostics: [
          {
            filePath: 'src/trails/note.ts',
            line: 6,
            message:
              'Trail "note.add" gets dry run from its resources, but it also writes directly with Bun.write on line 6. A dry run would still make that change. Move the write behind a resource with a dryRun, or set dryRun on the trail: true if it checks ctx.dryRun itself, false if it cannot dry run.',
            rule: 'dry-run-direct-write',
            severity: 'error',
          },
        ],
      },
      input: {
        dryRunSupportByTrailId: { 'note.add': { source: 'derived' } },
        filePath: 'src/trails/note.ts',
        sourceCode: `trail('note.add', {
  intent: 'write',
  resources: [notes],
  implementation: async (input, ctx) => {
    await notes.from(ctx).add(input);
    await Bun.write('last-note.txt', input.text);
    return Result.ok({});
  },
});
`,
      },
      name: 'A trail with derived dry run writes a file directly',
    },
    {
      expected: { diagnostics: [] },
      input: {
        dryRunSupportByTrailId: { 'note.add': { source: 'declared' } },
        filePath: 'src/trails/note.ts',
        sourceCode: `trail('note.add', {
  dryRun: true,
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
      name: 'A trail that declares dryRun handles its own writes',
    },
  ],
  rule: dryRunDirectWrite,
});
