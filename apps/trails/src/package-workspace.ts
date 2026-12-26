/** Which package-manager workspace a package belongs to. */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { z } from 'zod';

const workspacesSchema = z.object({
  workspaces: z.union([
    z.array(z.string()),
    z.object({ packages: z.array(z.string()) }).transform((it) => it.packages),
  ]),
});

const readWorkspacePatterns = (directory: string): readonly string[] => {
  const path = join(directory, 'package.json');
  if (!existsSync(path)) {
    return [];
  }
  try {
    const parsed = workspacesSchema.safeParse(
      JSON.parse(readFileSync(path, 'utf8'))
    );
    return parsed.success ? parsed.data.workspaces : [];
  } catch {
    // Not a workspace the package manager could have installed.
    return [];
  }
};

const includesPackage = (
  patterns: readonly string[],
  packagePath: string
): boolean => {
  const matches = (pattern: string): boolean =>
    new Bun.Glob(pattern.replace(/^\.\//, '').replace(/\/$/, '')).match(
      packagePath
    );
  return (
    patterns.some((pattern) => !pattern.startsWith('!') && matches(pattern)) &&
    !patterns.some(
      (pattern) => pattern.startsWith('!') && matches(pattern.slice(1))
    )
  );
};

/**
 * Find the root of the workspace that lists a package, where its tools may be
 * installed. The root need not declare a Trails workspace.
 */
export const findPackageWorkspaceRoot = (
  packageRoot: string
): string | undefined => {
  let directory = dirname(packageRoot);
  while (true) {
    const packagePath = relative(directory, packageRoot).replaceAll('\\', '/');
    if (includesPackage(readWorkspacePatterns(directory), packagePath)) {
      return directory;
    }
    const parent = dirname(directory);
    if (parent === directory) {
      return undefined;
    }
    directory = parent;
  }
};
