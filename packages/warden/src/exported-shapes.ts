/**
 * Collects the object shapes that modules of published packages export, keyed by
 * an exact structural signature, so a rule can find one shape declared twice.
 */

import {
  getImportSourceValue,
  getNodeArguments,
  getNodeBody,
  getNodeBodyStatements,
  getNodeCallee,
  getNodeComputed,
  getNodeDeclaration,
  getNodeDeclarations,
  getNodeExported,
  getNodeId,
  getNodeImported,
  getNodeInit,
  getNodeKey,
  getNodeLocal,
  getNodeName,
  getNodeObject,
  getNodeOperator,
  getNodeOptional,
  getNodeProperties,
  getNodeProperty,
  getNodeSource,
  getNodeSpecifiers,
  getNodeTypeAnnotation,
  getNodeValueNode,
  identifierName,
  isAstNode,
  isExportNamedDeclaration,
  isImportDeclaration,
  isVariableDeclaration,
  offsetToLine,
  parse,
  staticPropertyKeyName,
} from '@ontrails/source';
import type { AstNode } from '@ontrails/source';

import type { WardenProjectContextSourceFile } from './project-context.js';
import { normalizePath } from './resolve.js';
import { isTestFile } from './rules/scan.js';
import type { WardenExportedShapeDefinition } from './rules/types.js';
import type { WardenPublicWorkspace } from './workspaces.js';

/** A one-field object says too little to call a match a copy. */
const MIN_SHAPE_FIELDS = 2;

interface NamedShape {
  readonly fields: readonly string[];
  readonly kind: WardenExportedShapeDefinition['kind'];
  readonly name: string;
  readonly start: number;
  /** Type parameters with their constraints and defaults, or empty. */
  readonly typeParameters: string;
}

/** Node fields that record position or spelling rather than meaning. */
const IGNORED_NODE_FIELDS = new Set([
  'end',
  'loc',
  'parent',
  'range',
  'raw',
  'start',
]);

/** Where a name comes from, for each name that a module declares or imports. */
type ModuleBindings = ReadonlyMap<string, string>;

const packageOf = (specifier: string): string =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/');

const importedBindings = (
  statement: AstNode,
  workspaceName: string
): readonly (readonly [string, string])[] => {
  const source = getImportSourceValue(statement);
  if (typeof source !== 'string') {
    return [];
  }
  const owner = source.startsWith('.') ? workspaceName : packageOf(source);
  return (getNodeSpecifiers(statement) ?? []).flatMap((specifier) => {
    const local = identifierName(getNodeLocal(specifier));
    const imported =
      identifierName(getNodeImported(specifier)) ?? specifier.type;
    return local ? [[local, `${owner}#${imported}`] as const] : [];
  });
};

/**
 * Tie each module-level name to the package that owns it. Two packages can use
 * one name for different types, so a name alone does not show that they agree.
 */
const moduleBindings = (
  statements: readonly AstNode[],
  workspaceName: string
): ModuleBindings =>
  new Map(
    statements.flatMap((statement) => {
      if (isImportDeclaration(statement)) {
        return importedBindings(statement, workspaceName);
      }
      const declaration = isExportNamedDeclaration(statement)
        ? getNodeDeclaration(statement)
        : statement;
      const declared = declaration
        ? [declaration, ...(getNodeDeclarations(declaration) ?? [])]
        : [];
      return declared.flatMap((node) => {
        const name = getNodeName(getNodeId(node));
        return name ? [[name, `${workspaceName}#${name}`] as const] : [];
      });
    })
  );

const isReadonlyOperator = (node: AstNode): boolean =>
  node.type === 'TSTypeOperator' && getNodeOperator(node) === 'readonly';

/** Child fields whose identifier is a member name and not a reference. */
const MEMBER_NAME_FIELDS = new Set(['key', 'property']);

/**
 * Serialize a syntax node by structure. Formatting, comments, quote style and
 * `readonly` do not count. Literal values are kept exactly, and a reference
 * counts by the package that owns the name.
 */
const structuralKey = (
  value: unknown,
  bindings: ModuleBindings,
  parentField?: string
): string => {
  if (Array.isArray(value)) {
    return `[${value.map((item) => structuralKey(item, bindings)).join(',')}]`;
  }
  if (isAstNode(value)) {
    if (isReadonlyOperator(value)) {
      return structuralKey(getNodeTypeAnnotation(value), bindings);
    }
    const owner = bindings.get(identifierName(value) ?? '');
    if (owner && !MEMBER_NAME_FIELDS.has(parentField ?? '')) {
      return owner;
    }
  }
  if (typeof value === 'object' && value !== null) {
    const fields = Object.entries(value)
      .filter(([key]) => key !== 'readonly' && !IGNORED_NODE_FIELDS.has(key))
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([key, field]) => `${key}:${structuralKey(field, bindings, key)}`);
    return `{${fields.join(',')}}`;
  }
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
};

const staticKeyName = (node: AstNode): string | null => {
  const key = getNodeKey(node);
  return key && !getNodeComputed(node) ? staticPropertyKeyName(key) : null;
};

/** Keeps the name apart from the rest, because a quoted name can hold any character. */
const fieldKey = (name: string, optional: boolean, type: string): string =>
  JSON.stringify([name, optional, type]);

/** One field per member, or `null` when any member has no static name and type. */
const typeMemberFields = (
  members: readonly unknown[],
  bindings: ModuleBindings
): readonly string[] | null => {
  const fields: string[] = [];
  for (const member of members) {
    if (!isAstNode(member) || member.type !== 'TSPropertySignature') {
      return null;
    }
    const name = staticKeyName(member);
    const annotation = getNodeTypeAnnotation(member);
    if (!name || !annotation) {
      return null;
    }
    fields.push(
      fieldKey(
        name,
        getNodeOptional(member) === true,
        structuralKey(annotation, bindings)
      )
    );
  }
  return fields;
};

const interfaceFields = (
  declaration: AstNode,
  bindings: ModuleBindings
): readonly string[] | null => {
  const { extends: heritage } = declaration;
  const body = getNodeBody(declaration);
  // An inherited member is invisible here, so an extending interface has no
  // complete signature to compare.
  if ((Array.isArray(heritage) && heritage.length > 0) || !isAstNode(body)) {
    return null;
  }
  const members = getNodeBody(body);
  return Array.isArray(members) ? typeMemberFields(members, bindings) : null;
};

const typeAliasFields = (
  declaration: AstNode,
  bindings: ModuleBindings
): readonly string[] | null => {
  const annotation = getNodeTypeAnnotation(declaration);
  if (annotation?.type !== 'TSTypeLiteral') {
    return null;
  }
  const { members } = annotation;
  return Array.isArray(members) ? typeMemberFields(members, bindings) : null;
};

const isZodObjectCall = (node: AstNode): boolean => {
  const callee = getNodeCallee(node);
  return (
    node.type === 'CallExpression' &&
    callee?.type === 'MemberExpression' &&
    identifierName(getNodeObject(callee)) === 'z' &&
    identifierName(getNodeProperty(callee)) === 'object'
  );
};

const zodObjectFields = (
  initializer: AstNode | undefined,
  bindings: ModuleBindings
): readonly string[] | null => {
  if (!initializer || !isZodObjectCall(initializer)) {
    return null;
  }
  const [shape] = getNodeArguments(initializer) ?? [];
  if (shape?.type !== 'ObjectExpression') {
    return null;
  }
  const fields: string[] = [];
  for (const property of getNodeProperties(shape) ?? []) {
    const name = staticKeyName(property);
    const value = getNodeValueNode(property);
    if (!name || !value) {
      return null;
    }
    fields.push(fieldKey(name, false, structuralKey(value, bindings)));
  }
  return fields;
};

const declaredShapes = (
  declaration: AstNode,
  bindings: ModuleBindings
): readonly NamedShape[] => {
  if (isVariableDeclaration(declaration)) {
    return getNodeDeclarations(declaration).flatMap((declarator) => {
      const name = getNodeName(getNodeId(declarator));
      const fields = zodObjectFields(getNodeInit(declarator), bindings);
      return name && fields
        ? [
            {
              fields,
              kind: 'schema' as const,
              name,
              start: declarator.start,
              typeParameters: '',
            },
          ]
        : [];
    });
  }

  const name = getNodeName(getNodeId(declaration));
  if (!name) {
    return [];
  }
  const fields =
    declaration.type === 'TSInterfaceDeclaration'
      ? interfaceFields(declaration, bindings)
      : typeAliasFields(declaration, bindings);
  const { typeParameters } = declaration;
  return fields
    ? [
        {
          fields,
          kind: 'type' as const,
          name,
          start: declaration.start,
          typeParameters: isAstNode(typeParameters)
            ? structuralKey(typeParameters, bindings)
            : '',
        },
      ]
    : [];
};

/** The name of every interface declaration, once for each declaration. */
const declaredInterfaceNames = (
  statements: readonly AstNode[]
): readonly string[] =>
  statements.flatMap((statement) => {
    const declaration = isExportNamedDeclaration(statement)
      ? getNodeDeclaration(statement)
      : statement;
    const name =
      declaration?.type === 'TSInterfaceDeclaration'
        ? getNodeName(getNodeId(declaration))
        : null;
    return name ? [name] : [];
  });

/** `[local name, exported name]` for each entry of `export { ... }` lists. */
const exportListNames = (
  statements: readonly AstNode[]
): readonly (readonly [string, string])[] =>
  statements.flatMap((statement) => {
    // `export { ... } from` passes on another module's declaration.
    if (!isExportNamedDeclaration(statement) || getNodeSource(statement)) {
      return [];
    }
    return (getNodeSpecifiers(statement) ?? []).flatMap((specifier) => {
      const local = identifierName(getNodeLocal(specifier));
      const exported = identifierName(getNodeExported(specifier));
      return local && exported ? [[local, exported] as const] : [];
    });
  });

const fileShapes = (
  sourceFile: WardenProjectContextSourceFile,
  workspaceName: string
): readonly NamedShape[] => {
  const ast = parse(sourceFile.filePath, sourceFile.sourceCode);
  if (!ast) {
    return [];
  }
  const statements = getNodeBodyStatements(ast);
  const bindings = moduleBindings(statements, workspaceName);
  const interfaces = declaredInterfaceNames(statements);
  const listed = exportListNames(statements);
  return statements.flatMap((statement) => {
    const exported = isExportNamedDeclaration(statement);
    const declaration = exported ? getNodeDeclaration(statement) : statement;
    const shapes = declaration ? declaredShapes(declaration, bindings) : [];
    return shapes.flatMap((shape) => {
      // Declarations of one interface merge, so none of them is the whole shape.
      if (interfaces.filter((name) => name === shape.name).length > 1) {
        return [];
      }
      const names = [
        ...(exported ? [shape.name] : []),
        ...listed.flatMap(([local, name]) =>
          local === shape.name ? [name] : []
        ),
      ];
      return names.map((name) => ({ ...shape, name }));
    });
  });
};

const owningWorkspace = (
  filePath: string,
  workspaces: readonly WardenPublicWorkspace[]
): WardenPublicWorkspace | undefined => {
  const path = normalizePath(filePath);
  return workspaces.find((workspace) =>
    path.startsWith(`${normalizePath(workspace.rootDir)}/`)
  );
};

/**
 * Group the exported object types and Zod object schemas of published packages
 * by exact signature: type parameters, then field names, optionality and types, in
 * any order. An export counts whether or not the package entry point passes it on.
 */
export const collectProjectExportedShapes = ({
  publicWorkspaces,
  sourceFiles,
}: {
  readonly publicWorkspaces: ReadonlyMap<string, WardenPublicWorkspace>;
  readonly sourceFiles: readonly WardenProjectContextSourceFile[];
}): ReadonlyMap<string, readonly WardenExportedShapeDefinition[]> => {
  const workspaces = [...publicWorkspaces.values()];
  const shapes = new Map<string, WardenExportedShapeDefinition[]>();

  for (const sourceFile of sourceFiles) {
    const workspace =
      sourceFile.kind === 'typescript' && !isTestFile(sourceFile.filePath)
        ? owningWorkspace(sourceFile.filePath, workspaces)
        : undefined;
    if (!workspace) {
      continue;
    }
    for (const shape of fileShapes(sourceFile, workspace.name)) {
      const { fields, kind, name, start, typeParameters } = shape;
      if (fields.length < MIN_SHAPE_FIELDS) {
        continue;
      }
      const signature = `${kind}${typeParameters}{${fields.toSorted().join(';')}}`;
      const definitions = shapes.get(signature) ?? [];
      definitions.push({
        filePath: sourceFile.filePath,
        kind,
        line: offsetToLine(sourceFile.sourceCode, start),
        name,
        workspaceName: workspace.name,
      });
      shapes.set(signature, definitions);
    }
  }

  return new Map(
    [...shapes].map(([signature, definitions]) => [
      signature,
      definitions.toSorted(
        (left, right) =>
          left.workspaceName.localeCompare(right.workspaceName) ||
          left.filePath.localeCompare(right.filePath) ||
          left.line - right.line
      ),
    ])
  );
};
