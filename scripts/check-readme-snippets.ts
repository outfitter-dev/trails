/* oxlint-disable eslint-plugin-jest/require-hook, max-statements -- script entrypoint and snippet extraction live at module scope */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { z } from 'zod';

interface ReadmeSnippetConfig {
  readonly allowNoSnippets?: boolean | undefined;
  /** Types of names that only this README uses without importing them. */
  readonly declarations?: Readonly<Record<string, string>> | undefined;
  /** Files the snippets import, by path relative to the README. */
  readonly localFiles?: Readonly<Record<string, string>> | undefined;
  /** Shared names the snippets use without importing them. */
  readonly names?: readonly ReadmeName[] | undefined;
  readonly readmePath: string;
}

interface ReadmeSnippetCheckResult {
  readonly readmePath: string;
  readonly snippetCount: number;
}

interface ExtractedSnippet {
  readonly code: string;
  readonly line: number;
  readonly extension: 'ts' | 'tsx';
}

interface ImportedBinding {
  readonly moduleSpecifier: string;
  readonly name: string;
}

const repoRoot = resolve(import.meta.dir, '..');

/** Quote a repo file as a module specifier, whatever the checkout path holds. */
const repoModule = (path: string): string =>
  JSON.stringify(join(repoRoot, path));

/** Workspace folders that hold packages, in lookup order. */
const WORKSPACE_ROOTS = ['packages', 'adapters', 'apps'] as const;

const tempParentDir = join(repoRoot, '.trails-tmp');

/**
 * Names a README uses without importing them, because the prose around the
 * example introduces them. Each one has its real type, so an example that
 * misuses the API fails.
 */
const README_NAMES = {
  NotFoundError: "typeof import('@ontrails/core').NotFoundError",
  Result: "typeof import('@ontrails/core').Result",
  afterEach: "typeof import('bun:test').afterEach",
  ctx: "import('@ontrails/core').TrailContext",
  deriveFlags: "typeof import('@ontrails/cli').deriveFlags",
  deriveHttpRoutes: "typeof import('@ontrails/http').deriveHttpRoutes",
  executeTrail: "typeof import('@ontrails/core').executeTrail",
  expect: "typeof import('bun:test').expect",
  graph: "import('@ontrails/core').Topo",
  run: "typeof import('@ontrails/core').run",
  signal: "typeof import('@ontrails/core').signal",
  store: "typeof import('@ontrails/store').store",
  test: "typeof import('bun:test').test",
  trail: "typeof import('@ontrails/core').trail",
  z: "typeof import('zod').z",
} as const satisfies Readonly<Record<string, string>>;

type ReadmeName = keyof typeof README_NAMES;

const GRAPH_MODULE =
  "export declare const graph: import('@ontrails/core').Topo;\n";

/** Sample schemas and a bound store, as the store READMEs describe them. */
const STORE_SAMPLE = `
import { connectDrizzle } from '@ontrails/drizzle';
import { store } from '@ontrails/store';
import { z } from 'zod';

export const gistSchema = z.object({
  createdAt: z.string(),
  description: z.string(),
  id: z.string(),
  ownerId: z.string(),
  updatedAt: z.string(),
});
export const fileSchema = z.object({
  gistId: z.string(),
  id: z.string(),
  name: z.string(),
});
export const definition = store({
  gists: {
    generated: ['id', 'createdAt', 'updatedAt'],
    identity: 'id',
    schema: gistSchema,
  },
});
export const db = connectDrizzle(definition, { url: ':memory:' });
`.trimStart();

export const README_SNIPPET_CONFIGS: readonly ReadmeSnippetConfig[] = [
  { readmePath: 'packages/source/README.md' },
  {
    declarations: {
      err: '(error: Error) => string',
      error: 'Error',
      fallback: 'string',
      fn: "(value: string) => import('@ontrails/core').Result<string, Error>",
      greet: "import('@ontrails/core').AnyTrail",
      json: 'string',
      ok: '(value: string) => string',
      result: "import('@ontrails/core').Result<string, Error>",
      results: "readonly import('@ontrails/core').Result<string, Error>[]",
      value: 'string',
    },
    names: ['Result', 'executeTrail', 'graph', 'run', 'trail', 'z'],
    readmePath: 'packages/core/README.md',
  },
  {
    declarations: {
      config: "typeof import('./readme-sample.js').config",
    },
    localFiles: {
      'readme-sample.ts': `
import { defineConfig } from '@ontrails/config';
import { z } from 'zod';

export const config = defineConfig({
  base: { host: 'example.com' },
  schema: z.object({
    host: z.string().default('localhost'),
    port: z.number().default(3000),
  }),
});
`.trimStart(),
    },
    names: ['Result', 'afterEach', 'graph', 'test', 'trail', 'z'],
    readmePath: 'packages/config/README.md',
  },
  {
    declarations: {
      keys: "{ get(token: string): Promise<import('@ontrails/permits').Permit | null> }",
      requestId: 'string',
      token: 'string',
    },
    names: ['graph'],
    readmePath: 'packages/permits/README.md',
  },
  { allowNoSnippets: true, readmePath: 'packages/oxlint-plugin/README.md' },
  { readmePath: 'packages/test-support/README.md' },
  { allowNoSnippets: true, readmePath: 'packages/adapter-kit/README.md' },
  {
    declarations: {
      app: "import('@ontrails/core').Topo",
      compile: "typeof import('@ontrails/library').compile",
      input: '{ readonly id: string }',
    },
    // The package that `compile` generates for the example app.
    localFiles: {
      'acme-generated.d.ts': `
declare module '@acme/generated/result' {
  export const call: (
    id: string,
    input: unknown,
    options?: import('@ontrails/library').SurfaceLibraryOptions
  ) => Promise<unknown>;
  export const widgetPing: (
    input: unknown
  ) => Promise<import('@ontrails/core').Result<unknown, Error>>;
}
`.trimStart(),
    },
    readmePath: 'packages/library/README.md',
  },
  {
    localFiles: { 'app.d.ts': GRAPH_MODULE },
    readmePath: 'packages/rpc/README.md',
  },
  {
    declarations: {
      myAdapter: "import('@ontrails/tui').TuiAdapter",
      myConformanceAdapter:
        "import('@ontrails/tui/testing').InMemoryTuiAdapter",
      operatorPermit: "import('@ontrails/core').BasePermit",
    },
    names: ['graph'],
    readmePath: 'packages/tui/README.md',
  },
  {
    declarations: {
      app: "import('@ontrails/core').Topo",
      surface: "typeof import('@ontrails/mcp').surface",
    },
    names: ['graph'],
    readmePath: 'packages/mcp/README.md',
  },
  {
    declarations: {
      surface: "typeof import('@ontrails/commander').surface",
    },
    names: ['deriveFlags', 'graph', 'z'],
    readmePath: 'packages/cli/README.md',
  },
  {
    localFiles: {
      'src/generated/client.ts': `export { contract } from ${repoModule('examples/junction/src/generated/client.js')};\n`,
    },
    readmePath: 'packages/client/README.md',
  },
  { readmePath: 'packages/observability/README.md' },
  {
    declarations: {
      showTrail: "import('@ontrails/core').AnyTrail",
    },
    localFiles: { '../app.d.ts': GRAPH_MODULE },
    names: ['expect', 'graph'],
    readmePath: 'packages/testing/README.md',
  },
  {
    localFiles: {
      'adapter.d.ts': `
export declare const myHttpAdapter: import('@ontrails/http/testing').HttpAdapterConformanceAdapter;
`.trimStart(),
    },
    names: ['deriveHttpRoutes', 'graph'],
    readmePath: 'packages/http/README.md',
  },
  {
    declarations: {
      filePath: 'string',
      myApp: "import('@ontrails/core').Topo",
      sourceCode: 'string',
      trailsOverlays:
        "NonNullable<import('@ontrails/warden').CheckDriftOptions['overlays']>",
    },
    names: ['graph'],
    readmePath: 'packages/warden/README.md',
  },
  { names: ['graph'], readmePath: 'packages/topography/README.md' },
  {
    declarations: {
      db: "typeof import('./readme-sample.js').db",
      definition: "typeof import('./readme-sample.js').definition",
      fileSchema: "typeof import('./readme-sample.js').fileSchema",
      gistSchema: "typeof import('./readme-sample.js').gistSchema",
    },
    localFiles: { 'readme-sample.ts': STORE_SAMPLE },
    names: ['Result', 'ctx', 'store', 'trail'],
    readmePath: 'packages/store/README.md',
  },
  { readmePath: 'packages/kv/README.md' },
  { readmePath: 'packages/blob/README.md' },
  { readmePath: 'packages/queue/README.md' },
  { readmePath: 'packages/deploy/README.md' },
  {
    declarations: {
      createAuditClient: '(url: unknown) => object',
      createWorkersHandler:
        "typeof import('@ontrails/cloudflare/workers').createWorkersHandler",
      flags: "typeof import('./readme-sample.js').flags",
      queue: "typeof import('@ontrails/core').queue",
      readFlag: "import('@ontrails/core').AnyTrail",
      topo: "typeof import('@ontrails/core').topo",
      verifyToken:
        "(token: string | undefined, issuer: unknown) => Promise<import('@ontrails/core').Result<import('@ontrails/core').BasePermit | null, Error>>",
      workerHost: "import('@ontrails/cloudflare/workers').WorkersHostConfig",
    },
    localFiles: {
      '../src/app.d.ts': GRAPH_MODULE,
      'app.d.ts': GRAPH_MODULE,
      'host.d.ts':
        "export declare const workerHost: import('@ontrails/cloudflare/workers').WorkersHostConfig;\n",
      'readme-sample.ts': `
import { cloudflareKv } from '@ontrails/cloudflare/kv';

export const flags = cloudflareKv('flags', { binding: 'FLAGS' });
`.trimStart(),
    },
    names: ['Result', 'graph', 'trail', 'z'],
    readmePath: 'adapters/cloudflare/README.md',
  },
  {
    localFiles: { 'app.d.ts': GRAPH_MODULE },
    readmePath: 'adapters/commander/README.md',
  },
  {
    declarations: {
      surface: "typeof import('@ontrails/hono').surface",
    },
    localFiles: { 'app.d.ts': GRAPH_MODULE },
    names: ['graph'],
    readmePath: 'adapters/hono/README.md',
  },
  {
    declarations: {
      closeOtherHostResources: '() => Promise<void>',
      options: "Parameters<typeof import('@ontrails/vercel-tui').surface>[1]",
      surface: "typeof import('@ontrails/vercel-tui').surface",
    },
    localFiles: { 'app.d.ts': GRAPH_MODULE },
    names: ['graph'],
    readmePath: 'adapters/vercel-tui/README.md',
  },
  {
    // Vite is the consumer's dependency, so this repository does not install it.
    localFiles: {
      'src/app.d.ts': GRAPH_MODULE,
      'vite.d.ts': `
declare module 'vite' {
  type Middleware = ReturnType<typeof import('@ontrails/vite').vite>;
  interface Plugin {
    readonly name: string;
    configureServer?(server: {
      readonly middlewares: { use(path: string, handler: Middleware): void };
    }): void;
  }
  export const defineConfig: (config: { readonly plugins: readonly Plugin[] }) => unknown;
}
`.trimStart(),
    },
    readmePath: 'adapters/vite/README.md',
  },
  {
    declarations: {
      gistSchema: "typeof import('./readme-sample.js').gistSchema",
    },
    localFiles: { 'readme-sample.ts': STORE_SAMPLE },
    readmePath: 'adapters/drizzle/README.md',
  },
  { readmePath: 'adapters/logtape/README.md' },
  { readmePath: 'adapters/pino/README.md' },
  { allowNoSnippets: true, readmePath: 'apps/trails/README.md' },
  {
    declarations: {
      entitySchema: "typeof import('./src/store.js').entitySchema",
      entityStoreResource:
        "typeof import('./src/resources/entity-store.js').entityStoreResource",
      show: "import('@ontrails/core').AnyTrail",
    },
    localFiles: Object.fromEntries(
      ['src/app', 'src/resources/entity-store', 'src/store'].map((module) => [
        `${module}.ts`,
        `export * from ${repoModule(`apps/trails-demo/${module}.js`)};\n`,
      ])
    ),
    names: ['NotFoundError', 'Result', 'signal', 'trail', 'z'],
    readmePath: 'apps/trails-demo/README.md',
  },
];

const TYPESCRIPT_FENCE_PATTERN = /^(?:ts|tsx|typescript)$/;
export const extractSnippets = (
  markdown: string,
  sourcePath?: string
): readonly ExtractedSnippet[] => {
  const lines = markdown.split('\n');
  const snippets: ExtractedSnippet[] = [];
  let active = false;
  let activeLine = 0;
  let fenceOpenLine = 0;
  let buffer: string[] = [];

  let activeExtension: 'ts' | 'tsx' = 'ts';

  for (const [index, line] of lines.entries()) {
    const fence = /^```([^\s`]*)\s*$/.exec(line.trim());

    if (!active) {
      const info = fence?.[1];
      if (info && TYPESCRIPT_FENCE_PATTERN.test(info)) {
        active = true;
        activeLine = index + 2;
        fenceOpenLine = index + 1;
        activeExtension = info === 'tsx' ? 'tsx' : 'ts';
        buffer = [];
      }
      continue;
    }

    if (line.trim() === '```') {
      snippets.push({
        code: buffer.join('\n'),
        extension: activeExtension,
        line: activeLine,
      });
      active = false;
      activeLine = 0;
      fenceOpenLine = 0;
      buffer = [];
      continue;
    }

    buffer.push(line);
  }

  if (active) {
    const where = sourcePath ? ` in ${sourcePath}` : '';
    throw new Error(
      `Unclosed TypeScript code fence${where} (opened at line ${String(fenceOpenLine)}). Add a closing \`\`\` to the snippet so typecheck can run.`
    );
  }

  return snippets;
};

export const parseImportedBindings = (
  snippet: string
): readonly ImportedBinding[] => {
  const bindings: ImportedBinding[] = [];

  const sourceFile = ts.createSourceFile(
    'readme-snippet.ts',
    snippet,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );

  for (const statement of sourceFile.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !statement.importClause ||
      !ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      continue;
    }

    const { importClause, moduleSpecifier } = statement;

    // Whole statement is type-only (`import type { ... }`) — none of these
    // bindings exist at runtime, so skip the verify-exported-bindings step
    // entirely rather than false-positive on every specifier.
    if (importClause.isTypeOnly) {
      continue;
    }

    const { namedBindings } = importClause;
    if (!namedBindings || !ts.isNamedImports(namedBindings)) {
      continue;
    }

    for (const specifier of namedBindings.elements) {
      if (specifier.isTypeOnly) {
        continue;
      }

      bindings.push({
        moduleSpecifier: moduleSpecifier.text,
        name: specifier.propertyName?.text ?? specifier.name.text,
      });
    }
  }

  return bindings;
};

const createSnippetRelativePath = (
  readmePath: string,
  snippetIndex: number,
  line: number,
  extension: 'ts' | 'tsx'
): string =>
  join(
    dirname(readmePath),
    `README.snippet-${String(snippetIndex).padStart(2, '0')}.line-${String(line)}.${extension}`
  );

const collectTopLevelNames = (snippet: string): ReadonlySet<string> => {
  const names = new Set<string>();
  const addBinding = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) {
      names.add(name.text);
      return;
    }
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) {
        addBinding(element.name);
      }
    }
  };
  const sourceFile = ts.createSourceFile(
    'readme-snippet.tsx',
    snippet,
    ts.ScriptTarget.Latest,
    true
  );
  for (const statement of sourceFile.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const { name } of statement.declarationList.declarations) {
        addBinding(name);
      }
    } else if (ts.isImportDeclaration(statement)) {
      const { name, namedBindings } = statement.importClause ?? {};
      if (name) {
        names.add(name.text);
      }
      if (namedBindings && ts.isNamespaceImport(namedBindings)) {
        names.add(namedBindings.name.text);
      } else if (namedBindings) {
        for (const element of namedBindings.elements) {
          names.add(element.name.text);
        }
      }
    } else if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement)) &&
      statement.name
    ) {
      names.add(statement.name.text);
    }
  }
  return names;
};

/** Declare the names a README assumes, except those the snippet defines. */
const renderAssumedNames = (
  snippet: ExtractedSnippet,
  config: Pick<ReadmeSnippetConfig, 'declarations' | 'names'>
): string => {
  const defined = collectTopLevelNames(snippet.code);
  const assumed = [
    ...(config.names ?? []).map((name) => [name, README_NAMES[name]] as const),
    ...Object.entries(config.declarations ?? {}),
  ];
  return assumed
    .filter(([name]) => !defined.has(name))
    .map(([name, type]) => `declare const ${name}: ${type};`)
    .join('\n');
};

const renderSnippetFile = (
  snippet: ExtractedSnippet,
  config: ReadmeSnippetConfig
): string =>
  [
    `// Source line: ${String(snippet.line)}`,
    'export {};',
    renderAssumedNames(snippet, config),
    snippet.code,
    '',
  ]
    .filter((section) => section.length > 0)
    .join('\n\n');

const writeFileCreatingParents = (filePath: string, contents: string): void => {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, contents, 'utf8');
};

/**
 * Give the snippets the dependencies the package itself has, so third-party
 * types resolve as they would for the package.
 */
const linkPackageDependencies = (
  readmeDir: string,
  packageDir: string
): void => {
  const dependencies = join(packageDir, 'node_modules');
  mkdirSync(readmeDir, { recursive: true });
  if (existsSync(dependencies)) {
    symlinkSync(dependencies, join(readmeDir, 'node_modules'));
  }
};

const writeSnippetHarness = (
  tempDir: string,
  config: ReadmeSnippetConfig,
  markdown: string
): {
  readonly files: readonly string[];
  readonly result: ReadmeSnippetCheckResult;
} => {
  const snippets = extractSnippets(markdown, config.readmePath);

  if (snippets.length === 0 && !config.allowNoSnippets) {
    throw new Error(`No TypeScript snippets found in ${config.readmePath}`);
  }

  const readmeDir = join(tempDir, dirname(config.readmePath));
  linkPackageDependencies(
    readmeDir,
    join(repoRoot, dirname(config.readmePath))
  );

  const files: string[] = [];
  for (const [relativePath, contents] of Object.entries(
    config.localFiles ?? {}
  )) {
    const filePath = join(readmeDir, relativePath);
    writeFileCreatingParents(filePath, contents);
    files.push(filePath);
  }

  for (const [index, snippet] of snippets.entries()) {
    const filePath = join(
      tempDir,
      createSnippetRelativePath(
        config.readmePath,
        index + 1,
        snippet.line,
        snippet.extension
      )
    );

    writeFileCreatingParents(filePath, renderSnippetFile(snippet, config));
    files.push(filePath);
  }

  return {
    files,
    result: {
      readmePath: config.readmePath,
      snippetCount: snippets.length,
    },
  };
};

/** Every README of a package, adapter or app, by path from the repository. */
const discoverReadmes = (): readonly string[] =>
  WORKSPACE_ROOTS.flatMap((root) =>
    readdirSync(join(repoRoot, root))
      .map((name) => `${root}/${name}/README.md`)
      .filter((path) => existsSync(join(repoRoot, path)))
  );

export const listUnconfiguredReadmes = (
  configs: readonly ReadmeSnippetConfig[] = README_SNIPPET_CONFIGS
): readonly string[] => {
  const configured = new Set(configs.map((config) => config.readmePath));
  return discoverReadmes().filter((path) => !configured.has(path));
};

export const listUnexpectedReadmeConfigs = (
  configs: readonly ReadmeSnippetConfig[] = README_SNIPPET_CONFIGS
): readonly string[] => {
  const expected = new Set(discoverReadmes());
  return configs
    .map((config) => config.readmePath)
    .filter((path) => !expected.has(path));
};

export const listDuplicateReadmeConfigs = (
  configs: readonly ReadmeSnippetConfig[] = README_SNIPPET_CONFIGS
): readonly string[] => {
  const duplicates = new Set<string>();
  const seen = new Set<string>();
  for (const config of configs) {
    if (seen.has(config.readmePath)) {
      duplicates.add(config.readmePath);
      continue;
    }
    seen.add(config.readmePath);
  }
  return [...duplicates].toSorted();
};

const assertReadmeConfigCoverage = (
  configs: readonly ReadmeSnippetConfig[]
): void => {
  const missing = listUnconfiguredReadmes(configs);
  const unexpected = listUnexpectedReadmeConfigs(configs);
  const duplicates = listDuplicateReadmeConfigs(configs);

  if (missing.length > 0 || unexpected.length > 0 || duplicates.length > 0) {
    throw new Error(
      [
        missing.length > 0
          ? `Missing README snippet configs: ${missing.join(', ')}`
          : undefined,
        unexpected.length > 0
          ? `Unexpected README snippet configs: ${unexpected.join(', ')}`
          : undefined,
        duplicates.length > 0
          ? `Duplicate README snippet configs: ${duplicates.join(', ')}`
          : undefined,
      ]
        .filter(Boolean)
        .join('\n')
    );
  }
};

const collectReadmeBindings = (
  config: ReadmeSnippetConfig
): readonly ImportedBinding[] => {
  const markdown = readFileSync(join(repoRoot, config.readmePath), 'utf8');
  return extractSnippets(markdown, config.readmePath).flatMap((snippet) =>
    parseImportedBindings(snippet.code)
  );
};

const packageManifestSchema = z.object({
  exports: z
    .record(z.string(), z.union([z.string(), z.record(z.string(), z.string())]))
    .optional(),
  name: z.string(),
});

/** Prefer the `types` target, because the snippets are typechecked. */
const resolveExportTarget = (
  target: string | Readonly<Record<string, string>>
): string | undefined =>
  typeof target === 'string'
    ? target
    : (target['types'] ??
      target['import'] ??
      target['default'] ??
      target['require']);

/** Map each public specifier of the workspace to the source file behind it. */
const deriveWorkspaceModules = (): ReadonlyMap<string, string> => {
  const modules = new Map<string, string>();
  for (const root of WORKSPACE_ROOTS) {
    for (const name of readdirSync(join(repoRoot, root))) {
      const packageDir = join(repoRoot, root, name);
      const manifestPath = join(packageDir, 'package.json');
      if (!existsSync(manifestPath)) {
        continue;
      }
      const manifest = packageManifestSchema.parse(
        JSON.parse(readFileSync(manifestPath, 'utf8'))
      );
      for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
        const file = resolveExportTarget(target);
        if (file !== undefined) {
          modules.set(
            `${manifest.name}${subpath.slice(1)}`,
            join(packageDir, file)
          );
        }
      }
    }
  }
  return modules;
};

const verifyExportedBindings = async (
  configs: readonly ReadmeSnippetConfig[],
  modules: ReadonlyMap<string, string>
): Promise<void> => {
  const bindingsByModule = new Map<string, Set<string>>();

  for (const config of configs) {
    for (const binding of collectReadmeBindings(config)) {
      if (!binding.moduleSpecifier.startsWith('@ontrails/')) {
        continue;
      }

      const existing =
        bindingsByModule.get(binding.moduleSpecifier) ?? new Set<string>();
      existing.add(binding.name);
      bindingsByModule.set(binding.moduleSpecifier, existing);
    }
  }

  for (const [moduleSpecifier, bindings] of bindingsByModule.entries()) {
    const modulePath = modules.get(moduleSpecifier);
    if (modulePath === undefined) {
      throw new Error(
        `README snippet import "${moduleSpecifier}" is not a public module of any workspace package`
      );
    }
    const module = await import(modulePath);

    for (const binding of bindings) {
      if (!(binding in module)) {
        throw new Error(
          `README snippet import "${binding}" is not exported by ${moduleSpecifier}`
        );
      }
    }
  }
};

const runSnippetTypecheck = (
  sourceTempDir: string,
  files: readonly string[],
  modules: ReadonlyMap<string, string>
): void => {
  const tsconfigPath = join(sourceTempDir, 'tsconfig.json');
  writeFileSync(
    tsconfigPath,
    JSON.stringify(
      {
        compilerOptions: {
          allowImportingTsExtensions: true,
          exactOptionalPropertyTypes: true,
          module: 'ESNext',
          moduleResolution: 'bundler',
          noEmit: true,
          noUncheckedIndexedAccess: true,
          paths: Object.fromEntries(
            [...modules].map(([specifier, file]) => [specifier, [file]])
          ),
          skipLibCheck: true,
          strict: true,
          target: 'ESNext',
        },
        files,
      },
      null,
      2
    ),
    'utf8'
  );

  const result = Bun.spawnSync({
    cmd: ['bunx', 'tsc', '--pretty', 'false', '--project', tsconfigPath],
    cwd: repoRoot,
    stderr: 'pipe',
    stdout: 'pipe',
  });

  if (result.exitCode !== 0) {
    const output =
      `${result.stdout.toString()}${result.stderr.toString()}`.trim();
    throw new Error(output);
  }
};

const removeIfEmpty = (dir: string): void => {
  try {
    const entries = readdirSync(dir);
    if (entries.length === 0) {
      // Use rmdirSync — rmSync with recursive:false throws EISDIR on
      // directories, so the previous call silently left the (empty) dir
      // behind in every contributor's git status.
      rmdirSync(dir);
    }
  } catch {
    // Directory already removed or never existed — nothing to clean up.
  }
};

const readReadme = (config: ReadmeSnippetConfig): string =>
  readFileSync(join(repoRoot, config.readmePath), 'utf8');

/**
 * Typecheck each README's TypeScript snippets against the workspace packages.
 *
 * @param configs - READMEs to check.
 * @param read - Returns the Markdown of a README.
 * @throws Error with the compiler output when a snippet does not typecheck.
 */
export const typecheckReadmes = (
  configs: readonly ReadmeSnippetConfig[],
  read: (config: ReadmeSnippetConfig) => string = readReadme
): readonly ReadmeSnippetCheckResult[] => {
  mkdirSync(tempParentDir, { recursive: true });
  const tempDir = mkdtempSync(join(tempParentDir, 'readme-snippets-src-'));
  try {
    const harnesses = configs.map((config) =>
      writeSnippetHarness(tempDir, config, read(config))
    );
    runSnippetTypecheck(
      tempDir,
      harnesses.flatMap((harness) => harness.files),
      deriveWorkspaceModules()
    );
    return harnesses.map((harness) => harness.result);
  } finally {
    rmSync(tempDir, { force: true, recursive: true });
    removeIfEmpty(tempParentDir);
  }
};

const main = async (): Promise<void> => {
  assertReadmeConfigCoverage(README_SNIPPET_CONFIGS);
  await verifyExportedBindings(
    README_SNIPPET_CONFIGS,
    deriveWorkspaceModules()
  );
  const results = typecheckReadmes(README_SNIPPET_CONFIGS);
  const checked = results
    .map((result) => {
      const count =
        result.snippetCount === 0
          ? 'no TypeScript snippets'
          : `${String(result.snippetCount)} TypeScript snippet${result.snippetCount === 1 ? '' : 's'}`;
      return `- ${result.readmePath}: ${count}`;
    })
    .join('\n');
  console.log(
    `README snippet typecheck passed for ${String(results.length)} README files:\n${checked}`
  );
};

if (import.meta.main) {
  await main();
}
