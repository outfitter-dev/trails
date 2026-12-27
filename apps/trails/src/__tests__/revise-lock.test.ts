import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

import { workspaceFixtureRoot } from './workspace-fixture-root.fixture.js';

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

  const writeApp = (inputFields: string): void => {
    writeFileSync(
      appPath,
      `import { Result, topo, trail } from ${JSON.stringify(CORE_MODULE)};
import { z } from ${JSON.stringify(ZOD_MODULE)};

export const quoteTrail = trail('quote', {
  implementation: async () => Result.ok({ ok: true }),
  input: z.object({ ${inputFields} }),
  output: z.object({ ok: z.boolean() }),
});

export default topo('revise-lock-fixture', { quoteTrail });
`
    );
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

  const revise = () => cli('revise', 'quote', '--module', './src/app.ts');

  beforeEach(() => {
    dir = mkdtempSync(join(workspaceFixtureRoot, 'trails-revise-lock-'));
    mkdirSync(join(dir, 'src'), { recursive: true });
    appPath = join(dir, 'src', 'app.ts');
    writeApp('city: z.string()');
    const compiled = cli(
      'compile',
      '--root-dir',
      dir,
      '--module',
      './src/app.ts'
    );
    expect(compiled.exitCode).toBe(0);
    expect(existsSync(join(dir, 'trails.lock'))).toBe(true);
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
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
