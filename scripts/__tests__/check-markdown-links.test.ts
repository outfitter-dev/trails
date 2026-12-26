import { describe, expect, test } from 'bun:test';

import {
  checkMarkdownDocumentLinks,
  collectAnchors,
  discoverMarkdownFiles,
  extractMarkdownLinks,
} from '../check-markdown-links.ts';

describe('discoverMarkdownFiles', () => {
  test('includes canonical Skillset source', () => {
    expect(discoverMarkdownFiles()).toContain(
      '.skillset/plugins/trails/skills/trails/SKILL.md'
    );
    expect(discoverMarkdownFiles()).toContain(
      '.skillset/plugins/trails-dev/skills/trails-editorial/SKILL.md'
    );
  });
});

describe('extractMarkdownLinks', () => {
  test('preserves source order for multiple links on one line', () => {
    expect(
      extractMarkdownLinks('[First](first.md) [Second](second.md)')
    ).toEqual([
      { line: 1, target: 'first.md', text: 'First' },
      { line: 1, target: 'second.md', text: 'Second' },
    ]);
  });

  test('skips fenced code blocks while collecting markdown links', () => {
    const links = extractMarkdownLinks(`See [Guide](guide.md).

\`\`\`ts
const fake = "[Broken](missing.md)";
\`\`\`

[ADR]: docs/adr.md "Decision record"
`);

    expect(links).toEqual([
      { line: 1, target: 'guide.md', text: 'Guide' },
      { line: 7, target: 'docs/adr.md', text: 'ADR' },
    ]);
  });

  test('strips inline code before scanning links', () => {
    const links = extractMarkdownLinks(
      'Use `[fake](missing.md)` but keep [real](docs/index.md).'
    );

    expect(links).toEqual([{ line: 1, target: 'docs/index.md', text: 'real' }]);
  });
});

describe('collectAnchors', () => {
  test('matches GitHub-style heading anchors and duplicates', () => {
    const anchors = collectAnchors(`# Hello, World!

## Hello World

## \`deriveCliCommands()\`

## Build & Deploy

## A - B
`);

    expect([...anchors]).toEqual([
      'hello-world',
      'hello-world-1',
      'deriveclicommands',
      'build--deploy',
      'a---b',
    ]);
  });

  test('skips fenced code blocks while collecting heading anchors', () => {
    const anchors = collectAnchors(`# Real

\`\`\`md
# Not Real
\`\`\`

## Also Real
`);

    expect([...anchors]).toEqual(['real', 'also-real']);
  });
});

describe('checkMarkdownDocumentLinks', () => {
  test('does not reinterpret encoded separators as local path boundaries', () => {
    const failures = checkMarkdownDocumentLinks(
      'docs/example.md',
      '[Encoded](%2Fdocs/index.md) [Backslash](folder%5Cindex.md)',
      {
        targetExists: () => true,
      }
    );
    expect(failures.map(({ message }) => message)).toEqual([
      'target has invalid URL path encoding',
      'target has invalid URL path encoding',
    ]);
  });

  test('decodes Markdown character references in paths and fragments', () => {
    const documents = new Map([['docs/a&b.md', '# Details\n']]);
    expect(
      checkMarkdownDocumentLinks(
        'docs/example.md',
        '[Entity](a&amp;b.md&#35;details)',
        {
          readAnchors: (path) => collectAnchors(documents.get(path) ?? ''),
          targetExists: (path) => documents.has(path),
        }
      )
    ).toEqual([]);
  });

  test('normalizes Markdown escapes before interpreting URL query and fragment separators', () => {
    const documents = new Map([['docs/index.md', '# New to Trails\n']]);
    const failures = checkMarkdownDocumentLinks(
      'docs/example.md',
      String.raw`[Fragment](index.md\#new-to-trails) [Query](index.md\?view=plain)`,
      {
        readAnchors: (path) => collectAnchors(documents.get(path) ?? ''),
        targetExists: (path) => documents.has(path),
      }
    );
    expect(failures).toEqual([]);
  });

  test('reports missing relative targets with source line detail', () => {
    const failures = checkMarkdownDocumentLinks(
      'docs/example.md',
      '[Missing](missing.md)'
    );

    expect(failures).toEqual([
      {
        line: 1,
        message: 'target does not exist: docs/missing.md',
        sourcePath: 'docs/example.md',
        target: 'missing.md',
        text: 'Missing',
      },
    ]);
  });

  test('checks anchors in existing target documents', () => {
    const documents = new Map([['docs/index.md', '# New to Trails\n']]);
    const failures = checkMarkdownDocumentLinks(
      'docs/example.md',
      '[Good](index.md#new-to-trails)\n[Bad](index.md#not-here)',
      {
        readAnchors: (path) => collectAnchors(documents.get(path) ?? ''),
        targetExists: (path) => documents.has(path),
      }
    );

    expect(failures).toEqual([
      {
        line: 2,
        message: 'anchor does not exist in docs/index.md: #not-here',
        sourcePath: 'docs/example.md',
        target: 'index.md#not-here',
        text: 'Bad',
      },
    ]);
  });
});
