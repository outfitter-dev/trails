import { testTempDir } from '@ontrails/test-support';
import { beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CLI_BIN = resolve(import.meta.dir, '../../bin/trails.ts');
const CORE_MODULE = import.meta.resolve('@ontrails/core');
const ZOD_MODULE = import.meta.resolve('zod');
const PERMIT = JSON.stringify({
  actors: [],
  id: 'revise-lock-test',
  scopes: ['topo:write', 'version:write'],
});

describe('trails revise compared with the committed lock', () => {
  let dir = '';
  let appPath = '';

  const appSource = (
    inputFields: string,
    { extra = '', fields = '' }: { extra?: string; fields?: string } = {}
  ): string => `import { Result, topo, trail } from ${JSON.stringify(CORE_MODULE)};
import { z } from ${JSON.stringify(ZOD_MODULE)};

export const quoteTrail = trail('quote', {
  implementation: async () => Result.ok({ ok: true }),
  input: z.object({ ${inputFields} }),
  output: z.object({ ok: z.boolean() }),
  ${fields}
});
${extra}
export default topo('revise-lock-fixture', { quoteTrail${extra === '' ? '' : ', extraTrail'} });
`;

  const writeApp = (...args: Parameters<typeof appSource>): void => {
    writeFileSync(appPath, appSource(...args));
  };

  const cli = (...args: readonly string[]) => {
    const proc = Bun.spawnSync(
      [process.execPath, CLI_BIN, ...args, '--permit', PERMIT],
      { cwd: dir, env: { ...process.env } }
    );
    return {
      exitCode: proc.exitCode,
      output: `${proc.stdout.toString()}${proc.stderr.toString()}`,
    };
  };

  const compile = (...args: readonly string[]) =>
    cli('compile', '--root-dir', dir, '--module', './src/app.ts', ...args);

  const revise = () => cli('revise', 'quote', '--module', './src/app.ts');

  beforeEach(() => {
    dir = testTempDir('trails-revise-lock-', {
      files: { 'src/app.ts': appSource('city: z.string()') },
    });
    appPath = join(dir, 'src', 'app.ts');
    expect(compile().exitCode).toBe(0);
    expect(existsSync(join(dir, 'trails.lock'))).toBe(true);
  });

  test('refuses after a schema edit and leaves the source alone', () => {
    writeApp('city: z.string(), team: z.string()');
    const edited = readFileSync(appPath, 'utf8');

    const result = revise();

    expect(result.exitCode).not.toBe(0);
    expect(result.output).toContain('Required input field "team" added');
    expect(result.output).toContain('undo the schema edit');
    expect(readFileSync(appPath, 'utf8')).toBe(edited);
  });

  test('refuses when the edit also states the version', () => {
    writeApp('city: z.string(), team: z.string()', { fields: 'version: 1,' });

    expect(revise().output).toContain('Required input field "team" added');
  });

  test('refuses when union options move, because the first match wins', () => {
    const city = 'z.object({ city: z.string() })';
    writeApp(`place: z.union([${city}, z.object({})])`);
    expect(compile('--force').exitCode).toBe(0);
    writeApp(`place: z.union([z.object({}), ${city}])`);

    const result = revise();

    expect(result.exitCode).not.toBe(0);
    expect(result.output).toContain('Input union options are in another order');
  });

  test('refuses when a moved union option also lists its fields in another order', () => {
    writeApp(
      'place: z.union([z.object({}), z.object({ city: z.string(), team: z.string() })])'
    );
    expect(compile('--force').exitCode).toBe(0);
    writeApp(
      'place: z.union([z.object({ team: z.string(), city: z.string() }), z.object({})])'
    );

    const result = revise();

    expect(result.exitCode).not.toBe(0);
    expect(result.output).toContain('Input union options are in another order');
  });

  test('ignores a draft trail elsewhere in the app', () => {
    writeApp('city: z.string()', {
      extra: `
const extraTrail = trail('_draft.report', {
  implementation: async () => Result.ok({ ok: true }),
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
});
`,
    });

    expect(revise().exitCode).toBe(0);
    expect(readFileSync(appPath, 'utf8')).toContain('version: 2');
  });

  test('works when only the implementation changed', () => {
    writeFileSync(
      appPath,
      readFileSync(appPath, 'utf8').replace('ok: true', 'ok: false')
    );

    expect(revise().exitCode).toBe(0);
    expect(readFileSync(appPath, 'utf8')).toContain('version: 2');
  });

  test('allows the edit after the revision, and another revision before a compile', () => {
    expect(revise().exitCode).toBe(0);
    writeFileSync(
      appPath,
      readFileSync(appPath, 'utf8').replace(
        'city: z.string()',
        'city: z.string(), team: z.string()'
      )
    );

    expect(revise().exitCode).toBe(0);
    expect(readFileSync(appPath, 'utf8')).toContain('version: 3');
  });
});
