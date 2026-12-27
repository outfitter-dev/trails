import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findNestedTrailsProjectRoot } from '../nested-project.js';

describe('findNestedTrailsProjectRoot', () => {
  let root: string;
  let appRoot: string;

  const writeProject = (directory: string, group = 'dependencies'): void => {
    mkdirSync(join(directory, 'src'), { recursive: true });
    writeFileSync(join(directory, 'src', 'app.ts'), '');
    writeFileSync(
      join(directory, 'package.json'),
      JSON.stringify({ [group]: { '@ontrails/core': '*' } })
    );
  };
  const find = (startDir: string): string | undefined =>
    findNestedTrailsProjectRoot({ apps: [{ rootDir: appRoot }], startDir });

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'config-nested-project-')));
    appRoot = join(root, 'apps', 'demo');
    writeProject(appRoot);
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  test('never reports the configured app itself', () => {
    expect(find(appRoot)).toBeUndefined();
    expect(find(join(appRoot, 'src'))).toBeUndefined();
  });

  test('never reports a configured app inside another configured app', () => {
    const inner = join(appRoot, 'plugins', 'extra');
    writeProject(inner);

    expect(
      findNestedTrailsProjectRoot({
        apps: [{ rootDir: appRoot }, { rootDir: inner }],
        startDir: join(inner, 'src'),
      })
    ).toBeUndefined();
  });

  test('finds the nearest of several nested projects', () => {
    const outer = join(appRoot, 'examples', 'outer');
    const inner = join(outer, 'inner');
    writeProject(outer);
    writeProject(inner, 'peerDependencies');

    expect(find(join(inner, 'src'))).toBe(inner);
    expect(find(join(outer, 'src'))).toBe(outer);
  });

  test('reports nothing outside every configured app', () => {
    const outside = join(root, 'examples', 'starter');
    writeProject(outside);

    expect(find(outside)).toBeUndefined();
  });

  test('follows a symlinked start directory to its canonical project', () => {
    const nested = join(appRoot, 'examples', 'starter');
    writeProject(nested);
    symlinkSync(nested, join(root, 'linked'), 'dir');

    expect(find(join(root, 'linked', 'src'))).toBe(nested);
  });
});
