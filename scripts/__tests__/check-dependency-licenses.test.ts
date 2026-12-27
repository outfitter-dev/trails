import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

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
});
