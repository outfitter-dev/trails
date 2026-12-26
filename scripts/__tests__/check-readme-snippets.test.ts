import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import {
  extractSnippets,
  listDuplicateReadmeConfigs,
  listUnexpectedReadmeConfigs,
  listUnconfiguredReadmes,
  parseImportedBindings,
  README_SNIPPET_CONFIGS,
  typecheckReadmes,
} from '../check-readme-snippets.ts';

describe('parseImportedBindings', () => {
  test('captures multiline named imports', () => {
    const bindings = parseImportedBindings(`import {
  createMemorySink,
  registerTraceSink,
} from '@ontrails/observability';`);

    expect(bindings).toEqual([
      {
        moduleSpecifier: '@ontrails/observability',
        name: 'createMemorySink',
      },
      {
        moduleSpecifier: '@ontrails/observability',
        name: 'registerTraceSink',
      },
    ]);
  });

  test('skips type-only imports while keeping runtime bindings', () => {
    const bindings = parseImportedBindings(`import {
  type MemorySink,
  createMemorySink as makeMemorySink,
  registerTraceSink,
} from '@ontrails/observability';
import type { Topo } from '@ontrails/core';`);

    expect(bindings).toEqual([
      {
        moduleSpecifier: '@ontrails/observability',
        name: 'createMemorySink',
      },
      {
        moduleSpecifier: '@ontrails/observability',
        name: 'registerTraceSink',
      },
    ]);
  });
});

describe('extractSnippets', () => {
  test('captures TypeScript fence metadata with source lines', () => {
    const snippets = extractSnippets(`# Example

\`\`\`typescript
const value = 1;
\`\`\`

\`\`\`tsx
const element = <div />;
\`\`\`
`);

    expect(snippets).toEqual([
      {
        code: 'const value = 1;',
        extension: 'ts',
        line: 4,
      },
      {
        code: 'const element = <div />;',
        extension: 'tsx',
        line: 8,
      },
    ]);
  });

  test('reports the opening line for unclosed TypeScript fences', () => {
    expect(() =>
      extractSnippets('```typescript\nconst value = 1;', 'README.md')
    ).toThrow(
      'Unclosed TypeScript code fence in README.md (opened at line 1).'
    );
  });
});

describe('typecheckReadmes', () => {
  const config = { readmePath: 'packages/core/README.md' };
  const render = (argument: string) => () =>
    [
      '```typescript',
      "import { NotFoundError } from '@ontrails/core';",
      `export const error = new NotFoundError(${argument});`,
      '```',
    ].join('\n');

  test('accepts a first-party call with the right argument types', () => {
    expect(typecheckReadmes([config], render("'missing'"))).toEqual([
      { readmePath: config.readmePath, snippetCount: 1 },
    ]);
  }, 60_000);

  test('rejects a first-party call with a wrong argument type', () => {
    expect(() => typecheckReadmes([config], render('42'))).toThrow('TS2345');
  }, 60_000);
});

describe('README_SNIPPET_CONFIGS', () => {
  test('classifies every package, app, and adapter README in the v1 inventory', () => {
    expect(listUnconfiguredReadmes(README_SNIPPET_CONFIGS)).toEqual([]);
    expect(listUnexpectedReadmeConfigs(README_SNIPPET_CONFIGS)).toEqual([]);
    expect(listDuplicateReadmeConfigs(README_SNIPPET_CONFIGS)).toEqual([]);
  });

  test('reports duplicate README snippet configs', () => {
    const [firstConfig] = README_SNIPPET_CONFIGS;

    expect(
      listDuplicateReadmeConfigs([
        ...README_SNIPPET_CONFIGS,
        firstConfig,
        firstConfig,
      ])
    ).toEqual([firstConfig.readmePath]);
  });

  test('requires scoped permits in published scaffold and operator compile commands', () => {
    const standaloneCommand =
      'bunx @ontrails/trails create my-app --permit \'{"actors":[],"id":"local-dev","scopes":["project:write"]}\'';
    const workspaceCommand =
      'bunx @ontrails/trails create my-app --workspace --permit \'{"actors":[],"id":"local-dev","scopes":["project:write"]}\'';
    const publishedGuides = [
      new URL('../../apps/trails/README.md', import.meta.url),
      new URL('../../docs/start/getting-started.md', import.meta.url),
      new URL(
        '../../plugin/skills/trails/references/getting-started.md',
        import.meta.url
      ),
    ];

    for (const guide of publishedGuides) {
      // Permit coverage applies to pinned and unversioned CLI examples alike.
      const markdown = readFileSync(guide, 'utf8').replaceAll(
        /(bunx @ontrails\/trails)@\S+(?= create\b)/g,
        '$1'
      );

      expect(markdown).toContain(standaloneCommand);
      expect(markdown).toContain(workspaceCommand);
    }

    const operatorReadme = readFileSync(
      new URL('../../apps/trails/README.md', import.meta.url),
      'utf8'
    );

    expect(operatorReadme).toContain(
      'trails compile --permit \'{"actors":[],"id":"local-dev","scopes":["topo:write"]}\''
    );
    expect(operatorReadme).toContain(
      'trails compile --app my-app --permit \'{"actors":[],"id":"local-dev","scopes":["topo:write"]}\''
    );
  });

  test('requires locally resolvable permitted compile commands in published guides', () => {
    const standaloneCommand =
      'bun run compile --permit \'{"actors":[],"id":"local-dev","scopes":["topo:write"]}\'';
    const workspaceCommand =
      'bunx trails compile --app my-app --permit \'{"actors":[],"id":"local-dev","scopes":["topo:write"]}\'';
    const publishedGuides = [
      new URL('../../docs/start/getting-started.md', import.meta.url),
      new URL(
        '../../plugin/skills/trails/references/getting-started.md',
        import.meta.url
      ),
    ];

    for (const guide of publishedGuides) {
      const markdown = readFileSync(guide, 'utf8');

      expect(markdown).toContain(standaloneCommand);
      expect(markdown).toContain(workspaceCommand);
    }
  });

  test('keeps published HTTP surface guidance on the bin entry layout', () => {
    const appReadme = readFileSync(
      new URL('../../apps/trails/README.md', import.meta.url),
      'utf8'
    );
    const pluginGettingStarted = readFileSync(
      new URL(
        '../../plugin/skills/trails/references/getting-started.md',
        import.meta.url
      ),
      'utf8'
    );

    expect(appReadme).toContain('Generated surfaces live under `bin/`');
    expect(pluginGettingStarted).toContain('Create `bin/http.ts`');
    expect(pluginGettingStarted.match(/from '\.\.\/src\/app'/gu)).toHaveLength(
      4
    );
  });
});
