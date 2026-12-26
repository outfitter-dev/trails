/** Adds overlays to the `trailsOverlays` export of an app module's source. */

import ts from 'typescript';

/** One overlay value and the package that exports it. */
export interface OverlayImport {
  readonly from: string;
  readonly name: string;
}

const EXPORT_NAME = 'trailsOverlays';

const unwrap = (expression: ts.Expression): ts.Expression =>
  ts.isAsExpression(expression) ||
  ts.isSatisfiesExpression(expression) ||
  ts.isParenthesizedExpression(expression)
    ? unwrap(expression.expression)
    : expression;

const isExported = (statement: ts.VariableStatement): boolean =>
  statement.modifiers?.some(
    ({ kind }) => kind === ts.SyntaxKind.ExportKeyword
  ) ?? false;

const findOverlaysValue = (file: ts.SourceFile): ts.Expression | undefined =>
  file.statements
    .filter(ts.isVariableStatement)
    .filter(isExported)
    .flatMap(({ declarationList }) => [...declarationList.declarations])
    .find(({ name }) => ts.isIdentifier(name) && name.text === EXPORT_NAME)
    ?.initializer;

/** The local name of each value import, by package and exported name. */
const deriveValueImports = (
  file: ts.SourceFile
): ReadonlyMap<string, string> => {
  const locals = new Map<string, string>();
  for (const { importClause, moduleSpecifier } of file.statements.filter(
    ts.isImportDeclaration
  )) {
    const bindings = importClause?.namedBindings;
    if (
      importClause?.isTypeOnly === false &&
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      ts.isStringLiteral(moduleSpecifier)
    ) {
      for (const { isTypeOnly, name, propertyName } of bindings.elements) {
        if (!isTypeOnly) {
          locals.set(
            `${moduleSpecifier.text}#${(propertyName ?? name).text}`,
            name.text
          );
        }
      }
    }
  }
  return locals;
};

const isNameUsed = (node: ts.Node, name: string): boolean =>
  (ts.isIdentifier(node) && node.text === name) ||
  (ts.forEachChild(node, (child) => isNameUsed(child, name)) ?? false);

interface LocalOverlay extends OverlayImport {
  readonly isImported: boolean;
  readonly local: string;
}

/** Name each overlay in this file, or `undefined` when a name is taken. */
const resolveLocalOverlays = (
  file: ts.SourceFile,
  overlays: readonly OverlayImport[]
): readonly LocalOverlay[] | undefined => {
  const imports = deriveValueImports(file);
  const resolved = overlays.map((overlay) => {
    const local = imports.get(`${overlay.from}#${overlay.name}`);
    return {
      ...overlay,
      isImported: local !== undefined,
      local: local ?? overlay.name,
    };
  });
  return resolved.some(
    ({ isImported, name }) => !isImported && isNameUsed(file, name)
  )
    ? undefined
    : resolved;
};

interface SourceInsertion {
  readonly at: number;
  readonly text: string;
}

/** Put the overlays first in the array, in the style the array already has. */
const insertIntoArray = (
  source: string,
  file: ts.SourceFile,
  array: ts.ArrayLiteralExpression,
  overlays: readonly LocalOverlay[]
): SourceInsertion => {
  const at = array.getStart(file) + 1;
  const names = overlays.map(({ local }) => local);
  if (array.elements.length === 0) {
    return { at, text: names.join(', ') };
  }
  return /^[^\S\n]*\r?\n/.test(source.slice(at))
    ? { at, text: names.map((name) => `\n  ${name},`).join('') }
    : { at, text: `${names.join(', ')}, ` };
};

const insertImports = (
  file: ts.SourceFile,
  overlays: readonly LocalOverlay[]
): SourceInsertion => {
  const lines = overlays
    .filter(({ isImported }) => !isImported)
    .map(({ from, name }) => `import { ${name} } from '${from}';`);
  const last = file.statements.findLast(ts.isImportDeclaration);
  return last === undefined
    ? { at: 0, text: lines.map((line) => `${line}\n`).join('') }
    : { at: last.getEnd(), text: lines.map((line) => `\n${line}`).join('') };
};

/**
 * Add overlays to an app module, or return `undefined` when its
 * `trailsOverlays` is not a plain exported array that is safe to edit, or it
 * already uses an overlay's name for something else.
 */
export const addOverlaysToSource = (
  source: string,
  overlays: readonly OverlayImport[]
): string | undefined => {
  const file = ts.createSourceFile(
    'app.ts',
    source,
    ts.ScriptTarget.Latest,
    true
  );
  const locals = resolveLocalOverlays(file, overlays);
  if (locals === undefined) {
    return undefined;
  }
  const value = findOverlaysValue(file);
  if (value === undefined) {
    if (new RegExp(`\\b${EXPORT_NAME}\\b`).test(source)) {
      return undefined;
    }
    const { at, text } = insertImports(file, locals);
    const names = locals.map(({ local }) => local).join(', ');
    return `${source.slice(0, at)}${text}${source.slice(at).trimEnd()}\n\nexport const ${EXPORT_NAME} = [${names}];\n`;
  }
  const array = unwrap(value);
  if (!ts.isArrayLiteralExpression(array)) {
    return undefined;
  }
  return [
    insertIntoArray(source, file, array, locals),
    insertImports(file, locals),
  ]
    .toSorted((left, right) => right.at - left.at)
    .reduce(
      (text, insertion) =>
        text.slice(0, insertion.at) + insertion.text + text.slice(insertion.at),
      source
    );
};
