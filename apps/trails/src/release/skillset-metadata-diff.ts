import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { withTempDirectory } from './temp-directory.js';

export const skillsetLedgerPath = '.skillset/changes/ledger.jsonl';
const frameworkPath = 'packages/core/package.json';
const skillPath = '.skillset/plugins/trails/skills/trails/SKILL.md';
const reasonId = /^[\da-f]{12}$/u;
const reasonPath = (id: string): string => `.skillset/changes/${id}.md`;
export const isSkillsetReasonPath = (path: string): boolean =>
  /^\.skillset\/changes\/[\da-f]{12}\.md$/u.test(path);

const eventId = z.string().regex(/^evt-[\da-f]{16}$/u);
const ledgerEvent = z.looseObject({
  createdAt: z.iso.datetime(),
  id: eventId,
  payload: z.looseObject({
    path: z.string().optional(),
    reasonId: z.string().regex(reasonId),
  }),
  type: z.enum(['reason.created', 'change.covered']),
});

interface MetadataDiff {
  readonly ledger: string;
  readonly reasons: ReadonlyMap<string, string>;
  readonly skill: string;
}

const ledgerLines = (source: string): string[] =>
  source.slice(0, -1).split('\n');

const normalizeReplay = (base: string, diff: MetadataDiff): unknown => {
  if (!diff.ledger.startsWith(base) || !diff.ledger.endsWith('\n')) {
    return undefined;
  }
  const history = (base === '' ? [] : ledgerLines(base)).map((line) =>
    z
      .object({
        id: eventId,
        payload: z.object({ reasonId: z.string().optional() }),
      })
      .parse(JSON.parse(line))
  );
  const ids = new Set(history.map(({ id }) => id));
  const existingReasons = new Set(
    history.map(({ payload }) => payload.reasonId)
  );
  const createdReasons = new Map<string, string>();
  const events = [];
  for (const line of ledgerLines(diff.ledger.slice(base.length))) {
    const value: unknown = JSON.parse(line);
    if (JSON.stringify(value) !== line) {
      return undefined;
    }
    const {
      createdAt: _,
      id,
      payload,
      type,
      ...rest
    } = ledgerEvent.parse(value);
    if (ids.has(id)) {
      return undefined;
    }
    ids.add(id);
    const path = reasonPath(payload.reasonId);
    if (type === 'reason.created') {
      if (
        payload.path !== path ||
        existingReasons.has(payload.reasonId) ||
        createdReasons.has(payload.reasonId) ||
        !diff.reasons.has(path)
      ) {
        return undefined;
      }
      createdReasons.set(payload.reasonId, `new:${createdReasons.size}`);
    }
    const normalizedReason = createdReasons.get(payload.reasonId);
    events.push({
      ...rest,
      payload: {
        ...payload,
        ...(normalizedReason === undefined
          ? {}
          : { reasonId: normalizedReason }),
        ...(type === 'reason.created'
          ? { markdown: diff.reasons.get(path), path: normalizedReason }
          : {}),
      },
      type,
    });
  }
  return createdReasons.size === diff.reasons.size ? events : undefined;
};

/** Compare replayed evidence while ignoring only allocated IDs and timestamps. */
export const matchesSkillsetMetadataReplay = (
  base: string,
  expected: MetadataDiff,
  actual: MetadataDiff
): boolean => {
  if (
    (base !== '' && !base.endsWith('\n')) ||
    actual.skill !== expected.skill ||
    actual.ledger === base ||
    expected.ledger === base
  ) {
    return false;
  }
  try {
    const expectedEvents = normalizeReplay(base, expected);
    return (
      expectedEvents !== undefined &&
      isDeepStrictEqual(expectedEvents, normalizeReplay(base, actual))
    );
  } catch {
    return false;
  }
};

const run = async (cwd: string, argv: readonly string[]): Promise<string> => {
  const child = Bun.spawn([...argv], { cwd, stderr: 'ignore', stdout: 'pipe' });
  const [status, output] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
  ]);
  if (status !== 0) {
    throw new Error(`Skillset metadata replay command failed: ${argv[0]}`);
  }
  return output;
};

/** Replay the repository's pinned generator from the release commit's parent. */
export const verifySkillsetMetadataDiff = async (
  root: string,
  version: string,
  addedReasons: readonly string[],
  head = 'HEAD'
): Promise<boolean> => {
  return await withTempDirectory(
    'trails-release-skillset-',
    async (scratch) => {
      const readGit = (ref: string, path: string) =>
        run(root, ['git', 'show', `${ref}:${path}`]);
      await run(root, [
        'git',
        'clone',
        '--quiet',
        '--shared',
        '--no-checkout',
        root,
        scratch,
      ]);
      // The generator runs Git-aware change checks and needs the unmodified parent tree.
      await run(scratch, [
        'git',
        'checkout',
        '--quiet',
        '--detach',
        `${head}^`,
      ]);
      await symlink(
        join(root, 'node_modules'),
        join(scratch, 'node_modules'),
        'dir'
      );
      const manifest = await Bun.file(join(scratch, frameworkPath)).json();
      const candidate = JSON.parse(await readGit(head, frameworkPath));
      if (manifest.version === version || candidate.version !== version) {
        return false;
      }
      await Bun.write(
        join(scratch, frameworkPath),
        JSON.stringify({ ...manifest, version })
      );
      await run(scratch, [
        'bun',
        'run',
        'plugin:metadata:record',
        '--',
        '--sync',
      ]);
      const untrackedReasons = await run(scratch, [
        'git',
        'ls-files',
        '--others',
        '--exclude-standard',
        '--',
        '.skillset/changes',
      ]);
      const expectedPaths = untrackedReasons.trim().split('\n').filter(Boolean);
      const collect = async (
        paths: readonly string[],
        read: (path: string) => Promise<string>
      ): Promise<MetadataDiff> => {
        const [ledger, skill, reasons] = await Promise.all([
          read(skillsetLedgerPath),
          read(skillPath),
          Promise.all(
            paths.map(async (path) => [path, await read(path)] as const)
          ),
        ]);
        return { ledger, reasons: new Map(reasons), skill };
      };
      const [base, expected, actual] = await Promise.all([
        readGit(`${head}^`, skillsetLedgerPath),
        collect(expectedPaths, (path) => Bun.file(join(scratch, path)).text()),
        collect(addedReasons, (path) => readGit(head, path)),
      ]);
      return matchesSkillsetMetadataReplay(base, expected, actual);
    }
  );
};
