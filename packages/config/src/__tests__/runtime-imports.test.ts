import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

test('runtime root bundles without source parsing dependencies', async () => {
  const entrypoint = fileURLToPath(new URL('../index.ts', import.meta.url));
  const built = await Bun.build({
    entrypoints: [entrypoint],
    format: 'esm',
    metafile: true,
    target: 'bun',
  });

  expect(built.success).toBe(true);
  const inputs = Object.keys(built.metafile.inputs);
  expect(inputs.length).toBeGreaterThan(0);
  for (const forbidden of [
    'packages/source',
    '@ontrails/source',
    'oxc-parser',
    '@oxc-parser/',
  ]) {
    expect(inputs.some((input) => input.includes(forbidden))).toBe(false);
  }
});

test('@ontrails/source is not a runtime dependency', async () => {
  const packagePath = fileURLToPath(
    new URL('../../package.json', import.meta.url)
  );
  const packageJson = JSON.parse(await readFile(packagePath, 'utf8')) as {
    dependencies?: Record<string, string>;
    exports?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  };
  expect(packageJson.dependencies?.['@ontrails/source']).toBeUndefined();
  expect(packageJson.exports?.['./workspace']).toBe('./src/workspace.ts');
  expect(packageJson.peerDependencies?.['@ontrails/source']).toBeDefined();
  expect(packageJson.peerDependenciesMeta?.['@ontrails/source']?.optional).toBe(
    true
  );
});

test('first-party workspace consumers install the source peer', async () => {
  const consumerManifests = [
    new URL('../../../topography/package.json', import.meta.url),
    new URL('../../../warden/package.json', import.meta.url),
    new URL('../../../../apps/trails/package.json', import.meta.url),
  ];

  for (const manifestUrl of consumerManifests) {
    const manifest = JSON.parse(
      await readFile(fileURLToPath(manifestUrl), 'utf8')
    ) as { dependencies?: Record<string, string> };
    expect(manifest.dependencies?.['@ontrails/source']).toBeDefined();
  }
});
