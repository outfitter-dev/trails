import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { gitOutput } from './git.ts';

/** Markdown sources, keyed by normalized repository path. */
export type MarkdownSources = ReadonlyMap<string, string>;

interface Exclusion {
  readonly pattern: string;
  readonly reason: string;
}

/** Entry points a reader starts from, so no index claims them. */
export const NAVIGATION_ROOTS: ReadonlySet<string> = new Set([
  'README.md',
  'docs/index.md',
]);

/**
 * Markdown the checker finds and leaves out of public navigation. Patterns stay
 * narrow, so a new file beside an excluded one still needs an owner.
 */
export const PAGE_EXCLUSIONS: readonly Exclusion[] = [
  {
    pattern: 'docs/adr/[0-9][0-9][0-9][0-9]-*.md',
    reason: 'decision records are listed by the generated ADR index',
  },
  {
    pattern: 'docs/adr/drafts/[0-9]*-*.md',
    reason: 'draft decisions are listed by the generated draft index',
  },
  {
    pattern: 'docs/adr/proposals/**',
    reason: 'proposal packets are working evidence for the ADR tooling',
  },
  {
    pattern: '.agents/**',
    reason: 'agent plans and reports are private working records',
  },
  {
    pattern: '.skillset/**',
    reason: 'agent guidance source is owned by Skillset',
  },
  {
    pattern: '{plugin,plugin-dev,plugins}/**',
    reason: 'plugin bundles are generated distribution copies',
  },
];

const isPageSource = (path: string): boolean =>
  /\.mdx?$/iu.test(path) &&
  (path.startsWith('docs/') || /^readme\.mdx?$/iu.test(posix.basename(path)));

/** Why a source is left out of public navigation, or `undefined` for a page. */
export const exclusionReason = (path: string): string | undefined =>
  NAVIGATION_ROOTS.has(path)
    ? 'it is a navigation root'
    : PAGE_EXCLUSIONS.find(({ pattern }) => new Bun.Glob(pattern).match(path))
        ?.reason;

/**
 * Read every Markdown file under `docs/` and every README in the repository,
 * from Git's file list. Links play no part, so a page nobody links to is still
 * found.
 */
export const readMarkdownSources = (root: string): MarkdownSources =>
  new Map(
    gitOutput(root, [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
    ])
      .split('\0')
      .filter((path) => isPageSource(path) && existsSync(join(root, path)))
      .toSorted()
      .map((path) => [path, readFileSync(join(root, path), 'utf8')])
  );
