import type { PublicExport, PublicPackage } from './public-exports.ts';

export const API_REFERENCE_DIR = 'docs/reference/api';
export const API_REFERENCE_INDEX = 'docs/reference/api-reference.md';

/** From a page in `API_REFERENCE_DIR` to the repository root. */
const ROOT_FROM_PAGE = '../../..';
/** Tells a reader how to update a generated block. */
export const GENERATED_NOTE =
  'in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`.';

/**
 * Marks a page as generated. Only pages that start with it are replaced or
 * removed, so keep it stable when the rest of the header changes.
 */
export const PAGE_MARK = "<!-- GENERATED from each package's exports";

/** First line of every generated page and of the package table. */
const PAGE_HEADER = `${PAGE_MARK}: ${GENERATED_NOTE} -->`;

/** File name of the generated page of a package. */
export const pageName = (packageName: string): string =>
  `${packageName.replace(/^@[^/]+\//u, '')}.md`;

/** Escape text for a table cell, leaving code spans readable. */
export const cell = (text: string): string =>
  text
    .split(/(`[^`]*`)/u)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replaceAll('<', '&lt;')
            .replaceAll('*', String.raw`\*`)
            .replaceAll('[', String.raw`\[`)
    )
    .join('')
    .replaceAll('|', String.raw`\|`);

const nameCell = ({ name, source }: PublicExport): string => {
  const target = source.external
    ? `https://www.npmjs.com/package/${source.path}`
    : `${ROOT_FROM_PAGE}/${source.path}`;
  return `[\`${name}\`](${target})`;
};

/** Render a Markdown table, one line per row. */
export const table = (
  headings: readonly string[],
  rows: readonly (readonly string[])[]
): readonly string[] => [
  `| ${headings.join(' | ')} |`,
  `| ${headings.map(() => '---').join(' | ')} |`,
  ...rows.map(
    (row) => `|${row.map((text) => (text ? ` ${text} ` : ' ')).join('|')}|`
  ),
];

const renderGroup = (
  title: string,
  headings: readonly string[],
  exports: readonly PublicExport[],
  columns: (entry: PublicExport) => readonly string[]
): readonly string[] =>
  exports.length === 0
    ? []
    : [
        `### ${title}`,
        '',
        ...table(
          headings,
          exports.map((entry) => [
            nameCell(entry),
            ...columns(entry),
            cell(entry.description),
          ])
        ),
        '',
      ];

const renderEntryPoint = ({
  exports,
  specifier,
}: PublicPackage['entryPoints'][number]): readonly string[] => {
  const pick = (group: PublicExport['group']): readonly PublicExport[] =>
    exports.filter((entry) => entry.group === group);
  return [
    `## \`${specifier}\``,
    '',
    ...renderGroup(
      `\`${specifier}\` functions`,
      ['Name', 'Call', 'Description'],
      pick('function'),
      ({ calls }) => [calls.map((call) => cell(`\`${call}\``)).join('<br>')]
    ),
    ...renderGroup(
      `\`${specifier}\` classes`,
      ['Name', 'Description'],
      pick('class'),
      () => []
    ),
    ...renderGroup(
      `\`${specifier}\` values`,
      ['Name', 'Kind', 'Description'],
      pick('value'),
      ({ valueKind }) => [cell(valueKind)]
    ),
    ...renderGroup(
      `\`${specifier}\` types`,
      ['Name', 'Description'],
      pick('type'),
      () => []
    ),
  ];
};

const renderPage = (entry: PublicPackage): string =>
  `${[
    PAGE_HEADER,
    '',
    `# \`${entry.name}\` exports`,
    '',
    ...(entry.description ? [cell(entry.description), ''] : []),
    `Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](${ROOT_FROM_PAGE}/${entry.path}) for full types.`,
    '',
    ...entry.entryPoints.flatMap(renderEntryPoint),
  ]
    .join('\n')
    .trimEnd()}\n`;

/** Render one page per package, keyed by repository path. */
export const renderApiPages = (
  packages: readonly PublicPackage[]
): ReadonlyMap<string, string> =>
  new Map(
    packages.map((entry) => [
      `${API_REFERENCE_DIR}/${pageName(entry.name)}`,
      renderPage(entry),
    ])
  );

/** Render the package table that the authored index page embeds. */
export const renderApiIndex = (packages: readonly PublicPackage[]): string =>
  [
    PAGE_HEADER,
    '',
    ...table(
      ['Package', 'Import paths'],
      packages.map(({ entryPoints, name }) => [
        `[\`${name}\`](./api/${pageName(name)})`,
        entryPoints.map(({ specifier }) => `\`${specifier}\``).join('<br>'),
      ])
    ),
  ].join('\n');
