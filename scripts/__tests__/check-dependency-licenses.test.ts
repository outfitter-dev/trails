import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  findUnreviewedLicenses,
  readLicenseInventory,
} from '../check-dependency-licenses.js';

const licenses = ['MIT'];

describe('dependency licenses', () => {
  test('accepts a reviewed license', () => {
    expect(
      findUnreviewedLicenses(
        { MIT: [{ name: 'a', versions: ['1.0.0'] }] },
        licenses,
        {}
      )
    ).toEqual([]);
  });

  test('reports every version under a license nobody reviewed', () => {
    expect(
      findUnreviewedLicenses(
        {
          'GPL-3.0': [{ name: 'b', versions: ['1.0.0', '2.0.0'] }],
          MIT: [{ name: 'a', versions: ['1.0.0'] }],
        },
        licenses,
        {}
      )
    ).toEqual([
      { license: 'GPL-3.0', package: 'b@1.0.0' },
      { license: 'GPL-3.0', package: 'b@2.0.0' },
    ]);
  });

  test('ties an exception to one version and one license', () => {
    const inventory = {
      'MPL-2.0': [{ name: 'b', versions: ['1.0.0', '1.0.1'] }],
    };

    expect(
      findUnreviewedLicenses(inventory, licenses, { 'b@1.0.0': 'MPL-2.0' })
    ).toEqual([{ license: 'MPL-2.0', package: 'b@1.0.1' }]);
    expect(
      findUnreviewedLicenses(inventory, licenses, {
        'b@1.0.0': 'MIT',
        'b@1.0.1': 'MPL-2.0',
      })
    ).toEqual([{ license: 'MPL-2.0', package: 'b@1.0.0' }]);
  });

  test('reads the packages that a published Trails package installs', async () => {
    const inventory = await readLicenseInventory(
      resolve(import.meta.dir, '../..')
    );
    const names = Object.values(inventory)
      .flat()
      .map((entry) => entry.name);

    // One dependency of `@ontrails/core` and one of `@ontrails/regrade`.
    expect(names).toEqual(expect.arrayContaining(['zod', 'tar']));
  });

  test('refuses a list that leaves out a locked package', async () => {
    const root = await mkdtemp(join(tmpdir(), 'trails-licenses-'));
    const dependencies = { installed: '1.0.0', missing: '1.0.0' };
    const integrity = `sha512-${new Bun.CryptoHasher('sha512').digest('base64')}`;
    const manifest = (name: string) =>
      JSON.stringify({ license: 'MIT', name, version: '1.0.0' });

    try {
      await mkdir(join(root, 'node_modules/installed'), { recursive: true });
      await Bun.write(
        join(root, 'node_modules/installed/package.json'),
        manifest('installed')
      );
      await Bun.write(
        join(root, 'package.json'),
        JSON.stringify({ dependencies, name: 'fixture' })
      );
      await Bun.write(
        join(root, 'bun.lock'),
        JSON.stringify({
          configVersion: 1,
          lockfileVersion: 2,
          packages: {
            installed: ['installed@1.0.0', '', {}, integrity],
            missing: ['missing@1.0.0', '', {}, integrity],
          },
          workspaces: { '': { dependencies, name: 'fixture' } },
        })
      );

      await expect(readLicenseInventory(root)).rejects.toThrow(
        'The license list is incomplete'
      );

      await mkdir(join(root, 'node_modules/missing'), { recursive: true });
      await Bun.write(
        join(root, 'node_modules/missing/package.json'),
        manifest('missing')
      );
      const inventory = await readLicenseInventory(root);
      expect(inventory['MIT']?.map((entry) => entry.name)).toEqual([
        'installed',
        'missing',
      ]);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
});
