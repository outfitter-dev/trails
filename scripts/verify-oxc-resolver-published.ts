#!/usr/bin/env bun
/**
 * Verifies the `oxc-resolver` signal Warden can rely on for packed package
 * export-map drift after source helpers moved to `@ontrails/source`.
 *
 * The check intentionally uses real Bun-packed `@ontrails/source` and
 * `@ontrails/warden` tarballs plus a temp consumer install of `oxc-resolver`.
 * The resolver must accept the source package and reject removed or internal
 * Warden subpaths through Warden's packed package `exports` map.
 */

import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const resolverVersion = '11.19.1';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = join(repoRoot, 'packages', 'source');
const wardenRoot = join(repoRoot, 'packages', 'warden');
const keepTemp = process.argv.includes('--keep-temp');

const conditionNames = ['bun', 'node', 'import', 'default'] as const;

const expectedExportError = (subpath: string): string =>
  `"${subpath}" is not exported under the conditions ["bun", "node", "import", "default"] from package`;

interface ResolveResult {
  readonly path?: string;
  readonly error?: string;
  readonly builtin?: unknown;
  readonly moduleType?: string;
  readonly packageJsonPath?: string;
}

// Shape of the JSON emitted by resolver-check.mjs. Only `results` is asserted.
interface ResolverCheckResult {
  readonly options: {
    readonly conditionNames: readonly string[];
    readonly extensions: readonly string[];
    readonly tsconfig: 'auto';
    readonly symlinks: boolean;
    readonly builtinModules: boolean;
    readonly moduleType: boolean;
  };
  readonly results: Record<string, ResolveResult>;
}

const commandText = (cmd: readonly string[]): string => cmd.join(' ');

const run = (
  cmd: readonly string[],
  cwd: string
): { readonly stdout: string; readonly stderr: string } => {
  const result = spawnSync(cmd[0] as string, cmd.slice(1), {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  if (result.error !== undefined || result.status !== 0) {
    throw new Error(
      [
        `Command failed in ${cwd}: ${commandText(cmd)}`,
        result.error ? `spawn error: ${result.error.message}` : undefined,
        `exit: ${result.status ?? 'signal'}`,
        result.stdout ? `stdout:\n${result.stdout}` : undefined,
        result.stderr ? `stderr:\n${result.stderr}` : undefined,
      ]
        .filter((line): line is string => typeof line === 'string')
        .join('\n')
    );
  }

  return {
    stderr: result.stderr,
    stdout: result.stdout,
  };
};

const lastOutputLine = (output: string): string => {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const line = lines.at(-1);
  if (line === undefined) {
    throw new Error('Expected command output, received none');
  }
  return line;
};

const requireResult = (
  check: ResolverCheckResult,
  specifier: string
): ResolveResult => {
  const result = check.results[specifier];
  if (result === undefined) {
    throw new Error(`Resolver check omitted ${specifier}`);
  }
  return result;
};

const assertResolved = (
  check: ResolverCheckResult,
  specifier: string
): ResolveResult => {
  const result = requireResult(check, specifier);
  if (result.error !== undefined || result.path === undefined) {
    throw new Error(
      `${specifier} should resolve through the packed export map, got ${JSON.stringify(result)}`
    );
  }
  return result;
};

const assertExportBlocked = (
  check: ResolverCheckResult,
  specifier: string,
  subpath: string
): string => {
  const result = requireResult(check, specifier);
  if (result.error === undefined) {
    throw new Error(
      `${specifier} should be blocked by the packed export map, got ${JSON.stringify(result)}`
    );
  }
  const expectedError = expectedExportError(subpath);
  if (!result.error.includes(expectedError)) {
    throw new Error(
      `${specifier} produced an unexpected resolver error:\n${result.error}`
    );
  }
  return result.error;
};

const writeConsumerFiles = async (consumerRoot: string): Promise<void> => {
  await writeFile(
    join(consumerRoot, 'package.json'),
    `${JSON.stringify(
      {
        dependencies: {
          'oxc-resolver': resolverVersion,
        },
        type: 'module',
      },
      null,
      2
    )}\n`
  );
  await writeFile(
    join(consumerRoot, 'importer.mjs'),
    [
      'import { parse } from "@ontrails/source";',
      'import { parse as parseCompat } from "@ontrails/warden/ast";',
      'import { wrapRule } from "@ontrails/warden/trails/wrap-rule";',
      'void parse;',
      'void parseCompat;',
      'void wrapRule;',
      '',
    ].join('\n')
  );
  await writeFile(
    join(consumerRoot, 'resolver-check.mjs'),
    `import { ResolverFactory } from "oxc-resolver";

const importerPath = new URL("./importer.mjs", import.meta.url).pathname;
const options = {
  conditionNames: ${JSON.stringify(conditionNames)},
  extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"],
  tsconfig: "auto",
  symlinks: true,
  builtinModules: true,
  moduleType: true,
};
const resolver = new ResolverFactory(options);
const specifiers = [
  "@ontrails/source",
  "@ontrails/warden",
  "@ontrails/warden/ast",
  "@ontrails/warden/trails/wrap-rule",
];
const results = Object.fromEntries(
  specifiers.map((specifier) => [
    specifier,
    resolver.resolveFileSync(importerPath, specifier),
  ])
);

console.log(JSON.stringify({ options, results }, null, 2));
`
  );
};

/** Extract an npm tarball so that its `package` folder becomes `packageRoot`. */
const installTarball = async (
  tarballPath: string,
  packageRoot: string
): Promise<void> => {
  const extracted = `${tarballPath}.extracted`;
  const archive = new Bun.Archive(await Bun.file(tarballPath).bytes());
  await archive.extract(extracted);
  await mkdir(dirname(packageRoot), { recursive: true });
  await rename(join(extracted, 'package'), packageRoot);
};

const main = async (): Promise<void> => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'trails-oxc-resolver-'));
  const packRoot = join(tempRoot, 'pack');
  const consumerRoot = join(tempRoot, 'consumer');
  const packedSourceRoot = join(
    consumerRoot,
    'node_modules',
    '@ontrails',
    'source'
  );
  const packedWardenRoot = join(
    consumerRoot,
    'node_modules',
    '@ontrails',
    'warden'
  );

  try {
    await mkdir(packRoot, { recursive: true });
    await mkdir(consumerRoot, { recursive: true });
    await writeConsumerFiles(consumerRoot);

    const sourcePack = run(
      [
        'bun',
        'pm',
        'pack',
        '--destination',
        packRoot,
        '--ignore-scripts',
        '--quiet',
      ],
      sourceRoot
    );
    const sourceTarballPath = lastOutputLine(
      sourcePack.stdout || sourcePack.stderr
    );

    const wardenPack = run(
      [
        'bun',
        'pm',
        'pack',
        '--destination',
        packRoot,
        '--ignore-scripts',
        '--quiet',
      ],
      wardenRoot
    );
    const wardenTarballPath = lastOutputLine(
      wardenPack.stdout || wardenPack.stderr
    );

    run(['bun', 'install', '--ignore-scripts'], consumerRoot);
    await installTarball(sourceTarballPath, packedSourceRoot);
    await installTarball(wardenTarballPath, packedWardenRoot);

    const packedWardenManifest = JSON.parse(
      await readFile(join(packedWardenRoot, 'package.json'), 'utf8')
    ) as {
      readonly exports?: Record<string, string>;
    };
    if (packedWardenManifest.exports?.['./ast'] !== undefined) {
      throw new Error('Packed @ontrails/warden metadata must not export ./ast');
    }

    const packedInternalPath = join(
      packedWardenRoot,
      'src',
      'trails',
      'wrap-rule.ts'
    );
    if (!(await Bun.file(packedInternalPath).exists())) {
      throw new Error(
        `Expected the packed-but-unexported internal target to exist: ${packedInternalPath}`
      );
    }

    const resolverRun = run(['bun', 'resolver-check.mjs'], consumerRoot);
    const check = JSON.parse(resolverRun.stdout) as ResolverCheckResult;
    const sourceResult = assertResolved(check, '@ontrails/source');
    const rootResult = assertResolved(check, '@ontrails/warden');
    const astBlockedError = assertExportBlocked(
      check,
      '@ontrails/warden/ast',
      './ast'
    );
    const internalBlockedError = assertExportBlocked(
      check,
      '@ontrails/warden/trails/wrap-rule',
      './trails/wrap-rule'
    );

    console.log('Published resolver verification passed');
    console.log(`resolver: oxc-resolver@${resolverVersion}`);
    console.log(`source tarball: ${basename(sourceTarballPath)}`);
    console.log(`warden tarball: ${basename(wardenTarballPath)}`);
    console.log(`conditions: ${conditionNames.join(', ')}`);
    console.log(`source export: ${sourceResult.path}`);
    console.log(`root export: ${rootResult.path}`);
    console.log('warden ./ast metadata export: absent');
    console.log(`packed internal target: ${packedInternalPath}`);
    console.log(`removed ast subpath error: ${astBlockedError}`);
    console.log(`non-exported internal subpath error: ${internalBlockedError}`);
    console.log(`usable ast error fragment: ${expectedExportError('./ast')}`);
    if (keepTemp) {
      console.log(`temp root: ${tempRoot}`);
    }
  } finally {
    if (!keepTemp) {
      await rm(tempRoot, { force: true, recursive: true });
    }
  }
};

await main();
