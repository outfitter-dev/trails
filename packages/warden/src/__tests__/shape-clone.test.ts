import { describe, expect, test } from 'bun:test';

import { collectProjectExportedShapes } from '../exported-shapes.js';
import { shapeClone } from '../rules/shape-clone.js';
import type { WardenPublicWorkspace } from '../workspaces.js';

const workspace = (name: string): WardenPublicWorkspace => ({
  hasExports: true,
  name: `@ontrails/${name}`,
  packageJsonPath: `/repo/packages/${name}/package.json`,
  rootDir: `/repo/packages/${name}`,
});

const publicWorkspaces = new Map(
  ['blob', 'core', 'kv', 'store'].map((name) => [name, workspace(name)])
);

/** Run the collector and the rule over `path: source` entries. */
const findings = (files: Readonly<Record<string, string>>) => {
  const sourceFiles = Object.entries(files).map(([path, sourceCode]) => ({
    filePath: `/repo/packages/${path}`,
    kind: 'typescript' as const,
    sourceCode,
  }));
  const exportedShapesBySignature = collectProjectExportedShapes({
    publicWorkspaces,
    sourceFiles,
  });
  return sourceFiles.flatMap(({ filePath, sourceCode }) =>
    shapeClone.checkWithContext(sourceCode, filePath, {
      exportedShapesBySignature,
      knownTrailIds: new Set(),
    })
  );
};

const PAGE_INPUT =
  'export interface PageInput { readonly cursor?: string; readonly limit: number }';

describe('shape-clone', () => {
  test('flags both sides of a type copied under another name', () => {
    const diagnostics = findings({
      'core/src/page.ts': PAGE_INPUT,
      'store/src/page.ts': `
// An alias, another field order and no readonly are still the same shape.
export type PageRequest = {
  limit: number;
  cursor?: string;
};
`,
    });

    expect(
      diagnostics.map(({ filePath, line, severity }) => ({
        filePath,
        line,
        severity,
      }))
    ).toEqual([
      {
        filePath: '/repo/packages/core/src/page.ts',
        line: 1,
        severity: 'warn',
      },
      {
        filePath: '/repo/packages/store/src/page.ts',
        line: 3,
        severity: 'warn',
      },
    ]);
    expect(diagnostics[1]?.message).toContain(
      'Exported type "PageRequest" in @ontrails/store has the same fields as "PageInput" in @ontrails/core (/repo/packages/core/src/page.ts:1).'
    );
  });

  test('flags a copy that keeps its name', () => {
    expect(
      findings({
        'core/src/page.ts': PAGE_INPUT,
        'store/src/page.ts': PAGE_INPUT,
      })
    ).toHaveLength(2);
  });

  test('flags a copy that an export list names', () => {
    const diagnostics = findings({
      'core/src/page.ts': PAGE_INPUT,
      'store/src/page.ts': `
interface Page { cursor?: string; limit: number }
interface Hidden { cursor?: string; limit: number }
export type { Page as PageRequest };
`,
    });

    expect(diagnostics).toHaveLength(2);
    expect(diagnostics[1]?.message).toContain('"PageRequest"');
    expect(diagnostics[0]?.message).not.toContain('Hidden');
  });

  test('tells a quoted name from an optional field', () => {
    expect(
      findings({
        'core/src/page.ts': `export interface Page { 'cursor?': string; limit: number }`,
        'store/src/page.ts': PAGE_INPUT,
      })
    ).toEqual([]);
  });

  test('skips an interface whose declarations merge', () => {
    expect(
      findings({
        'core/src/page.ts': PAGE_INPUT,
        'store/src/page.ts': `${PAGE_INPUT}
export interface PageInput { readonly required: boolean }
`,
      })
    ).toEqual([]);
  });

  test('ignores formatting, comments, quotes and nested readonly', () => {
    expect(
      findings({
        'core/src/page.ts':
          "export interface PageInput { readonly sort: readonly 'a b'[]; limit: number }",
        'store/src/page.ts':
          'export interface PageRequest { limit: number; sort: /* order */ "a b" [] }',
      })
    ).toHaveLength(2);
  });

  test('flags a copied generic type', () => {
    expect(
      findings({
        'core/src/page.ts':
          'export interface Page<T = string> { items: T[]; total: number }',
        'store/src/page.ts':
          'export type Results<T = string> = { items: T[]; total: number };',
      })
    ).toHaveLength(2);
  });

  test('compares a referenced type by the package that owns it', () => {
    const file = (imports: string, name: string, type: string) =>
      `${imports}\nexport interface ${name} { count: number; value: ${type} }`;

    expect(
      findings({
        'core/src/state.ts': file('export type State = string;', 'A', 'State'),
        'kv/src/state.ts': file(
          "import type { State as CoreState } from '@ontrails/core';",
          'B',
          'CoreState'
        ),
        'store/src/state.ts': file(
          "import type { State } from './own-state.js';",
          'C',
          'State'
        ),
      }).map(({ filePath }) => filePath)
    ).toEqual([
      '/repo/packages/core/src/state.ts',
      '/repo/packages/kv/src/state.ts',
    ]);
  });

  test.each([
    [
      'a type that each package declares',
      "type State = 'open'; export interface First { limit: number; value: State }",
      "type State = 'closed'; export interface Second { limit: number; value: State }",
    ],
    [
      'a schema that each package declares',
      "const state = z.literal('open'); export const first = z.object({ limit: z.number(), state });",
      "const state = z.literal('closed'); export const second = z.object({ limit: z.number(), state });",
    ],
    [
      'a type parameter default',
      'export interface First<T = string> { limit: number; value: T }',
      'export interface Second<T = number> { limit: number; value: T }',
    ],
    [
      'a type parameter constraint',
      'export interface First<T extends string> { limit: number; value: T }',
      'export interface Second<T> { limit: number; value: T }',
    ],
    [
      'a string literal type',
      "export interface First { limit: number; state: 'in progress' }",
      "export interface Second { limit: number; state: 'inprogress' }",
    ],
    [
      'a Zod literal',
      "export const first = z.object({ limit: z.number(), state: z.literal('a b') });",
      "export const second = z.object({ limit: z.number(), state: z.literal('ab') });",
    ],
    [
      'a pattern',
      'export const first = z.object({ limit: z.number(), state: z.string().regex(/a b/) });',
      'export const second = z.object({ limit: z.number(), state: z.string().regex(/ab/) });',
    ],
  ])('keeps the exact contents of %s', (_kind, first, second) => {
    expect(
      findings({ 'core/src/a.ts': first, 'store/src/b.ts': second })
    ).toEqual([]);
  });

  test('flags a copied Zod object schema', () => {
    const diagnostics = findings({
      'core/src/page.ts':
        'export const pageInput = z.object({ cursor: z.string().optional(), limit: z.number() });',
      'store/src/page.ts':
        'export const pageRequest = z.object({ limit: z.number(), cursor: z.string().optional() });',
    });

    expect(diagnostics).toHaveLength(2);
    expect(diagnostics[0]?.message).toContain('Exported schema "pageInput"');
  });

  test.each([
    [
      'a field type differs',
      'export interface PageRequest { cursor?: string; limit: string }',
    ],
    [
      'a field is required on one side only',
      'export interface PageRequest { cursor: string; limit: number }',
    ],
    [
      'one side has another field',
      'export interface PageRequest { cursor?: string; limit: number; sort: string }',
    ],
    [
      'one side extends another type',
      'export interface PageRequest extends Base { cursor?: string; limit: number }',
    ],
    [
      'one side has a method',
      'export interface PageRequest { cursor?: string; limit: number; next(): void }',
    ],
    [
      'one side aliases its owner',
      "import type { PageInput } from '@ontrails/core';\nexport type PageRequest = PageInput;",
    ],
    [
      'one side is not exported',
      'interface PageRequest { cursor?: string; limit: number }',
    ],
  ])('stays quiet when %s', (_reason, sourceCode) => {
    expect(
      findings({
        'core/src/page.ts': PAGE_INPUT,
        'store/src/page.ts': sourceCode,
      })
    ).toEqual([]);
  });

  test('stays quiet inside one package, in tests and in unpublished packages', () => {
    const copy = PAGE_INPUT.replace('PageInput', 'PageRequest');
    expect(
      findings({
        'core/src/page.ts': PAGE_INPUT,
        'core/src/request.ts': copy,
        'private/src/page.ts': copy,
        'store/src/__tests__/page.ts': copy,
      })
    ).toEqual([]);
  });

  test('ignores a shape with one field', () => {
    expect(
      findings({
        'core/src/a.ts': 'export interface First { id: string }',
        'store/src/b.ts': 'export interface Second { id: string }',
      })
    ).toEqual([]);
  });

  test.each([
    ['another name', 'TableOptions'],
    ['a recorded name', 'BlobResourceOptions'],
  ])(
    'accepts a recorded group but flags a new package with %s',
    (_case, newcomer) => {
      const options = (name: string) =>
        `export interface ${name} { description?: string; meta?: object }`;
      const recorded = {
        'blob/src/resource.ts': options('BlobResourceOptions'),
        'kv/src/resource.ts': options('KvResourceOptions'),
      };

      expect(findings(recorded)).toEqual([]);
      expect(
        findings({
          ...recorded,
          'store/src/table.ts': options(newcomer),
        }).map(({ filePath }) => filePath)
      ).toEqual([
        '/repo/packages/blob/src/resource.ts',
        '/repo/packages/kv/src/resource.ts',
        '/repo/packages/store/src/table.ts',
      ]);
    }
  );
});
