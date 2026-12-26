import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { discoverWorkspaces } from '@ontrails/trails/release';
import ts from 'typescript';
import { z } from 'zod';

/** One name a package entry point exports. */
export interface PublicExport {
  /** How to call it, one entry per overload. Empty when it is not callable. */
  readonly calls: readonly string[];
  readonly description: string;
  readonly group: 'class' | 'function' | 'type' | 'value';
  readonly name: string;
  /** Repository path of the declaration, or the npm package that owns it. */
  readonly source: { readonly external: boolean; readonly path: string };
  /** What a non-callable value is, such as `trail` or `Zod schema`. */
  readonly valueKind: string;
}

export interface PublicEntryPoint {
  readonly exports: readonly PublicExport[];
  readonly specifier: string;
}

export interface PublicPackage {
  readonly description: string;
  readonly entryPoints: readonly PublicEntryPoint[];
  readonly name: string;
  readonly path: string;
}

interface EntryPointSource {
  readonly file: string;
  readonly specifier: string;
}

/** An entry that differs by runtime still names one source: its `types`. */
const exportTargetSchema = z.union([
  z.string(),
  z.object({ types: z.string() }).transform(({ types }) => types),
]);

const packageManifestSchema = z.object({
  description: z.string().default(''),
  exports: z.record(z.string(), exportTargetSchema).default({}),
});

const MAX_RETURN_TYPE_LENGTH = 72;

/** Compare by code unit so the order never depends on the host locale. */
const byCodeUnit = (left: string, right: string): number => {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
};

const collapse = (text: string): string => text.replaceAll(/\s+/gu, ' ').trim();

/** Replace `{@link Name}` and `{@link target | label}` with a code span. */
const unlink = (text: string): string =>
  text.replaceAll(
    /\{@link(?:code|plain)?\s+([^\s|}]+)(?:\s*\|?\s*([^}]*))?\}/gu,
    (_tag, target: string, label = '') => label.trim() || `\`${target}\``
  );

/** Keep the first sentence of the first paragraph of a doc comment. */
export const summarize = (comment: string): string => {
  const paragraph = collapse(unlink(comment.trim().split(/\n\s*\n/u)[0] ?? ''));
  for (const match of paragraph.matchAll(/[.!?](?=\s+[A-Z`{[])/gu)) {
    const sentence = paragraph.slice(0, match.index + 1);
    if (!/\b(?:e\.g|i\.e|etc|vs)\.$/u.test(sentence)) {
      return sentence;
    }
  }
  return paragraph;
};

/**
 * True when a blank line separates a declaration from the comment above it. The
 * compiler still attaches that comment, but it describes the file or section.
 */
const isDetachedComment = (declaration: ts.Declaration): boolean => {
  const comment = ts
    .getJSDocCommentsAndTags(declaration)
    .findLast((node) => ts.isJSDoc(node));
  if (!comment) {
    return false;
  }
  const { text } = declaration.getSourceFile();
  return /\n\s*\n/u.test(text.slice(comment.end, comment.parent.getStart()));
};

const describeSymbol = (
  checker: ts.TypeChecker,
  symbol: ts.Symbol,
  declaration: ts.Declaration
): string => {
  if (isDetachedComment(declaration)) {
    return '';
  }
  const deprecated = symbol
    .getJsDocTags(checker)
    .find(({ name }) => name === 'deprecated');
  const replacement = summarize(ts.displayPartsToString(deprecated?.text));
  return [
    summarize(ts.displayPartsToString(symbol.getDocumentationComment(checker))),
    deprecated && (replacement ? `Deprecated: ${replacement}` : 'Deprecated.'),
  ]
    .filter(Boolean)
    .join(' ');
};

const parameterText = (parameter: ts.ParameterDeclaration): string => {
  const name = ts.isIdentifier(parameter.name)
    ? parameter.name.text
    : 'options';
  if (parameter.dotDotDotToken) {
    return `...${name}`;
  }
  return parameter.questionToken || parameter.initializer ? `${name}?` : name;
};

const callText = (name: string, signature: ts.Signature): string => {
  // Compiler-synthesized signatures have no declaration, despite the type.
  const declaration: ts.SignatureDeclaration | ts.JSDocSignature | undefined =
    signature.getDeclaration();
  if (!declaration || ts.isJSDocSignature(declaration)) {
    return `${name}()`;
  }
  const parameters = declaration.parameters
    .filter(
      ({ name: parameter }) =>
        !(ts.isIdentifier(parameter) && parameter.text === 'this')
    )
    .map(parameterText)
    .join(', ');
  const returns = declaration.type
    ? collapse(declaration.type.getText()).replace(/^\| /u, '')
    : '';
  return returns.length > 0 && returns.length <= MAX_RETURN_TYPE_LENGTH
    ? `${name}(${parameters}): ${returns}`
    : `${name}(${parameters})`;
};

const describeValue = (type: ts.Type): string => {
  if (type.isStringLiteral()) {
    return `\`'${type.value}'\``;
  }
  if (type.isNumberLiteral()) {
    return `\`${type.value}\``;
  }
  // A trail with an authored output schema is `Trail` intersected with it.
  const parts = type.isIntersection() ? [type, ...type.types] : [type];
  const typeNames = parts.map(
    (part) => (part.aliasSymbol ?? part.getSymbol())?.name ?? ''
  );
  if (typeNames.some((name) => name.startsWith('Zod'))) {
    return 'Zod schema';
  }
  return (
    ['Layer', 'Resource', 'Signal', 'Trail']
      .find((kind) => typeNames.includes(kind))
      ?.toLowerCase() ?? 'constant'
  );
};

const describeSource = (
  root: string,
  declaration: ts.Declaration
): PublicExport['source'] => {
  const path = relative(root, declaration.getSourceFile().fileName).replaceAll(
    '\\',
    '/'
  );
  const external = path.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)\//u)?.[1];
  return external
    ? { external: true, path: external }
    : { external: false, path };
};

const hasFlag = (symbol: ts.Symbol, flag: ts.SymbolFlags): boolean =>
  // oxlint-disable-next-line no-bitwise -- the compiler API exposes symbol kinds only as bit flags
  (symbol.flags & flag) !== 0;

const readExport = (
  root: string,
  checker: ts.TypeChecker,
  exported: ts.Symbol,
  existsAtRuntime: boolean
): readonly PublicExport[] => {
  const symbol = hasFlag(exported, ts.SymbolFlags.Alias)
    ? checker.getAliasedSymbol(exported)
    : exported;
  const [declaration] = symbol.declarations ?? [];
  if (!declaration) {
    throw new Error(`Cannot resolve the declaration of '${exported.name}'.`);
  }
  const shared = {
    description: describeSymbol(checker, symbol, declaration),
    name: exported.name,
    source: describeSource(root, declaration),
  };
  const none = { calls: [], valueKind: '' };
  if (hasFlag(symbol, ts.SymbolFlags.Class)) {
    return [{ ...shared, ...none, group: existsAtRuntime ? 'class' : 'type' }];
  }
  const found: PublicExport[] = [];
  if (existsAtRuntime && hasFlag(symbol, ts.SymbolFlags.Value)) {
    const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
    const calls = type
      .getCallSignatures()
      .map((signature) => callText(exported.name, signature));
    found.push(
      calls.length > 0
        ? {
            ...shared,
            calls: [...new Set(calls)],
            group: 'function',
            valueKind: '',
          }
        : {
            ...shared,
            calls: [],
            group: 'value',
            valueKind: describeValue(type),
          }
    );
  }
  if (hasFlag(symbol, ts.SymbolFlags.Type)) {
    found.push({ ...shared, ...none, group: 'type' });
  }
  return found;
};

const assertSourceTarget = (specifier: string, target: string): void => {
  if (!/\.tsx?$/u.test(target)) {
    throw new Error(
      `${specifier} exports ${target}, which the API reference cannot read. Point it at TypeScript source.`
    );
  }
};

const createProgram = (root: string, files: readonly string[]): ts.Program => {
  const configPath = join(root, 'tsconfig.json');
  const { options } = ts.parseJsonConfigFileContent(
    ts.readConfigFile(configPath, (path) => ts.sys.readFile(path)).config,
    ts.sys,
    root
  );
  return ts.createProgram([...files], {
    ...options,
    jsx: ts.JsxEmit.ReactJSX,
    noEmit: true,
    types: [],
  });
};

const readEntryPoint = (
  root: string,
  program: ts.Program,
  { file, specifier }: EntryPointSource
): PublicEntryPoint => {
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(file);
  const module = sourceFile && checker.getSymbolAtLocation(sourceFile);
  if (!module) {
    throw new Error(`${specifier} does not resolve to a module: ${file}`);
  }
  // The type of the module object leaves out every name re-exported with
  // `export type`, even where the original declaration is also a value.
  const runtimeNames = new Set(
    checker
      .getTypeOfSymbolAtLocation(module, sourceFile)
      .getProperties()
      .map(({ name }) => name)
  );
  return {
    exports: checker
      .getExportsOfModule(module)
      .flatMap((exported) =>
        readExport(root, checker, exported, runtimeNames.has(exported.name))
      )
      .toSorted((left, right) => byCodeUnit(left.name, right.name)),
    specifier,
  };
};

/**
 * Read every name each published package exports, from the `exports` map of its
 * manifest and the TypeScript compiler's view of the source.
 */
export const readPublicPackages = async (
  root: string
): Promise<readonly PublicPackage[]> => {
  const workspaces = await discoverWorkspaces(root);
  const packages = workspaces
    .filter(({ isPrivate }) => !isPrivate)
    .map(({ name, relativePath }) => {
      const manifest = packageManifestSchema.parse(
        JSON.parse(
          readFileSync(join(root, relativePath, 'package.json'), 'utf8')
        )
      );
      const entryPoints = Object.entries(manifest.exports)
        .filter(([subpath]) => subpath !== './package.json')
        .map(([subpath, target]) => {
          const specifier = `${name}${subpath.slice(1)}`;
          assertSourceTarget(specifier, target);
          return { file: join(root, relativePath, target), specifier };
        })
        .toSorted((left, right) => byCodeUnit(left.specifier, right.specifier));
      return {
        description: manifest.description,
        entryPoints,
        name,
        path: relativePath,
      };
    })
    .filter(({ entryPoints }) => entryPoints.length > 0)
    .toSorted((left, right) => byCodeUnit(left.name, right.name));

  const program = createProgram(
    root,
    packages.flatMap(({ entryPoints }) => entryPoints.map(({ file }) => file))
  );
  return packages.map((entry) => ({
    ...entry,
    entryPoints: entry.entryPoints.map((source) =>
      readEntryPoint(root, program, source)
    ),
  }));
};

/**
 * List the exports that have no doc comment, once per declaring file. Names
 * re-exported from an npm package are left out, because their comments belong
 * to that package.
 */
export const listUndescribedExports = (
  packages: readonly PublicPackage[]
): readonly string[] => [
  ...new Set(
    packages.flatMap(({ entryPoints }) =>
      entryPoints.flatMap(({ exports }) =>
        exports
          .filter(
            ({ description, source }) => !(description || source.external)
          )
          .map(({ name, source }) => `${name} (${source.path})`)
      )
    )
  ),
];
