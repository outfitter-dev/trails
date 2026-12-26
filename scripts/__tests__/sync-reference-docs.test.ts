import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  API_REFERENCE_DIR,
  PAGE_MARK,
  renderApiPages,
} from '../docs/api-reference.ts';
import { renderBlocks } from '../docs/blocks.ts';
import {
  listUndescribedExports,
  readPublicPackages,
  summarize,
} from '../docs/public-exports.ts';
import { readTopoTables } from '../docs/topo-schema.ts';

describe('package exports', () => {
  let root: string;

  const write = (path: string, content: string): void => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const renderDemo = async (): Promise<string> =>
    renderApiPages(await readPublicPackages(root)).get(
      `${API_REFERENCE_DIR}/demo.md`
    ) ?? '';

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'reference-docs-'));
    write(
      'package.json',
      JSON.stringify({
        name: 'root',
        private: true,
        workspaces: ['packages/*'],
      })
    );
    write(
      'tsconfig.json',
      JSON.stringify({
        compilerOptions: { module: 'ESNext', moduleResolution: 'bundler' },
      })
    );
    write(
      'packages/demo/package.json',
      JSON.stringify({
        exports: { '.': './src/index.ts', './package.json': './package.json' },
        name: '@fixture/demo',
        version: '1.0.0',
      })
    );
    write(
      'packages/demo/src/index.ts',
      [
        '/** Add two numbers. Never throws. */',
        'export const add = (left: number, right?: number): number => left + (right ?? 0);',
        'export interface Pair { readonly left: number }',
      ].join('\n')
    );
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  test('renders each export with its call, description and source', async () => {
    const page = await renderDemo();

    expect(page.startsWith(PAGE_MARK)).toBe(true);
    expect(page).toContain(
      '| [`add`](../../../packages/demo/src/index.ts) | `add(left, right?): number` | Add two numbers. |'
    );
    expect(page).toContain(
      '| [`Pair`](../../../packages/demo/src/index.ts) | |'
    );
    expect(page).not.toContain('package.json');
  });

  test('lists the exports without a doc comment', async () => {
    expect(listUndescribedExports(await readPublicPackages(root))).toEqual([
      'Pair (packages/demo/src/index.ts)',
    ]);
  });

  test('changes when an export is added', async () => {
    const before = await renderDemo();
    write(
      'packages/demo/src/index.ts',
      'export const add = 1;\nexport class Added {}\n'
    );
    const after = await renderDemo();

    expect(before).not.toContain('Added');
    expect(after).toContain('### `@fixture/demo` classes');
    expect(after).toContain('[`Added`]');
  });

  test('skips a comment that a blank line separates from the export', async () => {
    write(
      'packages/demo/src/index.ts',
      '/** About this file. */\n\nexport const add = 1;\n'
    );

    expect(await renderDemo()).not.toContain('About this file.');
  });

  test('shows what replaces a deprecated export', async () => {
    write(
      'packages/demo/src/index.ts',
      '/** @deprecated Use `sum`. Gone soon. */\nexport const add = 1;\n'
    );

    expect(await renderDemo()).toContain('| Deprecated: Use `sum`. |');
  });

  test('lists a type-only re-export of a value as a type alone', async () => {
    write(
      'packages/demo/src/source.ts',
      'export const Outcome = {};\nexport interface Outcome { ok: boolean }\nexport class Failure {}\nexport const kept = 1;\n'
    );
    write(
      'packages/demo/src/middle.ts',
      "export type { Failure, Outcome } from './source.js';\nexport { kept } from './source.js';\n"
    );
    write('packages/demo/src/index.ts', "export * from './middle.js';\n");
    const page = await renderDemo();
    const [runtime = '', types = ''] = page.split('### `@fixture/demo` types');

    expect(runtime).toContain('[`kept`]');
    expect(runtime).not.toMatch(/\[`(?:Failure|Outcome)`\]/u);
    expect(types).toContain('[`Failure`]');
    expect(types).toContain('[`Outcome`]');
  });

  test('fails on an export target it cannot read', async () => {
    write(
      'packages/demo/package.json',
      JSON.stringify({
        exports: { './styles': './src/styles.css' },
        name: '@fixture/demo',
        version: '1.0.0',
      })
    );

    await expect(readPublicPackages(root)).rejects.toThrow(
      '@fixture/demo/styles exports ./src/styles.css'
    );
  });

  test('leaves private packages out', async () => {
    write(
      'packages/hidden/package.json',
      JSON.stringify({
        exports: { '.': './src/index.ts' },
        name: '@fixture/hidden',
        private: true,
      })
    );
    write('packages/hidden/src/index.ts', 'export const secret = 1;\n');

    const packages = await readPublicPackages(root);

    expect(packages.map(({ name }) => name)).toEqual(['@fixture/demo']);
  });
});

describe('summarize', () => {
  test('keeps the first sentence and flattens links', () => {
    expect(
      summarize('Wraps {@link Layer} once,\ne.g. A here. Then more.')
    ).toBe('Wraps `Layer` once, e.g. A here.');
    expect(summarize('First part\n\nSecond part.')).toBe('First part');
  });
});

describe('renderBlocks', () => {
  const render = (source: string, names: readonly string[]): string =>
    renderBlocks({
      blocks: new Map(names.map((name) => [name, `new ${name}`])),
      namespace: 'demo',
      path: 'docs/demo.md',
      source,
    });
  const block = (name: string, content: string): string =>
    `<!-- demo:${name}:start -->\n${content}<!-- demo:${name}:end -->`;

  test('replaces only the marked text', () => {
    expect(render(`Before\n${block('a', 'old\n')}\nAfter`, ['a'])).toBe(
      `Before\n${block('a', 'new a\n')}\nAfter`
    );
  });

  test('fails when a page has no place for a block', () => {
    expect(() => render(block('a', ''), ['a', 'b'])).toThrow(
      'Needs exactly one demo:b marker pair.'
    );
  });

  test('keeps authored text when an end marker is lost', () => {
    const source = `<!-- demo:a:start -->\nold\nAuthored\n${block('a', 'old\n')}`;

    expect(() => render(source, ['a'])).toThrow(
      'Needs exactly one demo:a marker pair.'
    );
  });

  test('fails when a marker names nothing', () => {
    expect(() => render(block('gone', ''), [])).toThrow(
      'Nothing renders demo:gone.'
    );
  });
});

test('reads the topo store schema without touching the state home', () => {
  const home = mkdtempSync(join(tmpdir(), 'reference-docs-home-'));
  const previous = process.env['TRAILS_STATE_HOME'];
  process.env['TRAILS_STATE_HOME'] = home;
  try {
    expect(readTopoTables().get('topo_snapshots')).toMatch(
      /^CREATE TABLE topo_snapshots \(\n {2}id TEXT PRIMARY KEY,[\s\S]*\n\)$/u
    );
    expect([...new Bun.Glob('**/*').scanSync({ cwd: home })]).toEqual([]);
  } finally {
    if (previous === undefined) {
      delete process.env['TRAILS_STATE_HOME'];
    } else {
      process.env['TRAILS_STATE_HOME'] = previous;
    }
    rmSync(home, { force: true, recursive: true });
  }
});
