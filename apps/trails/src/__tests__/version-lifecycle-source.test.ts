import { afterEach, describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

import type { Trail } from '@ontrails/core';
import {
  findConfigProperty,
  findTrailDefinitions,
  parseWithDiagnostics,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

import { deprecateTrail } from '../trails/deprecate.js';
import { reviseTrail } from '../trails/revise.js';
import { runTrail } from './run-trail.fixture.js';

const HEADER = `import { Result, topo, trail } from '@ontrails/core';
import { z } from 'zod';

`;
const FOOTER = `
export const app = topo('life-source', { t });
`;
const HISTORICAL_ENTRY = `input: z.object({}), output: z.object({ n: z.number() }), implementation: () => Result.ok({ n: 0 })`;

const PLAIN_CONFIG = `{
  implementation: () => Result.ok({ n: 1 }),
  input: z.object({}),
  output: z.object({ n: z.number() }),
}`;

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

const writeApp = (
  config: string
): { readonly dir: string; readonly file: string } => {
  const dir = mkdtempSync(join(resolve('.'), '.trails-life-source-'));
  tempDirs.push(dir);
  mkdirSync(join(dir, 'src'), { recursive: true });
  const file = join(dir, 'src', 'app.ts');
  writeFileSync(file, `${HEADER}const t = trail('x.a', ${config});\n${FOOTER}`);
  return { dir, file };
};

const edit = async <I, O>(
  lifecycleTrail: Trail<I, O>,
  config: string,
  input: Record<string, unknown>
): Promise<string> => {
  const { dir, file } = writeApp(config);
  const result = await runTrail(
    lifecycleTrail,
    { module: './src/app.ts', ...input },
    { cwd: dir }
  );
  if (result.isErr()) {
    throw result.error;
  }
  return readFileSync(file, 'utf8');
};

const configOf = (source: string): AstNode => {
  const parsed = parseWithDiagnostics('app.ts', source);
  expect(parsed.diagnostics).toEqual([]);
  if (parsed.ast === null) {
    throw new Error('Expected an AST');
  }
  const [definition] = findTrailDefinitions(parsed.ast);
  if (definition === undefined) {
    throw new Error('Expected a trail definition');
  }
  return definition.config;
};

const textAt = (
  source: string,
  ...path: readonly string[]
): string | undefined => {
  let node: AstNode | undefined = configOf(source);
  for (const key of path) {
    node = (node && findConfigProperty(node, key)?.value) as
      | AstNode
      | undefined;
    if (node?.type === 'TSAsExpression') {
      node = node['expression'] as AstNode;
    }
  }
  return node === undefined ? undefined : source.slice(node.start, node.end);
};

const revise = (config: string, as = 'revision'): Promise<string> =>
  edit(reviseTrail, config, { as, target: 'x.a' });

const deprecate = (config: string): Promise<string> =>
  edit(deprecateTrail, config, { note: 'old', target: 'x.a@1' });

const STATUS = `{ state: 'deprecated', note: "old" }`;

describe('version lifecycle source edits', () => {
  test.each(['revision', 'fork'])(
    '%s adds the comma a last property is missing',
    async (as) => {
      const source = await revise(
        `{
  implementation: () => Result.ok({ n: 1 }),
  input: z.object({}),
  output: z.object({ n: z.number() }) // a count, not a list
}`,
        as
      );

      expect(textAt(source, 'version')).toBe('2');
      expect(textAt(source, 'versions', '1', 'output')).toBe(
        'z.object({ n: z.number() })'
      );
      expect(source).toContain('// a count, not a list');
    }
  );

  test('revise edits a trail written on one line', async () => {
    const source = await revise(
      `{ implementation: () => Result.ok({ n: 1 }), input: z.object({}), output: z.object({ n: z.number() }) }`
    );

    expect(textAt(source, 'versions', '1', 'input')).toBe('z.object({})');
  });

  test('revise reads past quotes and braces in comments', async () => {
    const source = await revise(`{
  implementation: () => {
    // don't cache this
    return Result.ok({ n: 1 });
  },
  input: z.object({ /* } */ q: z.string().optional() }),
  output: z.object({
    // it's a count
    n: z.number(),
  }),
}`);

    expect(textAt(source, 'versions', '1', 'input')).toBe(
      'z.object({ /* } */ q: z.string().optional() })'
    );
    expect(textAt(source, 'versions', '1', 'output')).toContain(
      'n: z.number()'
    );
  });

  test('fork copies an implementation written as a method', async () => {
    const source = await revise(
      `{
  async implementation() {
    return Result.ok({ n: 1 });
  },
  input: z.object({}),
  output: z.object({ n: z.number() }),
}`,
      'fork'
    );

    expect(textAt(source, 'versions', '1', 'implementation')).toStartWith(
      'async function () {'
    );
  });

  test('deprecate adds the comma a last entry property is missing', async () => {
    const source = await deprecate(`{
  implementation: () => Result.ok({ n: 1 }),
  input: z.object({}),
  output: z.object({ n: z.number() }),
  version: 2,
  versions: {
    1: {
      input: z.object({}),
      output: z.object({ n: z.number() }),
      implementation: () => Result.ok({ n: 0 })
    }
  }
}`);

    expect(textAt(source, 'versions', '1', 'status')).toBe(STATUS);
  });

  test.each([
    ['spaced', `{ 1: { ${HISTORICAL_ENTRY} } }`],
    ['tight', `{1: {${HISTORICAL_ENTRY}}}`],
    ['trailing commas', `{ 1: { ${HISTORICAL_ENTRY}, }, }`],
    ['const assertion', `{ 1: { ${HISTORICAL_ENTRY} } } as const`],
  ])(
    'deprecate marks the version in a one-line entry (%s)',
    async (_name, versions) => {
      const source = await deprecate(`{
  implementation: () => Result.ok({ n: 1 }),
  input: z.object({}),
  output: z.object({ n: z.number() }),
  version: 2,
  versions: ${versions},
}`);

      expect(textAt(source, 'versions', '1', 'status')).toBe(STATUS);
      expect(textAt(source, 'status')).toBeUndefined();
    }
  );

  test('revise refuses a file that is not valid UTF-8', async () => {
    const { dir, file } = writeApp(`{
  implementation: () => Result.ok({ n: 1 }),
  input: z.object({}),
  output: z.object({ n: z.number() }),
}`);
    const latin1 = Buffer.from(
      `// caf\u00E9\n${readFileSync(file, 'utf8')}`,
      'latin1'
    );
    writeFileSync(file, latin1);
    const result = await runTrail(
      reviseTrail,
      { module: './src/app.ts', target: 'x.a' },
      { cwd: dir }
    );

    expect(result.isErr()).toBe(true);
    expect(readFileSync(file)).toEqual(latin1);
  });

  test.each([
    ['does not mention the trail', '// caf\u00E9\n'],
    ['only refers to the trail', "// caf\u00E9\nexport const id = 'x.a';\n"],
  ])(
    'revise passes over a file that is not valid UTF-8 and %s',
    async (_name, legacySource) => {
      const { dir, file } = writeApp(PLAIN_CONFIG);
      const legacy = Buffer.from(legacySource, 'latin1');
      // Sorted before app.ts, so the search reads it first.
      writeFileSync(join(dir, 'src', 'aa-legacy.ts'), legacy);

      const result = await runTrail(
        reviseTrail,
        { module: './src/app.ts', target: 'x.a' },
        { cwd: dir }
      );

      expect(result.isOk()).toBe(true);
      expect(textAt(readFileSync(file, 'utf8'), 'version')).toBe('2');
      expect(readFileSync(join(dir, 'src', 'aa-legacy.ts'))).toEqual(legacy);
    }
  );

  test.each([
    ['as const', `(${PLAIN_CONFIG} as const)`],
    ['satisfies', `${PLAIN_CONFIG} satisfies object`],
  ])('revise edits a config written with %s', async (_name, config) => {
    const source = await revise(config);

    expect(source).toContain('version: 2,');
    expect(source).toContain('versions: {');
  });

  test('revise adds a version beside a spread that has none', async () => {
    const source = await revise(
      `{ ...{ description: 'Shared' }, ${PLAIN_CONFIG.slice(1)}`
    );

    expect(textAt(source, 'version')).toBe('2');
  });

  test.each([
    [
      'a version from a spread',
      `{ ...{ version: 1 }, ${PLAIN_CONFIG.slice(1)}`,
      'Cannot edit version in',
    ],
    [
      'versions under a computed key',
      `{ version: 2, ['ver' + 'sions']: { 1: { ${HISTORICAL_ENTRY} } }, ${PLAIN_CONFIG.slice(1)}`,
      'Cannot edit versions in',
    ],
    [
      'a config that is not an object literal',
      `Object.assign(${PLAIN_CONFIG})`,
      'its config must be an object literal',
    ],
  ])('revise refuses %s', async (_name, config, message) => {
    const { dir, file } = writeApp(config);
    const before = readFileSync(file, 'utf8');
    const result = await runTrail(
      reviseTrail,
      { module: './src/app.ts', target: 'x.a' },
      { cwd: dir }
    );

    expect(result.isErr() && result.error.message).toContain(message);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  test('deprecate refuses versions it cannot edit in place', async () => {
    const { dir, file } = writeApp(`{
  implementation: () => Result.ok({ n: 1 }),
  input: z.object({}),
  output: z.object({ n: z.number() }),
  version: 2,
  versions: Object.fromEntries([[1, { ${HISTORICAL_ENTRY} }]]),
}`);
    const before = readFileSync(file, 'utf8');
    const result = await runTrail(
      deprecateTrail,
      { module: './src/app.ts', note: 'old', target: 'x.a@1' },
      { cwd: dir }
    );

    expect(result.isErr()).toBe(true);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});
