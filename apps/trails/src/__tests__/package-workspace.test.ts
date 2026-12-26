import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findPackageWorkspaceRoot } from '../package-workspace.js';

let root = '';
let app = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'package-workspace-'));
  app = join(root, 'apps/web');
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, 'package.json'), '{ "name": "web" }');
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

test.each<[unknown, boolean]>([
  [['apps/*'], true],
  [['./apps/*/'], true],
  [{ packages: ['apps/*'] }, true],
  [['packages/*'], false],
  [['apps/*', '!apps/web'], false],
  [undefined, false],
])('with workspaces %j, finds the root: %p', (workspaces, found) => {
  writeFileSync(join(root, 'package.json'), JSON.stringify({ workspaces }));

  expect(findPackageWorkspaceRoot(app)).toBe(found ? root : undefined);
});

test('skips a package.json it cannot read', () => {
  writeFileSync(join(root, 'package.json'), '{');

  expect(findPackageWorkspaceRoot(app)).toBeUndefined();
});
