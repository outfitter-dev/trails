import { join } from 'node:path';

import { z } from 'zod';

/** Licenses reviewed for packages that Trails apps install with Trails. */
export const REVIEWED_LICENSES: readonly string[] = [
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BlueOak-1.0.0',
  'ISC',
  'MIT',
  'MIT OR Apache-2.0',
];

/**
 * Reviewed packages whose license is not on the list, as `name@version` with
 * the exact license reviewed.
 */
export const REVIEWED_PACKAGES: Readonly<Record<string, string>> = {};

const inventorySchema = z.record(
  z.string(),
  z.array(z.object({ name: z.string(), versions: z.array(z.string()).min(1) }))
);

export type LicenseInventory = z.infer<typeof inventorySchema>;

export interface UnreviewedLicense {
  readonly license: string;
  readonly package: string;
}

export const findUnreviewedLicenses = (
  inventory: LicenseInventory,
  licenses: readonly string[] = REVIEWED_LICENSES,
  packages: Readonly<Record<string, string>> = REVIEWED_PACKAGES
): readonly UnreviewedLicense[] =>
  Object.entries(inventory)
    .filter(([license]) => !licenses.includes(license))
    .flatMap(([license, entries]) =>
      entries.flatMap((entry) =>
        entry.versions
          .map((version) => `${entry.name}@${version}`)
          .filter((name) => packages[name] !== license)
          .map((name) => ({ license, package: name }))
      )
    );

/** Reads the installed packages, and fails when a locked one is missing. */
export const readLicenseInventory = async (
  cwd: string
): Promise<LicenseInventory> => {
  const child = Bun.spawn(
    [process.execPath, 'pm', 'licenses', '--prod', '--json'],
    { cwd, stderr: 'pipe', stdout: 'pipe' }
  );
  const [exitCode, stderr, stdout] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
    new Response(child.stdout).text(),
  ]);
  if (exitCode !== 0) {
    throw new Error(`bun pm licenses failed (${exitCode}): ${stderr.trim()}`);
  }
  // Bun exits with 0 and only warns when it leaves out a package that is
  // locked but not installed. It does not warn about other platforms.
  if (stderr.trim() !== '') {
    throw new Error(
      `The license list is incomplete. Run \`bun install --frozen-lockfile\`, then try again.\n${stderr.trim()}`
    );
  }
  return inventorySchema.parse(JSON.parse(stdout));
};

const main = async (): Promise<number> => {
  const inventory = await readLicenseInventory(join(import.meta.dir, '..'));
  const count = Object.values(inventory).flat().length;
  if (count === 0) {
    console.error(
      'No production dependencies found. Run `bun install --frozen-lockfile`, then try again.'
    );
    return 1;
  }

  const unreviewed = findUnreviewedLicenses(inventory);
  if (unreviewed.length === 0) {
    console.log(
      `Every production dependency has a reviewed license (${count} packages).`
    );
    return 0;
  }

  console.error('These production dependencies need a license review:');
  for (const entry of unreviewed) {
    console.error(`- ${entry.package}: ${entry.license}`);
  }
  console.error('See docs/contributing/dependencies.md#licenses.');
  return 1;
};

if (import.meta.main) {
  process.exitCode = await main();
}
