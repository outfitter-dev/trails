import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import manifest from '../../package.json' with { type: 'json' };

const packageRoot = new URL('../../', import.meta.url);

/** The role packages an entry leaves for the app to install, sorted. */
const loadedRolePackages = async (file: string): Promise<readonly string[]> => {
  const build = await Bun.build({
    entrypoints: [fileURLToPath(new URL(file, packageRoot))],
    external: ['@ontrails/*', 'zod'],
    metafile: true,
    target: 'bun',
  });
  const loaded = new Set(
    Object.values(build.metafile?.inputs ?? {}).flatMap((input) =>
      input.imports.map(({ path }) => path.split('/').slice(0, 2).join('/'))
    )
  );
  return Object.keys(manifest.peerDependencies)
    .filter((name) => name.startsWith('@ontrails/') && loaded.has(name))
    .toSorted();
};

/** The rows of the README table under "What each entry needs". */
const documentedRolePackages = async (): Promise<
  Record<string, readonly string[]>
> => {
  const readme = await Bun.file(new URL('README.md', packageRoot)).text();
  const section = readme
    .split('## What each entry needs')[1]
    ?.split('\n## ')[0];
  const rows = [...(section ?? '').matchAll(/^\| `([^`]+)` \| (.+) \|$/gm)];
  return Object.fromEntries(
    rows.map(([, entry = '', packages = '']) => [
      entry.replace(manifest.name, '.'),
      [...packages.matchAll(/`([^`]+)`/g)].map(([, name = '']) => name),
    ])
  );
};

test('the README lists the role packages each entry loads', async () => {
  const entries = Object.entries(manifest.exports).filter(
    ([entry]) => entry !== './package.json'
  );
  const loaded = await Promise.all(
    entries.map(async ([entry, target]) => [
      entry,
      await loadedRolePackages(
        typeof target === 'string' ? target : target.bun
      ),
    ])
  );
  expect(await documentedRolePackages()).toEqual(Object.fromEntries(loaded));
});
