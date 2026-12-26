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

const deriveImportedNames = (file: ts.SourceFile): ReadonlySet<string> =>
  new Set(
    file.statements.filter(ts.isImportDeclaration).flatMap((statement) => {
      const bindings = statement.importClause?.namedBindings;
      return bindings !== undefined && ts.isNamedImports(bindings)
        ? bindings.elements.map(({ name }) => name.text)
        : [];
    })
  );

interface SourceInsertion {
  readonly at: number;
  readonly text: string;
}

/** Put the overlays first in the array, in the style the array already has. */
const insertIntoArray = (
  source: string,
  file: ts.SourceFile,
  array: ts.ArrayLiteralExpression,
  overlays: readonly OverlayImport[]
): SourceInsertion => {
  const at = array.getStart(file) + 1;
  const names = overlays.map(({ name }) => name);
  if (array.elements.length === 0) {
    return { at, text: names.join(', ') };
  }
  return /^[^\S\n]*\r?\n/.test(source.slice(at))
    ? { at, text: names.map((name) => `\n  ${name},`).join('') }
    : { at, text: `${names.join(', ')}, ` };
};

const insertImports = (
  file: ts.SourceFile,
  overlays: readonly OverlayImport[]
): SourceInsertion => {
  const imported = deriveImportedNames(file);
  const lines = overlays
    .filter(({ name }) => !imported.has(name))
    .map(({ from, name }) => `import { ${name} } from '${from}';`);
  const last = file.statements.findLast(ts.isImportDeclaration);
  return last === undefined
    ? { at: 0, text: lines.map((line) => `${line}\n`).join('') }
    : { at: last.getEnd(), text: lines.map((line) => `\n${line}`).join('') };
};

/**
 * Add overlays to an app module, or return `undefined` when its
 * `trailsOverlays` is not a plain exported array that is safe to edit.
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
  const value = findOverlaysValue(file);
  if (value === undefined) {
    if (new RegExp(`\\b${EXPORT_NAME}\\b`).test(source)) {
      return undefined;
    }
    const { at, text } = insertImports(file, overlays);
    const names = overlays.map(({ name }) => name).join(', ');
    return `${source.slice(0, at)}${text}${source.slice(at).trimEnd()}\n\nexport const ${EXPORT_NAME} = [${names}];\n`;
  }
  const array = unwrap(value);
  if (!ts.isArrayLiteralExpression(array)) {
    return undefined;
  }
  return [
    insertIntoArray(source, file, array, overlays),
    insertImports(file, overlays),
  ]
    .toSorted((left, right) => right.at - left.at)
    .reduce(
      (text, insertion) =>
        text.slice(0, insertion.at) + insertion.text + text.slice(insertion.at),
      source
    );
};
