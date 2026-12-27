#!/usr/bin/env bun
// Renders the generated reference docs from the code that owns them:
//   - one page per published package, from its `exports` map and source
//   - the package table in docs/reference/api-reference.md
//   - the package list in README.md, from `description` and `trails.family` in
//     each package.json
//   - the SQL blocks in docs/reference/topo-store-reference.md, from a real topo store
//
// Usage:
//   bun run reference:sync     # write
//   bun run reference:check    # fail when a file differs
//
// Both fail when an export has no doc comment, which would leave a blank row, and
// when a published package has no description or no known family.

import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import {
  API_REFERENCE_DIR,
  API_REFERENCE_INDEX,
  PAGE_MARK,
  renderApiIndex,
  renderApiPages,
} from './docs/api-reference.ts';
import { renderBlocks } from './docs/blocks.ts';
import {
  PACKAGE_LIST_PAGE,
  readListedPackages,
  renderPackageList,
} from './docs/package-families.ts';
import {
  listUndescribedExports,
  readPublicPackages,
} from './docs/public-exports.ts';
import { readTopoTables, TOPO_SCHEMA_NOTE } from './docs/topo-schema.ts';

const TOPO_REFERENCE = 'docs/reference/topo-store-reference.md';
const root = resolve(import.meta.dir, '..');
const isCheck = process.argv.includes('--check');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

const packages = await readPublicPackages(root);
const pages = renderApiPages(packages);
const expected = new Map<string, string>([
  ...pages,
  [
    API_REFERENCE_INDEX,
    renderBlocks({
      blocks: new Map([['packages', renderApiIndex(packages)]]),
      namespace: 'api-reference',
      path: API_REFERENCE_INDEX,
      source: read(API_REFERENCE_INDEX),
    }),
  ],
  [
    PACKAGE_LIST_PAGE,
    renderBlocks({
      blocks: new Map([
        ['list', renderPackageList(await readListedPackages(root))],
      ]),
      namespace: 'packages',
      path: PACKAGE_LIST_PAGE,
      source: read(PACKAGE_LIST_PAGE),
    }),
  ],
  [
    TOPO_REFERENCE,
    renderBlocks({
      blocks: new Map(
        [...readTopoTables()].map(([name, sql]) => [
          name,
          `${TOPO_SCHEMA_NOTE}\n\n\`\`\`sql\n${sql};\n\`\`\``,
        ])
      ),
      namespace: 'topo-schema',
      path: TOPO_REFERENCE,
      source: read(TOPO_REFERENCE),
    }),
  ],
]);

const stale = [...expected].filter(
  ([path, content]) => !existsSync(join(root, path)) || read(path) !== content
);
const present = [
  ...new Bun.Glob(`${API_REFERENCE_DIR}/**/*`).scanSync({ cwd: root }),
].map((path) => path.replaceAll('\\', '/'));
const orphans = present.filter((path) => !pages.has(path));

const handWritten = present.filter((path) => !read(path).startsWith(PAGE_MARK));
if (handWritten.length > 0) {
  throw new Error(
    `${API_REFERENCE_DIR} holds only generated pages. Move: ${handWritten.join(', ')}`
  );
}

if (isCheck) {
  for (const path of [...stale.map(([stalePath]) => stalePath), ...orphans]) {
    console.error(`${path} is out of date. Run \`bun run reference:sync\`.`);
  }
  process.exitCode = stale.length + orphans.length > 0 ? 1 : 0;
} else {
  for (const [path, content] of stale) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    await Bun.write(join(root, path), content);
    console.log(`Wrote ${path}`);
  }
  for (const path of orphans) {
    rmSync(join(root, path));
    console.log(`Removed ${path}`);
  }
}

const undescribed = listUndescribedExports(packages);
if (undescribed.length > 0) {
  console.error(
    `Add a doc comment to each of these exports, or stop exporting them:\n${undescribed.map((entry) => `  ${entry}`).join('\n')}`
  );
  process.exitCode = 1;
}
