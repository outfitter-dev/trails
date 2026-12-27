import { describe, expect, test } from 'bun:test';

import * as source from '@ontrails/source';
import type {
  ArrayExpressionNode,
  AssignmentPatternNode,
  AstFieldView,
  AstNode,
  AstParentContext,
  AstParseDiagnostic,
  AstParseDiagnosticLabel,
  AstParseResult,
  AstScopeContext,
  AstScopeDeclaration,
  BinaryExpressionNode,
  BlockStatementNode,
  CallExpressionNode,
  ClassMemberNode,
  CuratedAstNode,
  CollectedSourceFile,
  CollectSourceTreeOptions,
  DeclarationWithIdNode,
  EntityDefinition,
  ExportDeclarationNode,
  ExportSpecifierNode,
  ExpressionStatementNode,
  FindEntityDefinitionsOptions,
  FrameworkNamespaceContext,
  FunctionLikeNode,
  IdentifierNode,
  ImportDeclarationNode,
  ImportSpecifierNode,
  MemberExpressionNode,
  ObjectExpressionNode,
  ProgramNode,
  PropertyNode,
  ResourceDefinition,
  ResourceDependencyReference,
  RestElementNode,
  ReturnStatementNode,
  SourceEdit,
  SourceComment,
  SourceCollectionBoundaryReason,
  SourceCollectionDecision,
  SourceCollectionEntry,
  SourceCollectionEntryKind,
  SourceLocation,
  SourceTreeCollection,
  SkippedSourceEntry,
  StringLiteralMatch,
  StringLiteralNode,
  TrailDefinition,
  UnaryExpressionNode,
  VariableDeclarationNode,
  VariableDeclaratorNode,
} from '@ontrails/source';

const expectedRuntimeExportKeys = [
  'SCOPE_FRAME_COLLECTORS',
  'applySourceEdits',
  'buildFrameworkNamespaceContext',
  'collectPatternBindingNames',
  'collectScopeFrameBindings',
  'collectSourceTree',
  'createSourceEdit',
  'decodeSourceText',
  'deriveConstString',
  'extractBindingName',
  'extractEntityDefinition',
  'extractFirstStringArg',
  'extractPlainTemplateLiteral',
  'extractResourceDefinition',
  'extractStringLiteral',
  'extractStringOrTemplateLiteral',
  'extractTrailDefinition',
  'findConfigProperty',
  'findEntityDefinitions',
  'findImplementationBodies',
  'findResourceDefinitions',
  'findStringLiterals',
  'findTrailDefinitions',
  'findTrailDefinitionsWithForks',
  'findTrailForks',
  'forEachAstChild',
  'getImportSourceValue',
  'getNodeAlternate',
  'getNodeArgument',
  'getNodeArguments',
  'getNodeBody',
  'getNodeBodyNode',
  'getNodeBodyStatements',
  'getNodeCallee',
  'getNodeCases',
  'getNodeComputed',
  'getNodeConsequent',
  'getNodeDeclaration',
  'getNodeDeclarations',
  'getNodeDiscriminant',
  'getNodeElements',
  'getNodeExportKind',
  'getNodeExported',
  'getNodeExpression',
  'getNodeId',
  'getNodeImportKind',
  'getNodeImported',
  'getNodeInit',
  'getNodeIntersectionTypes',
  'getNodeKey',
  'getNodeKind',
  'getNodeLeft',
  'getNodeLocal',
  'getNodeName',
  'getNodeObject',
  'getNodeOperator',
  'getNodeOptional',
  'getNodeParam',
  'getNodeParams',
  'getNodeProperties',
  'getNodeProperty',
  'getNodeQualifier',
  'getNodeReturnType',
  'getNodeRight',
  'getNodeSource',
  'getNodeSpecifiers',
  'getNodeStatic',
  'getNodeSuperClass',
  'getNodeTest',
  'getNodeTypeAnnotation',
  'getNodeTypeArguments',
  'getNodeTypeName',
  'getNodeTypeParameterNames',
  'getNodeUnionTypes',
  'getNodeValue',
  'getNodeValueNode',
  'getPropertyName',
  'getStringValue',
  'identifierName',
  'isArrayExpression',
  'isAssignmentPattern',
  'isAstNode',
  'isBinaryExpression',
  'isBlockStatement',
  'isCallExpression',
  'isClassMember',
  'isDeclarationWithId',
  'isExportAllDeclaration',
  'isExportDeclaration',
  'isExportDefaultDeclaration',
  'isExportNamedDeclaration',
  'isExportSpecifier',
  'isExpressionStatement',
  'isFrameworkNamespaceSource',
  'isFunctionLike',
  'isIdentifier',
  'isImplementationCall',
  'isImportDeclaration',
  'isImportSpecifier',
  'isMemberAccessNonComputed',
  'isMemberExpression',
  'isObjectExpression',
  'isProgram',
  'isProperty',
  'isRestElement',
  'isReturnStatement',
  'isScopeFrameNode',
  'isShadowed',
  'isStringLiteral',
  'isUnaryExpression',
  'isVariableDeclaration',
  'isVariableDeclarator',
  'offsetToLine',
  'offsetToLineColumn',
  'parse',
  'parseWithDiagnostics',
  'propertyKeyName',
  'staticPropertyKeyName',
  'validateSourceEdits',
  'walk',
  'walkChildren',
  'walkScope',
  'walkWithOxcFacade',
  'walkWithParents',
  'walkWithScopeContext',
  'walkWithScopes',
] as const satisfies readonly (keyof typeof source)[];

interface SourceTypeExportContract {
  readonly ArrayExpressionNode: ArrayExpressionNode;
  readonly AssignmentPatternNode: AssignmentPatternNode;
  readonly AstFieldView: AstFieldView;
  readonly AstNode: AstNode;
  readonly AstParentContext: AstParentContext;
  readonly AstParseDiagnostic: AstParseDiagnostic;
  readonly AstParseDiagnosticLabel: AstParseDiagnosticLabel;
  readonly AstParseResult: AstParseResult;
  readonly AstScopeContext: AstScopeContext;
  readonly AstScopeDeclaration: AstScopeDeclaration;
  readonly BinaryExpressionNode: BinaryExpressionNode;
  readonly BlockStatementNode: BlockStatementNode;
  readonly CallExpressionNode: CallExpressionNode;
  readonly ClassMemberNode: ClassMemberNode;
  readonly CollectedSourceFile: CollectedSourceFile;
  readonly CollectSourceTreeOptions: CollectSourceTreeOptions;
  readonly CuratedAstNode: CuratedAstNode;
  readonly DeclarationWithIdNode: DeclarationWithIdNode;
  readonly EntityDefinition: EntityDefinition;
  readonly ExportDeclarationNode: ExportDeclarationNode;
  readonly ExportSpecifierNode: ExportSpecifierNode;
  readonly ExpressionStatementNode: ExpressionStatementNode;
  readonly FindEntityDefinitionsOptions: FindEntityDefinitionsOptions;
  readonly FrameworkNamespaceContext: FrameworkNamespaceContext;
  readonly FunctionLikeNode: FunctionLikeNode;
  readonly IdentifierNode: IdentifierNode;
  readonly ImportDeclarationNode: ImportDeclarationNode;
  readonly ImportSpecifierNode: ImportSpecifierNode;
  readonly MemberExpressionNode: MemberExpressionNode;
  readonly ObjectExpressionNode: ObjectExpressionNode;
  readonly ProgramNode: ProgramNode;
  readonly PropertyNode: PropertyNode;
  readonly ResourceDefinition: ResourceDefinition;
  readonly ResourceDependencyReference: ResourceDependencyReference;
  readonly RestElementNode: RestElementNode;
  readonly ReturnStatementNode: ReturnStatementNode;
  readonly SourceEdit: SourceEdit;
  readonly SourceComment: SourceComment;
  readonly SourceCollectionBoundaryReason: SourceCollectionBoundaryReason;
  readonly SourceCollectionDecision: SourceCollectionDecision;
  readonly SourceCollectionEntry: SourceCollectionEntry;
  readonly SourceCollectionEntryKind: SourceCollectionEntryKind;
  readonly SourceLocation: SourceLocation;
  readonly SourceTreeCollection: SourceTreeCollection;
  readonly SkippedSourceEntry: SkippedSourceEntry;
  readonly StringLiteralMatch: StringLiteralMatch;
  readonly StringLiteralNode: StringLiteralNode;
  readonly TrailDefinition: TrailDefinition;
  readonly UnaryExpressionNode: UnaryExpressionNode;
  readonly VariableDeclarationNode: VariableDeclarationNode;
  readonly VariableDeclaratorNode: VariableDeclaratorNode;
}

const assertSourceTypeExportContract = <T extends SourceTypeExportContract>() =>
  undefined as T | undefined;

describe('@ontrails/source public API', () => {
  test('keeps the exact sorted runtime export keys', () => {
    expect(Object.keys(source).toSorted()).toEqual(expectedRuntimeExportKeys);
    expect(expectedRuntimeExportKeys).toHaveLength(126);
  });

  test('keeps every public type export resolvable at compile time', () => {
    expect(
      assertSourceTypeExportContract<SourceTypeExportContract>()
    ).toBeUndefined();
  });

  test('parses, walks, discovers trails, and recognizes implementation calls', () => {
    const ast = source.parse(
      'example.ts',
      `
        import { trail } from '@ontrails/core';

        export const showUser = trail('user.show', {
          implementation: async (input, ctx) => {
            return userShow.implementation(input, ctx);
          },
        });
      `
    );

    expect(ast).not.toBeNull();
    if (!ast) {
      return;
    }

    expect(source.findTrailDefinitions(ast).map((def) => def.id)).toEqual([
      'user.show',
    ]);

    let sawImplementationCall = false;
    source.walk(ast, (node) => {
      sawImplementationCall ||= source.isImplementationCall(node);
    });
    expect(sawImplementationCall).toBe(true);
  });

  test('returns exact parser-native comment spans with parse diagnostics', () => {
    const sourceCode = [
      '/** Project an error. */',
      'export const project = 1; // ordinary project noun',
      '',
    ].join('\n');
    const result = source.parseWithDiagnostics('example.ts', sourceCode);

    expect(result.diagnostics).toEqual([]);
    expect(
      result.comments.map((comment) => ({
        ...comment,
        source: sourceCode.slice(comment.start, comment.end),
      }))
    ).toEqual([
      {
        end: 24,
        source: '/** Project an error. */',
        start: 0,
        type: 'Block',
        value: '* Project an error. ',
      },
      {
        end: 75,
        source: '// ordinary project noun',
        start: 51,
        type: 'Line',
        value: ' ordinary project noun',
      },
    ]);
  });

  test('fails comment recovery closed when the parser reports diagnostics', () => {
    const result = source.parseWithDiagnostics(
      'broken.ts',
      '/** Project an error. */\nexport const = ;\n'
    );

    expect(result.ast).not.toBeNull();
    expect(result.comments).toEqual([]);
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });
});
