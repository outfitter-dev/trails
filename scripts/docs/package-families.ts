import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { discoverWorkspaces } from '@ontrails/trails/release';
import { z } from 'zod';

import {
  API_REFERENCE_DIR,
  cell,
  GENERATED_NOTE,
  pageName,
  table,
} from './api-reference.ts';

export const PACKAGE_LIST_PAGE = 'README.md';

/**
 * Every family a published package can name as `trails.family` in its
 * `package.json`, in the order the list shows them.
 */
const PACKAGE_FAMILIES = [
  {
    id: 'core',
    introduction: 'Every app starts here.',
    title: 'Core',
  },
  {
    id: 'app',
    introduction: 'The command that creates and looks after an app.',
    title: 'Operator app',
  },
  {
    id: 'surface',
    introduction: 'Each surface opens the same trails to a different caller.',
    title: 'Surfaces',
  },
  {
    id: 'runtime',
    introduction: 'What trails use while they run.',
    title: 'Resources and runtime',
  },
  {
    id: 'graph',
    introduction:
      'Topography maps the app, Wayfinder navigates the map, Warden enforces the rules and Regrade migrates the code. Wayfinder is part of `@ontrails/topography`.',
    title: 'Graph and governance',
  },
  {
    id: 'support',
    introduction: 'What you use to test an app or write an adapter.',
    title: 'Testing and adapter authoring',
  },
  {
    id: 'adapter',
    introduction: 'Each adapter connects Trails to one library or host.',
    title: 'Adapters',
  },
] as const;

const familyIds = PACKAGE_FAMILIES.map(({ id }) => id);

const manifestSchema = z.object({
  description: z.string().trim().min(1),
  trails: z.object({ family: z.enum(familyIds) }),
});

interface ListedPackage {
  readonly description: string;
  readonly family: (typeof familyIds)[number];
  readonly name: string;
  readonly page: string;
}

/** Read what each published package says about itself in `package.json`. */
export const readListedPackages = async (
  root: string
): Promise<readonly ListedPackage[]> => {
  const workspaces = await discoverWorkspaces(root);
  const problems: string[] = [];
  const packages: ListedPackage[] = [];
  for (const { isPrivate, name, relativePath } of workspaces) {
    if (isPrivate) {
      continue;
    }
    const path = `${relativePath}/package.json`;
    const manifest = manifestSchema.safeParse(
      JSON.parse(readFileSync(join(root, path), 'utf8'))
    );
    if (manifest.success) {
      packages.push({
        description: manifest.data.description,
        family: manifest.data.trails.family,
        name,
        page: existsSync(join(root, relativePath, 'README.md'))
          ? relativePath
          : `${API_REFERENCE_DIR}/${pageName(name)}`,
      });
    } else {
      problems.push(
        ...manifest.error.issues.map(
          (issue) => `  ${path}: ${issue.path.join('.')}`
        )
      );
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `Every published package needs a "description", and a "trails.family" of ${familyIds.join(', ')}. Fix:\n${problems.join('\n')}`
    );
  }
  return packages.toSorted((left, right) => (left.name < right.name ? -1 : 1));
};

/** Render the published packages as one table for each family. */
export const renderPackageList = (packages: readonly ListedPackage[]): string =>
  [
    `<!-- GENERATED from \`description\` and \`trails.family\` in each package.json: ${GENERATED_NOTE} -->`,
    ...PACKAGE_FAMILIES.flatMap(({ id, introduction, title }) => {
      const members = packages.filter(({ family }) => family === id);
      return members.length === 0
        ? []
        : [
            '',
            `### ${title}`,
            '',
            introduction,
            '',
            ...table(
              ['Package', 'What it does'],
              members.map(({ description, name, page }) => [
                `[\`${name}\`](./${page})`,
                cell(description),
              ])
            ),
          ];
    }),
  ].join('\n');
