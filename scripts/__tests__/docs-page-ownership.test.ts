import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { checkPageOwnership } from '../docs/page-ownership.ts';
import {
  exclusionReason,
  PAGE_EXCLUSIONS,
  readMarkdownSources,
} from '../docs/page-population.ts';

const router = `# Docs

## Pages

- [Guides](guides/README.md): do a task.
- [Reference](reference/api-reference.md): look it up.
`;
const guides = `# Guides

Also read [Core](../../packages/core/README.md).

## Pages

- [Testing](testing.md#start): test a trail.
- [Core](../../packages/core/README.md): define a trail.
`;
const apiReference = `# API

<!-- api-reference:packages:start -->
| [core](./api/core.md) |
<!-- api-reference:packages:end -->

- [Testing](../guides/testing.md)
`;

const docs = (
  changes: Readonly<Record<string, string | null>> = {}
): ReadonlyMap<string, string> =>
  new Map(
    Object.entries({
      'README.md': '# Front door\n',
      'docs/guides/README.md': guides,
      'docs/guides/testing.md': '# Testing\n',
      'docs/index.md': router,
      'docs/reference/api-reference.md': apiReference,
      'docs/reference/api/core.md': '# Core exports\n',
      'packages/core/README.md': '# Core\n',
      ...changes,
    }).flatMap(([path, text]) => (text === null ? [] : [[path, text]]))
  );

const fixtures: string[] = [];
afterEach(() => {
  for (const root of fixtures.splice(0)) {
    rmSync(root, { force: true, recursive: true });
  }
});

describe('checkPageOwnership', () => {
  test('accepts one claim for each page, including generated API pages', () => {
    expect(checkPageOwnership(docs())).toEqual([]);
  });

  test.each([
    'docs/guides/new.md',
    'docs/loose.md',
    'docs/reference/api/new.md',
    'packages/new/README.md',
    'examples/new/README.md',
  ])('rejects %s without an owner', (path) => {
    const failures = checkPageOwnership(docs({ [path]: '# New\n' }));
    expect(failures).toHaveLength(1);
    expect(failures[0]).toStartWith(`${path}: no owner.`);
  });

  test.each([
    ['prose under Pages', '## Pages\n\nSee [New](new.md).\n'],
    ['a list under another heading', '## Related\n\n- [New](new.md)\n'],
    ['a list after Pages ends', '## Pages\n\n## Next\n\n- [New](new.md)\n'],
    ['a table under Pages', '## Pages\n\n| [New](new.md) |\n| --- |\n'],
    [
      'a number that continues a paragraph',
      '## Pages\n\nSee options\n2. [New](new.md)\n',
    ],
    [
      'a list after an indented heading',
      '## Pages\n\n  ## Next\n\n- [New](new.md)\n',
    ],
    ['an image', '## Pages\n\n- ![New](new.md)\n'],
    [
      'a definition inside the list',
      '## Pages\n\n- See below.\n\n  [new]: new.md\n\n## Next\n\n[New]\n',
    ],
    ['fenced code', '```md\n## Pages\n\n- [New](new.md)\n```\n'],
  ])('does not treat %s as a claim', (_name, section) => {
    const failures = checkPageOwnership(
      docs({
        'docs/concepts/README.md': `# Concepts\n\n${section}`,
        'docs/concepts/new.md': '# New\n',
        'docs/index.md': `${router}- [Concepts](concepts/README.md): learn.\n`,
      })
    );
    expect(failures).toHaveLength(1);
    expect(failures[0]).toStartWith('docs/concepts/new.md: no owner.');
  });

  test('ignores a Pages list outside a section index', () => {
    const failures = checkPageOwnership(
      docs({
        'docs/guides/new.md': '# New\n',
        'docs/guides/testing.md': '# Testing\n\n## Pages\n\n- [New](new.md)\n',
      })
    );
    expect(failures).toHaveLength(1);
    expect(failures[0]).toStartWith('docs/guides/new.md: no owner.');
  });

  test('accepts claims grouped under subheadings and nested lists', () => {
    expect(
      checkPageOwnership(
        docs({
          'docs/guides/README.md': `${guides}\n### More\n\n- Group\n  - [New](new.md): try it.\n`,
          'docs/guides/new.md': '# New\n',
        })
      )
    ).toEqual([]);
  });

  test.each([
    ['a full reference', '## Pages\n\n- [Try it][ New ]\n\n[new]: new.md\n'],
    ['a collapsed reference', '## Pages\n\n- [New][]\n\n[new]: new.md\n'],
    ['a shortcut reference', '## Pages\n\n- [New]\n\n[new]: new.md\n'],
    ['an unindented continuation line', '## Pages\n\n- New:\n[New](new.md)\n'],
    ['an indented heading', '  ## Pages\n\n- [New](new.md)\n'],
    ['a closed heading', '## Pages ##\n\n- [New](new.md)\n'],
    ['an underlined heading', 'Pages\n---\n\n- [New](new.md)\n'],
    ['a link around an image', '## Pages\n\n- [![New](a.png)](new.md)\n'],
  ])('accepts %s as a claim', (_name, section) => {
    expect(
      checkPageOwnership(
        docs({
          'docs/concepts/README.md': `# Concepts\n\n${section}`,
          'docs/concepts/new.md': '# New\n',
          'docs/index.md': `${router}- [Concepts](concepts/README.md): learn.\n`,
        })
      )
    ).toEqual([]);
  });

  test('rejects a page claimed by two indexes', () => {
    expect(
      checkPageOwnership(
        docs({ 'docs/index.md': `${router}- [Testing](guides/testing.md)\n` })
      )
    ).toEqual([
      'docs/guides/testing.md: claimed 2 times (docs/guides/README.md, docs/index.md). Keep one.',
    ]);
  });

  test('rejects a claim on a missing page', () => {
    expect(
      checkPageOwnership(docs({ 'docs/guides/testing.md': null }))
    ).toEqual([
      'docs/guides/README.md: claims docs/guides/testing.md, which is not a documentation page',
    ]);
  });

  test('rejects a claim on an excluded page or a navigation root', () => {
    const failures = checkPageOwnership(
      docs({
        'docs/adr/0001-names.md': '# Names\n',
        'docs/index.md': `${router}- [Names](adr/0001-names.md)\n- [Home](../README.md)\n`,
      })
    );
    expect(failures).toHaveLength(2);
    expect(failures[0]).toContain('claims docs/adr/0001-names.md');
    expect(failures[1]).toContain('claims README.md');
  });

  test('rejects section indexes that own each other but not from the router', () => {
    const failures = checkPageOwnership(
      docs({
        'docs/a/README.md': '# A\n\n## Pages\n\n- [B](../b/README.md)\n',
        'docs/b/README.md': '# B\n\n## Pages\n\n- [A](../a/README.md)\n',
        // A cross-reference from the router does not repair the cycle.
        'docs/index.md': `${router}\n## Related\n\n- [A](a/README.md)\n`,
      })
    );
    expect(failures).toEqual([
      'docs/a/README.md: not reachable from docs/index.md through its owner docs/b/README.md',
      'docs/b/README.md: not reachable from docs/index.md through its owner docs/a/README.md',
    ]);
  });
});

describe('page population', () => {
  test('finds unlinked and untracked pages and skips other Markdown', () => {
    const root = mkdtempSync(join(tmpdir(), 'trails-docs-pages-'));
    fixtures.push(root);
    Bun.spawnSync(['git', 'init', '--quiet'], { cwd: root });
    for (const path of [
      '.gitignore',
      'docs/guides/orphan.md',
      'docs/page.mdx',
      'ignored/README.md',
      'packages/core/CHANGELOG.md',
      'packages/core/README.md',
      'packages/core/docs/README.md',
    ]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), 'ignored/\n');
    }
    expect([...readMarkdownSources(root).keys()]).toEqual([
      'docs/guides/orphan.md',
      'docs/page.mdx',
      'packages/core/README.md',
      'packages/core/docs/README.md',
    ]);
  });

  test.each([
    'docs/adr/0062-documentation-architecture.md',
    'docs/adr/drafts/20260406-documentation-structure.md',
    'docs/adr/proposals/reset/history.md',
    '.agents/plans/one/README.md',
    '.skillset/plugins/trails/README.md',
    'plugin/README.md',
    'plugins/trails/agents/README.md',
  ])('excludes %s with a reason', (path) => {
    expect(exclusionReason(path)).toBeString();
  });

  test.each([
    'docs/adr/README.md',
    'docs/adr/notes.md',
    'docs/releases/beta14.md',
    'packages/oxlint-plugin/README.md',
    'tools/new/README.md',
  ])('keeps %s in the public population', (path) => {
    expect(exclusionReason(path)).toBeUndefined();
  });

  test('has no exclusion that matches nothing in this repository', () => {
    const paths = [
      ...readMarkdownSources(resolve(import.meta.dir, '../..')).keys(),
    ];
    expect(
      PAGE_EXCLUSIONS.filter(
        ({ pattern }) =>
          !paths.some((path) => new Bun.Glob(pattern).match(path))
      )
    ).toEqual([]);
  });
});
