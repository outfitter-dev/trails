import { resolve } from 'node:path';

import {
  extractMarkdownLinks,
  localLinkPath,
  updateFenceState,
} from '../check-markdown-links.ts';
import { API_REFERENCE_INDEX } from './api-reference.ts';
import { exclusionReason, readMarkdownSources } from './page-population.ts';
import type { MarkdownSources } from './page-population.ts';

const ROUTER = 'docs/index.md';
const API_TABLE_START = '<!-- api-reference:packages:start -->';
const API_TABLE_END = '<!-- api-reference:packages:end -->';

const isSectionIndex = (path: string): boolean =>
  path === ROUTER || /^docs\/(?:.+\/)?README\.md$/u.test(path);

/** One-based numbers of the lines that belong to a list under `## Pages`. */
const pageListLines = (markdown: string): ReadonlySet<number> => {
  const lines = new Set<number>();
  let fence: ReturnType<typeof updateFenceState>['fence'] = null;
  let inPages = false;
  let inList = false;
  for (const [index, line] of markdown.split('\n').entries()) {
    const next = updateFenceState(line, fence);
    ({ fence } = next);
    if (next.matched || fence) {
      continue;
    }
    if (/^#{1,2}\s/u.test(line)) {
      inPages = /^##\s+Pages\s*$/u.test(line);
    }
    // A blank or indented line leaves the list open, as Markdown does.
    if (/^\s*(?:[-*+]|\d+[.)])\s/u.test(line)) {
      inList = true;
    } else if (/^\S/u.test(line)) {
      inList = false;
    }
    if (inPages && inList) {
      lines.add(index + 1);
    }
  }
  return lines;
};

/** One-based numbers of the lines inside the generated package table. */
const apiTableLines = (markdown: string): ReadonlySet<number> => {
  const lines = markdown.split('\n');
  const start = lines.indexOf(API_TABLE_START);
  const end = lines.indexOf(API_TABLE_END);
  return new Set(
    lines.flatMap((_, i) => (i > start && i < end ? [i + 1] : []))
  );
};

const claimLines = (path: string, markdown: string): ReadonlySet<number> => {
  if (path === API_REFERENCE_INDEX) {
    return apiTableLines(markdown);
  }
  return isSectionIndex(path) ? pageListLines(markdown) : new Set();
};

/** The repository paths an index claims, in order, repeats included. */
const claimedPaths = (path: string, markdown: string): readonly string[] => {
  const lines = claimLines(path, markdown);
  if (lines.size === 0) {
    return [];
  }
  return extractMarkdownLinks(markdown).flatMap(({ line, target }) => {
    const claimed = lines.has(line) ? localLinkPath(path, target) : null;
    return claimed === null ? [] : [claimed];
  });
};

const reachableFrom = (
  start: string,
  claims: ReadonlyMap<string, readonly string[]>
): ReadonlySet<string> => {
  const reached = new Set([start]);
  // A set visits members added while it is being iterated.
  for (const path of reached) {
    for (const claimed of claims.get(path) ?? []) {
      reached.add(claimed);
    }
  }
  return reached;
};

const claimProblem = (
  index: string,
  claimed: string,
  sources: MarkdownSources
): readonly string[] => {
  if (!sources.has(claimed)) {
    return [`${index}: claims ${claimed}, which is not a documentation page`];
  }
  const reason = exclusionReason(claimed);
  return reason === undefined
    ? []
    : [`${index}: claims ${claimed}, which has no owner because ${reason}`];
};

/**
 * Check that every public page has exactly one owner and that ownership leads
 * back to the router. Only claims count: a link anywhere else is a
 * cross-reference, so it neither adds an owner nor hides an orphan.
 */
export const checkPageOwnership = (
  sources: MarkdownSources
): readonly string[] => {
  const claims = new Map(
    [...sources].map(([path, markdown]) => [path, claimedPaths(path, markdown)])
  );
  const owners = new Map<string, string[]>();
  for (const [index, claimedByIndex] of claims) {
    for (const claimed of claimedByIndex) {
      owners.set(claimed, [...(owners.get(claimed) ?? []), index]);
    }
  }
  const reached = reachableFrom(ROUTER, claims);
  const pages = [...sources.keys()].filter(
    (path) => exclusionReason(path) === undefined
  );
  return [
    ...[...claims].flatMap(([index, claimedByIndex]) =>
      claimedByIndex.flatMap((claimed) => claimProblem(index, claimed, sources))
    ),
    ...pages.flatMap((page) => {
      const pageOwners = owners.get(page) ?? [];
      if (pageOwners.length === 0) {
        return [
          `${page}: no owner. List it under "## Pages" in one section index.`,
        ];
      }
      if (pageOwners.length > 1) {
        return [
          `${page}: claimed ${pageOwners.length} times (${pageOwners.join(', ')}). Keep one.`,
        ];
      }
      return reached.has(page)
        ? []
        : [
            `${page}: not reachable from ${ROUTER} through its owner ${pageOwners[0]}`,
          ];
    }),
  ];
};

if (import.meta.main) {
  const sources = readMarkdownSources(resolve(import.meta.dir, '../..'));
  const failures = checkPageOwnership(sources);
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
  } else {
    const pages = [...sources.keys()].filter(
      (path) => exclusionReason(path) === undefined
    );
    console.log(
      `Page ownership check passed for ${String(pages.length)} public pages; ${String(sources.size - pages.length)} files are navigation roots or excluded.`
    );
  }
}
