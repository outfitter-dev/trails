/**
 * Collects the object shapes that modules of published packages export, keyed by
 * an exact structural signature, so a rule can find one shape declared twice.
 */

import {
  getNodeArguments,
  getNodeBody,
  getNodeBodyStatements,
  getNodeCallee,
  getNodeComputed,
  getNodeDeclaration,
  getNodeDeclarations,
  getNodeId,
  getNodeInit,
  getNodeKey,
  getNodeName,
  getNodeObject,
  getNodeOperator,
  getNodeOptional,
  getNodeProperties,
  getNodeProperty,
  getNodeTypeAnnotation,
  getNodeValueNode,
  identifierName,
  isAstNode,
  isExportNamedDeclaration,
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

const isReadonlyOperator = (node: AstNode): boolean =>
  node.type === 'TSTypeOperator' && getNodeOperator(node) === 'readonly';

/**
 * Serialize a syntax node by structure. Formatting, comments, quote style and
 * `readonly` do not count, and literal values are kept exactly.
 */
const structuralKey = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(structuralKey).join(',')}]`;
  }
  if (isAstNode(value) && isReadonlyOperator(value)) {
    return structuralKey(getNodeTypeAnnotation(value));
  }
  if (typeof value === 'object' && value !== null) {
    const fields = Object.entries(value)
      .filter(([key]) => key !== 'readonly' && !IGNORED_NODE_FIELDS.has(key))
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([key, field]) => `${key}:${structuralKey(field)}`);
    return `{${fields.join(',')}}`;
  }
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
};

const staticKeyName = (node: AstNode): string | null => {
  const key = getNodeKey(node);
  return key && !getNodeComputed(node) ? staticPropertyKeyName(key) : null;
};

/** One field per member, or `null` when any member has no static name and type. */
const typeMemberFields = (
  members: readonly unknown[]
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
    const optional = getNodeOptional(member) ? '?' : '';
    fields.push(`${name}${optional}:${structuralKey(annotation)}`);
  }
  return fields;
};

const interfaceFields = (declaration: AstNode): readonly string[] | null => {
  const { extends: heritage } = declaration;
  const body = getNodeBody(declaration);
  // An inherited member is invisible here, so an extending interface has no
  // complete signature to compare.
  if ((Array.isArray(heritage) && heritage.length > 0) || !isAstNode(body)) {
    return null;
  }
  const members = getNodeBody(body);
  return Array.isArray(members) ? typeMemberFields(members) : null;
};

const typeAliasFields = (declaration: AstNode): readonly string[] | null => {
  const annotation = getNodeTypeAnnotation(declaration);
  if (annotation?.type !== 'TSTypeLiteral') {
    return null;
  }
  const { members } = annotation;
  return Array.isArray(members) ? typeMemberFields(members) : null;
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
  initializer: AstNode | undefined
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
    fields.push(`${name}:${structuralKey(value)}`);
  }
  return fields;
};

const declaredShapes = (declaration: AstNode): readonly NamedShape[] => {
  if (isVariableDeclaration(declaration)) {
    return getNodeDeclarations(declaration).flatMap((declarator) => {
      const name = getNodeName(getNodeId(declarator));
      const fields = zodObjectFields(getNodeInit(declarator));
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
      ? interfaceFields(declaration)
      : typeAliasFields(declaration);
  const { typeParameters } = declaration;
  return fields
    ? [
        {
          fields,
          kind: 'type' as const,
          name,
          start: declaration.start,
          typeParameters: isAstNode(typeParameters)
            ? structuralKey(typeParameters)
            : '',
        },
      ]
    : [];
};

const fileShapes = (
  sourceFile: WardenProjectContextSourceFile
): readonly NamedShape[] => {
  const ast = parse(sourceFile.filePath, sourceFile.sourceCode);
  if (!ast) {
    return [];
  }
  return getNodeBodyStatements(ast).flatMap((statement) => {
    const declaration = isExportNamedDeclaration(statement)
      ? getNodeDeclaration(statement)
      : undefined;
    return declaration ? declaredShapes(declaration) : [];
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
 * by exact signature: type parameters, then field names, optionality and type
 * syntax, in any order. An export counts whether or not the package entry point passes it on.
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
    for (const shape of fileShapes(sourceFile)) {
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
