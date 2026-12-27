#!/usr/bin/env bun
/**
 * Writes Markdown CPU, heap and bundle reports for the Trails CLI into
 * `.trails-tmp/profiles/`. Guide: docs/contributing/profiling.md
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

import { z } from 'zod';

const ENTRY = 'apps/trails/bin/trails.ts';

/** The same externals as the release bundle in apps/trails/src/release/cli-bundle.ts. */
export const BUNDLE_EXTERNALS = ['oxc-parser', 'oxc-resolver'] as const;

const USAGE = `Usage: bun run profile <kind> [Trails CLI arguments]

Kinds:
  cpu       Where a Trails command spends its time, such as \`cpu warden --ci\`
  heap      What a Trails command holds in memory when it exits
  bundle    What makes up the Trails CLI bundle, by package and by module

Reports go to .trails-tmp/profiles/, which Git ignores. Read one before you
share it: docs/contributing/profiling.md says what to look for.`;

const metafileSchema = z.object({
  outputs: z.record(
    z.string(),
    z.object({
      bytes: z.number(),
      inputs: z.record(z.string(), z.object({ bytesInOutput: z.number() })),
    })
  ),
});

type Metafile = z.output<typeof metafileSchema>;

/** Replace this checkout's path and the home folder, which can name a person. */
export const hideLocalPaths = (
  text: string,
  root: string,
  home: string
): string => text.replaceAll(`${root}/`, '').replaceAll(home, '~');

/** `zod@4.6.7` for an installed module, `packages/core` for one of ours. */
export const packageOf = (modulePath: string): string => {
  const installed = modulePath.split('node_modules/').at(-1) ?? modulePath;
  if (installed === modulePath) {
    return modulePath.split('/').slice(0, 2).join('/');
  }
  const segments = installed.split('/');
  const name = segments.slice(0, installed.startsWith('@') ? 2 : 1).join('/');
  const stored = /\.bun\/(?<entry>[^/]+)\//u.exec(modulePath)?.groups?.[
    'entry'
  ];
  const version = stored?.slice(stored.indexOf('@', 1) + 1).split('+')[0];
  return version === undefined ? name : `${name}@${version}`;
};

const inKilobytes = (bytes: number): string => (bytes / 1000).toFixed(1);

/** Sizes in a fixed order, so that two summaries can be compared with `diff`. */
export const renderBundleSummary = (metafile: Metafile): string => {
  const outputs = Object.entries(metafile.outputs).toSorted(([a], [b]) =>
    a.localeCompare(b)
  );
  const packages = new Map<string, { bytes: number; modules: number }>();
  for (const [, output] of outputs) {
    for (const [path, { bytesInOutput }] of Object.entries(output.inputs)) {
      const name = packageOf(path);
      const total = packages.get(name) ?? { bytes: 0, modules: 0 };
      packages.set(name, {
        bytes: total.bytes + bytesInOutput,
        modules: total.modules + 1,
      });
    }
  }
  const rows = [...packages]
    .filter(([, { bytes }]) => bytes > 0)
    .toSorted(
      ([a, left], [b, right]) => right.bytes - left.bytes || a.localeCompare(b)
    )
    .map(
      ([name, { bytes, modules }]) =>
        `| \`${name}\` | ${inKilobytes(bytes)} | ${modules} |`
    );
  return [
    '# Trails CLI bundle',
    '',
    '| Output file | kB |',
    '| --- | ---: |',
    ...outputs.map(
      ([path, { bytes }]) => `| \`${path}\` | ${inKilobytes(bytes)} |`
    ),
    '',
    '| Package | kB | Modules |',
    '| --- | ---: | ---: |',
    ...rows,
    '',
  ].join('\n');
};

const newReportDir = (root: string, kind: string): string => {
  const parent = join(root, '.trails-tmp', 'profiles');
  mkdirSync(parent, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
  return mkdtempSync(join(parent, `${stamp}-${kind}-`));
};

const hideLocalPathsIn = (report: string, root: string): void => {
  writeFileSync(
    report,
    hideLocalPaths(readFileSync(report, 'utf8'), root, homedir())
  );
};

const profileCommand = (
  root: string,
  kind: 'cpu' | 'heap',
  args: readonly string[]
): number => {
  const dir = newReportDir(root, kind);
  const { exitCode } = Bun.spawnSync({
    cmd: [
      process.execPath,
      `--${kind}-prof-md`,
      `--${kind}-prof-dir=${dir}`,
      `--${kind}-prof-name=profile.md`,
      join(root, ENTRY),
      ...args,
    ],
    cwd: root,
    stderr: 'inherit',
    stdin: 'inherit',
    stdout: 'inherit',
  });
  const report = join(dir, 'profile.md');
  if (!existsSync(report)) {
    rmSync(dir, { recursive: true });
    console.error(`Bun wrote no ${kind} profile; the command was stopped.`);
    return exitCode === 0 ? 1 : exitCode;
  }
  hideLocalPathsIn(report, root);
  console.error(`\nProfile: ${relative(root, report)}`);
  return exitCode;
};

const profileBundle = (root: string): number => {
  const dir = newReportDir(root, 'bundle');
  const scratch = mkdtempSync(join(tmpdir(), 'trails-bundle-'));
  try {
    const metafile = join(scratch, 'meta.json');
    const { exitCode } = Bun.spawnSync({
      cmd: [
        process.execPath,
        'build',
        ENTRY,
        '--target=bun',
        ...BUNDLE_EXTERNALS.flatMap((name) => ['--external', name]),
        `--outdir=${join(scratch, 'out')}`,
        `--metafile=${metafile}`,
        `--metafile-md=${join(dir, 'modules.md')}`,
      ],
      cwd: root,
      stderr: 'inherit',
      stdout: 'ignore',
    });
    if (exitCode !== 0) {
      rmSync(dir, { recursive: true });
      return exitCode;
    }
    hideLocalPathsIn(join(dir, 'modules.md'), root);
    const summary = renderBundleSummary(
      metafileSchema.parse(JSON.parse(readFileSync(metafile, 'utf8')))
    );
    writeFileSync(join(dir, 'summary.md'), summary);
    console.log(summary.split('\n').slice(0, 20).join('\n'));
    console.error(
      `\nBy package: ${relative(root, join(dir, 'summary.md'))}\nBy module:  ${relative(root, join(dir, 'modules.md'))}`
    );
    return 0;
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
};

export const runProfileCli = (
  argv: readonly string[],
  root = resolve(import.meta.dir, '..')
): number => {
  const [kind, ...args] = argv;
  if (kind === 'cpu' || kind === 'heap') {
    return profileCommand(root, kind, args);
  }
  if (kind === 'bundle' && args.length === 0) {
    return profileBundle(root);
  }
  const help = kind === '--help' || kind === '-h';
  (help ? console.log : console.error)(USAGE);
  return help ? 0 : 2;
};

if (import.meta.main) {
  process.exitCode = runProfileCli(process.argv.slice(2));
}
