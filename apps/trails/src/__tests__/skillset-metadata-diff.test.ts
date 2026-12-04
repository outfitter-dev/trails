import { describe, expect, test } from 'bun:test';

import { matchesSkillsetMetadataReplay } from '../release/skillset-metadata-diff.js';

const history = `${JSON.stringify({
  id: 'evt-0000000000000000',
  payload: { reasonId: '123456789abc' },
})}\n`;
const newMd =
  'Framework target metadata only.\n\nBump: none\nScope: plugin:trails\n';
const skill = '---\nmetadata:\n  trails: 0.5.0\n---\nSkill body\n';
const createDiff = (seed: 'a' | 'b', includeReason = true) => {
  const reasonId = seed.repeat(12);
  const path = `.skillset/changes/${reasonId}.md`;
  const createdAt = `2026-12-04T14:34:${seed === 'a' ? '24' : '25'}.138Z`;
  const sourceUnits = [
    { selector: 'plugin:trails', sourceHash: 'sha256:generated' },
  ];
  const events = [
    ...(includeReason
      ? [
          {
            createdAt,
            id: `evt-${seed.repeat(15)}1`,
            payload: {
              bump: 'none',
              path,
              reason: 'Framework target metadata only.',
              reasonId,
              sourceUnits,
            },
            schemaVersion: 1,
            type: 'reason.created',
          },
        ]
      : []),
    {
      createdAt,
      id: `evt-${seed.repeat(15)}2`,
      payload: {
        reasonId: includeReason ? reasonId : '123456789abc',
        sourceUnits,
      },
      schemaVersion: 1,
      type: 'change.covered',
    },
  ];
  return {
    ledger:
      history + events.map((event) => JSON.stringify(event) + '\n').join(''),
    reasons: new Map(includeReason ? [[path, newMd]] : []),
    skill,
  };
};

describe('generated Skillset metadata replay', () => {
  test('accepts refreshed coverage and newly allocated no-bump reasons', () => {
    expect(
      matchesSkillsetMetadataReplay(
        history,
        createDiff('a', false),
        createDiff('b', false)
      )
    ).toBe(true);
    expect(
      matchesSkillsetMetadataReplay(history, createDiff('a'), createDiff('b'))
    ).toBe(true);
  });

  const candidate = createDiff('b');
  test.each([
    {
      ...candidate,
      ledger: candidate.ledger.replace('0000000000000000', '1111111111111111'),
    },
    {
      ...candidate,
      ledger: candidate.ledger.replace('sha256:generated', 'sha256:arbitrary'),
    },
    {
      ...candidate,
      ledger: candidate.ledger.replace('"bump":"none"', '"bump":"patch"'),
    },
    {
      ...candidate,
      ledger: candidate.ledger.replace(
        'evt-bbbbbbbbbbbbbbb2',
        'evt-0000000000000000'
      ),
    },
    { ...candidate, ledger: `${candidate.ledger}{"type":"release.applied"}\n` },
    { ...candidate, reasons: new Map() },
    {
      ...candidate,
      reasons: new Map([
        ...candidate.reasons,
        ['.skillset/changes/cccccccccccc.md', newMd],
      ]),
    },
    {
      ...candidate,
      reasons: new Map([
        ['.skillset/changes/bbbbbbbbbbbb.md', newMd.replace('none', 'patch')],
      ]),
    },
    { ...candidate, skill: `${skill}Unrelated body change\n` },
  ])('rejects evidence beyond the generated metadata transition %#', (diff) => {
    expect(matchesSkillsetMetadataReplay(history, createDiff('a'), diff)).toBe(
      false
    );
  });
});
