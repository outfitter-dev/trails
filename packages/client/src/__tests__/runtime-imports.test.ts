import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import manifest from '../../package.json' with { type: 'json' };

test.each(['index.ts', 'cli.ts'])(
  '%s loads nothing from the optional Topography peer',
  async (entry) => {
    const built = await Bun.build({
      entrypoints: [fileURLToPath(new URL(`../${entry}`, import.meta.url))],
      metafile: true,
      target: 'bun',
    });
    const inputs = Object.keys(built.metafile?.inputs ?? {});
    expect(inputs.length).toBeGreaterThan(0);
    expect(
      inputs.filter((input) =>
        /packages\/(?:adapter-kit|source|topography)\/|oxc-parser/u.test(input)
      )
    ).toEqual([]);
  }
);

test('Topography stays an optional peer', () => {
  expect(Object.keys(manifest.dependencies)).not.toContain(
    '@ontrails/topography'
  );
  expect(manifest.peerDependenciesMeta['@ontrails/topography']).toEqual({
    optional: true,
  });
});
