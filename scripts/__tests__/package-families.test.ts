import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { testTempDir } from '@ontrails/test-support';

import {
  readListedPackages,
  renderPackageList,
} from '../docs/package-families.ts';

describe('package families', () => {
  let root: string;

  const writeManifest = (name: string, manifest: object): void => {
    const directory = join(root, 'packages', name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, 'package.json'),
      JSON.stringify({
        name: `@fixture/${name}`,
        version: '1.0.0',
        ...manifest,
      })
    );
  };

  beforeEach(() => {
    root = testTempDir('trails-package-families-');
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({
        name: 'root',
        private: true,
        workspaces: ['packages/*'],
      })
    );
    writeManifest('engine', {
      description: 'Runs the thing.',
      trails: { family: 'core' },
    });
  });

  test('groups packages in family order and leaves empty families out', async () => {
    writeManifest('bridge', {
      description: 'Connects the thing.',
      trails: { adapter: { target: 'http' }, family: 'adapter' },
    });
    writeFileSync(join(root, 'packages/engine/README.md'), '# Engine\n');

    const list = renderPackageList(await readListedPackages(root));

    expect(list.match(/^### .*$/gmu)).toEqual(['### Core', '### Adapters']);
    expect(list).toContain(
      '| [`@fixture/engine`](./packages/engine) | Runs the thing. |'
    );
    // A package without a README links to its reference page.
    expect(list).toContain(
      '| [`@fixture/bridge`](./docs/reference/api/bridge.md) | Connects the thing. |'
    );
  });

  test('names every package that lacks a family or a description', async () => {
    writeManifest('unknown', {
      description: 'Has a family nobody defined.',
      trails: { family: 'misc' },
    });
    writeManifest('missing', { trails: { family: 'core' } });
    writeManifest('silent', { description: 'Says nothing about families.' });

    const message = await readListedPackages(root).catch(String);

    expect(message).toContain('packages/unknown/package.json: trails.family');
    expect(message).toContain('packages/missing/package.json: description');
    expect(message).toContain('packages/silent/package.json: trails');
    expect(message).not.toContain('packages/engine');
  });

  test('leaves private packages out', async () => {
    writeManifest('hidden', { private: true });

    const packages = await readListedPackages(root);

    expect(packages.map(({ name }) => name)).toEqual(['@fixture/engine']);
  });
});
