<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/source` exports

Shared source-code AST parsing, walking, location, edit, literal, and Trails syntax helpers.

Every name the package exports, by import path. See the [API reference](../../api-reference.md) for the other packages, and the [package source](../../../packages/source) for full types.

## `@ontrails/source`

### `@ontrails/source` functions

| Name | Call | Description |
| --- | --- | --- |
| [`applySourceEdits`](../../../packages/source/src/edits.ts) | `applySourceEdits(sourceCode, edits): string` | |
| [`buildFrameworkNamespaceContext`](../../../packages/source/src/trails.ts) | `buildFrameworkNamespaceContext(ast): FrameworkNamespaceContext` | |
| [`collectPatternBindingNames`](../../../packages/source/src/scopes.ts) | `collectPatternBindingNames(pattern): ReadonlySet<string>` | Collect identifier targets in a binding or assignment pattern. |
| [`collectScopeFrameBindings`](../../../packages/source/src/scopes.ts) | `collectScopeFrameBindings(node): ReadonlySet<string>` | Collect the identifier bindings introduced \*directly\* by a scope frame node. |
| [`collectSourceTree`](../../../packages/source/src/collection.ts) | `collectSourceTree(root, options?): SourceTreeCollection \| null` | Collect files from exactly one working tree, pruning nested Git observations. |
| [`createSourceEdit`](../../../packages/source/src/edits.ts) | `createSourceEdit(start, end, replacement): SourceEdit` | |
| [`deriveConstString`](../../../packages/source/src/literals.ts) | `deriveConstString(name, sourceCode): string \| null` | Best-effort resolution of `const NAME = 'value'` declarations via regex. |
| [`extractBindingName`](../../../packages/source/src/literals.ts) | `extractBindingName(node): string \| null` | |
| [`extractEntityDefinition`](../../../packages/source/src/trails.ts) | `extractEntityDefinition(node, context?): Omit<EntityDefinition, 'bindingName'> \| null` | |
| [`extractFirstStringArg`](../../../packages/source/src/literals.ts) | `extractFirstStringArg(node): string \| null` | Extract the first string argument from a CallExpression. |
| [`extractPlainTemplateLiteral`](../../../packages/source/src/literals.ts) | `extractPlainTemplateLiteral(node): string \| null` | |
| [`extractResourceDefinition`](../../../packages/source/src/resources.ts) | `extractResourceDefinition(node, context?): Omit<ResourceDefinition, 'bindingName'> \| null` | Extract a single `resource('id', { ... })` or namespaced `core.resource(...)` definition from a `CallExpression` node. |
| [`extractStringLiteral`](../../../packages/source/src/literals.ts) | `extractStringLiteral(node): string \| null` | Extract a string literal value, or null when the node is not a string. |
| [`extractStringOrTemplateLiteral`](../../../packages/source/src/literals.ts) | `extractStringOrTemplateLiteral(node): string \| null` | Extract a string value from either a string literal or a plain template literal (no `${...}` expressions). |
| [`extractTrailDefinition`](../../../packages/source/src/trails.ts) | `extractTrailDefinition(node, context?): TrailDefinition \| null` | |
| [`findConfigProperty`](../../../packages/source/src/literals.ts) | `findConfigProperty(config, propertyName): AstNode \| null` | Find a Property node by key name inside an ObjectExpression config. |
| [`findEntityDefinitions`](../../../packages/source/src/trails.ts) | `findEntityDefinitions(ast, context?, options?): EntityDefinition[]` | Return every `entity('name', ...)` definition reachable from the AST, in source order, deduplicated by call-expression start offset. |
| [`findImplementationBodies`](../../../packages/source/src/trails.ts) | `findImplementationBodies(node): AstNode[]` | Find `implementation:` property values. |
| [`findResourceDefinitions`](../../../packages/source/src/resources.ts) | `findResourceDefinitions(ast, context?): readonly ResourceDefinition[]` | Find every `resource('id', { ... })` definition in an AST in source order, resolving same-file dependency binding references through lexical scope. |
| [`findStringLiterals`](../../../packages/source/src/literals.ts) | `findStringLiterals(ast, predicate?): StringLiteralMatch[]` | |
| [`findTrailDefinitions`](../../../packages/source/src/trails.ts) | `findTrailDefinitions(ast): TrailDefinition[]` | |
| [`forEachAstChild`](../../../packages/source/src/scopes.ts) | `forEachAstChild(node, visit): void` | |
| [`getImportSourceValue`](../../../packages/source/src/trails.ts) | `getImportSourceValue(node): unknown` | Read the module specifier of an import node, or `undefined` without one. |
| [`getNodeAlternate`](../../../packages/source/src/nodes.ts) | `getNodeAlternate(node): AstNode \| undefined` | |
| [`getNodeArgument`](../../../packages/source/src/nodes.ts) | `getNodeArgument(node): AstNode \| undefined` | |
| [`getNodeArguments`](../../../packages/source/src/nodes.ts) | `getNodeArguments(node): readonly AstNode[]` | |
| [`getNodeBody`](../../../packages/source/src/nodes.ts) | `getNodeBody(node): AstNode \| readonly AstNode[] \| undefined` | |
| [`getNodeBodyNode`](../../../packages/source/src/nodes.ts) | `getNodeBodyNode(node): AstNode \| undefined` | |
| [`getNodeBodyStatements`](../../../packages/source/src/nodes.ts) | `getNodeBodyStatements(node): readonly AstNode[]` | |
| [`getNodeCallee`](../../../packages/source/src/nodes.ts) | `getNodeCallee(node): AstNode \| undefined` | |
| [`getNodeCases`](../../../packages/source/src/nodes.ts) | `getNodeCases(node): readonly AstNode[]` | |
| [`getNodeComputed`](../../../packages/source/src/nodes.ts) | `getNodeComputed(node): boolean \| undefined` | |
| [`getNodeConsequent`](../../../packages/source/src/nodes.ts) | `getNodeConsequent(node): AstNode \| undefined` | |
| [`getNodeDeclaration`](../../../packages/source/src/nodes.ts) | `getNodeDeclaration(node): AstNode \| undefined` | |
| [`getNodeDeclarations`](../../../packages/source/src/nodes.ts) | `getNodeDeclarations(node): readonly AstNode[]` | |
| [`getNodeDiscriminant`](../../../packages/source/src/nodes.ts) | `getNodeDiscriminant(node): AstNode \| undefined` | |
| [`getNodeElements`](../../../packages/source/src/nodes.ts) | `getNodeElements(node): readonly (AstNode \| null)[]` | |
| [`getNodeExportKind`](../../../packages/source/src/nodes.ts) | `getNodeExportKind(node): string \| undefined` | |
| [`getNodeExported`](../../../packages/source/src/nodes.ts) | `getNodeExported(node): AstNode \| undefined` | |
| [`getNodeExpression`](../../../packages/source/src/nodes.ts) | `getNodeExpression(node): AstNode \| undefined` | |
| [`getNodeId`](../../../packages/source/src/nodes.ts) | `getNodeId(node): AstNode \| undefined` | |
| [`getNodeImportKind`](../../../packages/source/src/nodes.ts) | `getNodeImportKind(node): string \| undefined` | |
| [`getNodeImported`](../../../packages/source/src/nodes.ts) | `getNodeImported(node): AstNode \| undefined` | |
| [`getNodeInit`](../../../packages/source/src/nodes.ts) | `getNodeInit(node): AstNode \| undefined` | |
| [`getNodeIntersectionTypes`](../../../packages/source/src/nodes.ts) | `getNodeIntersectionTypes(node): readonly AstNode[]` | Return only the immediate members of a TypeScript intersection. |
| [`getNodeKey`](../../../packages/source/src/nodes.ts) | `getNodeKey(node): AstNode \| undefined` | |
| [`getNodeKind`](../../../packages/source/src/nodes.ts) | `getNodeKind(node): string \| undefined` | |
| [`getNodeLeft`](../../../packages/source/src/nodes.ts) | `getNodeLeft(node): AstNode \| undefined` | |
| [`getNodeLocal`](../../../packages/source/src/nodes.ts) | `getNodeLocal(node): AstNode \| undefined` | |
| [`getNodeName`](../../../packages/source/src/nodes.ts) | `getNodeName(node): string \| undefined` | |
| [`getNodeObject`](../../../packages/source/src/nodes.ts) | `getNodeObject(node): AstNode \| undefined` | |
| [`getNodeOperator`](../../../packages/source/src/nodes.ts) | `getNodeOperator(node): string \| undefined` | |
| [`getNodeOptional`](../../../packages/source/src/nodes.ts) | `getNodeOptional(node): boolean` | Whether a call or member access uses optional chaining. |
| [`getNodeParam`](../../../packages/source/src/nodes.ts) | `getNodeParam(node): AstNode \| undefined` | |
| [`getNodeParams`](../../../packages/source/src/nodes.ts) | `getNodeParams(node): readonly AstNode[]` | |
| [`getNodeProperties`](../../../packages/source/src/nodes.ts) | `getNodeProperties(node): readonly AstNode[]` | |
| [`getNodeProperty`](../../../packages/source/src/nodes.ts) | `getNodeProperty(node): AstNode \| undefined` | |
| [`getNodeQualifier`](../../../packages/source/src/nodes.ts) | `getNodeQualifier(node): AstNode \| undefined` | Return the exported type selected by an inline TypeScript import. |
| [`getNodeReturnType`](../../../packages/source/src/nodes.ts) | `getNodeReturnType(node): AstNode \| undefined` | |
| [`getNodeRight`](../../../packages/source/src/nodes.ts) | `getNodeRight(node): AstNode \| undefined` | |
| [`getNodeSource`](../../../packages/source/src/nodes.ts) | `getNodeSource(node): AstNode \| undefined` | |
| [`getNodeSpecifiers`](../../../packages/source/src/nodes.ts) | `getNodeSpecifiers(node): readonly AstNode[]` | |
| [`getNodeStatic`](../../../packages/source/src/nodes.ts) | `getNodeStatic(node): boolean` | Whether a class member belongs to the class rather than its instances. |
| [`getNodeSuperClass`](../../../packages/source/src/nodes.ts) | `getNodeSuperClass(node): AstNode \| undefined` | |
| [`getNodeTest`](../../../packages/source/src/nodes.ts) | `getNodeTest(node): AstNode \| undefined` | |
| [`getNodeTypeAnnotation`](../../../packages/source/src/nodes.ts) | `getNodeTypeAnnotation(node): AstNode \| undefined` | |
| [`getNodeTypeArguments`](../../../packages/source/src/nodes.ts) | `getNodeTypeArguments(node): readonly AstNode[]` | Return explicit generic type arguments on calls and type references. |
| [`getNodeTypeName`](../../../packages/source/src/nodes.ts) | `getNodeTypeName(node): AstNode \| undefined` | Return the authored name of a TypeScript type reference. |
| [`getNodeTypeParameterNames`](../../../packages/source/src/nodes.ts) | `getNodeTypeParameterNames(node): readonly string[]` | Return the names of explicitly declared TypeScript type parameters. |
| [`getNodeUnionTypes`](../../../packages/source/src/nodes.ts) | `getNodeUnionTypes(node): readonly AstNode[]` | Return only the immediate members of a TypeScript union. |
| [`getNodeValue`](../../../packages/source/src/nodes.ts) | `getNodeValue(node): unknown` | |
| [`getNodeValueNode`](../../../packages/source/src/nodes.ts) | `getNodeValueNode(node): AstNode \| undefined` | |
| [`getPropertyName`](../../../packages/source/src/literals.ts) | `getPropertyName(node): string \| null` | Read a property key or member access identifier. |
| [`getStringValue`](../../../packages/source/src/literals.ts) | `getStringValue(node): string \| null` | Extract the string value from a string literal node. |
| [`identifierName`](../../../packages/source/src/literals.ts) | `identifierName(node): string \| null` | |
| [`isArrayExpression`](../../../packages/source/src/nodes.ts) | `isArrayExpression(node): node is ArrayExpressionNode` | |
| [`isAssignmentPattern`](../../../packages/source/src/nodes.ts) | `isAssignmentPattern(node): node is AssignmentPatternNode` | |
| [`isAstNode`](../../../packages/source/src/nodes.ts) | `isAstNode(value): value is AstNode` | |
| [`isBinaryExpression`](../../../packages/source/src/nodes.ts) | `isBinaryExpression(node): node is BinaryExpressionNode` | |
| [`isBlockStatement`](../../../packages/source/src/nodes.ts) | `isBlockStatement(node): node is BlockStatementNode` | |
| [`isCallExpression`](../../../packages/source/src/nodes.ts) | `isCallExpression(node): node is CallExpressionNode` | |
| [`isClassMember`](../../../packages/source/src/nodes.ts) | `isClassMember(node): node is ClassMemberNode` | |
| [`isDeclarationWithId`](../../../packages/source/src/nodes.ts) | `isDeclarationWithId(node): node is DeclarationWithIdNode` | |
| [`isExportAllDeclaration`](../../../packages/source/src/nodes.ts) | `isExportAllDeclaration(node)` | |
| [`isExportDeclaration`](../../../packages/source/src/nodes.ts) | `isExportDeclaration(node): node is ExportDeclarationNode` | |
| [`isExportDefaultDeclaration`](../../../packages/source/src/nodes.ts) | `isExportDefaultDeclaration(node)` | |
| [`isExportNamedDeclaration`](../../../packages/source/src/nodes.ts) | `isExportNamedDeclaration(node)` | |
| [`isExportSpecifier`](../../../packages/source/src/nodes.ts) | `isExportSpecifier(node): node is ExportSpecifierNode` | |
| [`isExpressionStatement`](../../../packages/source/src/nodes.ts) | `isExpressionStatement(node): node is ExpressionStatementNode` | |
| [`isFrameworkNamespaceSource`](../../../packages/source/src/trails.ts) | `isFrameworkNamespaceSource(value): boolean` | |
| [`isFunctionLike`](../../../packages/source/src/nodes.ts) | `isFunctionLike(node): node is FunctionLikeNode` | |
| [`isIdentifier`](../../../packages/source/src/nodes.ts) | `isIdentifier(node): node is IdentifierNode` | |
| [`isImplementationCall`](../../../packages/source/src/trails.ts) | `isImplementationCall(node): boolean` | Recognize direct `.implementation(...)` member calls in source code. |
| [`isImportDeclaration`](../../../packages/source/src/nodes.ts) | `isImportDeclaration(node): node is ImportDeclarationNode` | |
| [`isImportSpecifier`](../../../packages/source/src/nodes.ts) | `isImportSpecifier(node): node is ImportSpecifierNode` | |
| [`isMemberAccessNonComputed`](../../../packages/source/src/scopes.ts) | `isMemberAccessNonComputed(node): boolean` | Return `true` when `node` is a non-computed member access (`a.b` / `a?.b`) and `false` for anything else, including computed access (`a[b]`) or non-member nodes. |
| [`isMemberExpression`](../../../packages/source/src/nodes.ts) | `isMemberExpression(node): node is MemberExpressionNode` | |
| [`isObjectExpression`](../../../packages/source/src/nodes.ts) | `isObjectExpression(node): node is ObjectExpressionNode` | |
| [`isProgram`](../../../packages/source/src/nodes.ts) | `isProgram(node): node is ProgramNode` | |
| [`isProperty`](../../../packages/source/src/nodes.ts) | `isProperty(node): node is PropertyNode` | |
| [`isRestElement`](../../../packages/source/src/nodes.ts) | `isRestElement(node): node is RestElementNode` | |
| [`isReturnStatement`](../../../packages/source/src/nodes.ts) | `isReturnStatement(node): node is ReturnStatementNode` | |
| [`isScopeFrameNode`](../../../packages/source/src/scopes.ts) | `isScopeFrameNode(node): boolean` | |
| [`isShadowed`](../../../packages/source/src/scopes.ts) | `isShadowed(receiverName, scopeStack): boolean` | |
| [`isStringLiteral`](../../../packages/source/src/literals.ts) | `isStringLiteral(node): node is StringLiteralNode` | Check if a node is a string literal. |
| [`isUnaryExpression`](../../../packages/source/src/nodes.ts) | `isUnaryExpression(node): node is UnaryExpressionNode` | |
| [`isVariableDeclaration`](../../../packages/source/src/nodes.ts) | `isVariableDeclaration(node): node is VariableDeclarationNode` | |
| [`isVariableDeclarator`](../../../packages/source/src/nodes.ts) | `isVariableDeclarator(node): node is VariableDeclaratorNode` | |
| [`offsetToLine`](../../../packages/source/src/locations.ts) | `offsetToLine(sourceCode, offset): number` | Find the byte offset's line number (1-based) in source code. |
| [`offsetToLineColumn`](../../../packages/source/src/locations.ts) | `offsetToLineColumn(sourceCode, offset): SourceLocation` | Find the byte offset's line and column (1-based) in source code. |
| [`parse`](../../../packages/source/src/parse.ts) | `parse(filePath, sourceCode): AstNode \| null` | Parse TypeScript source into an AST. |
| [`parseWithDiagnostics`](../../../packages/source/src/parse.ts) | `parseWithDiagnostics(filePath, sourceCode): AstParseResult` | Parse TypeScript source and surface parser diagnostics. |
| [`propertyKeyName`](../../../packages/source/src/literals.ts) | `propertyKeyName(prop): string \| null` | |
| [`staticPropertyKeyName`](../../../packages/source/src/literals.ts) | `staticPropertyKeyName(key): string \| null` | |
| [`validateSourceEdits`](../../../packages/source/src/edits.ts) | `validateSourceEdits(edits, sourceLength?): readonly SourceEdit[]` | |
| [`walk`](../../../packages/source/src/walk.ts) | `walk(node, visit): void` | Walk an AST node tree, calling `visit` on every node. |
| [`walkChildren`](../../../packages/source/src/walk.ts) | `walkChildren(node, visit, recurse): void` | |
| [`walkScope`](../../../packages/source/src/scopes.ts) | `walkScope(node, visit): void` | Walk an AST node tree without descending into nested function scopes. |
| [`walkWithOxcFacade`](../../../packages/source/src/walk.ts) | `walkWithOxcFacade(node, enter, scopeTracker?): void` | |
| [`walkWithParents`](../../../packages/source/src/walk.ts) | `walkWithParents(node, visit): void` | Walk an AST node tree with parent, key, and index context for each visited node. |
| [`walkWithScopeContext`](../../../packages/source/src/scopes.ts) | `walkWithScopeContext(node, visit): void` | |
| [`walkWithScopes`](../../../packages/source/src/scopes.ts) | `walkWithScopes(node, visit, options?): void` | Walk an AST subtree while threading lexical scope bindings through each visit. |

### `@ontrails/source` values

| Name | Kind | Description |
| --- | --- | --- |
| [`SCOPE_FRAME_COLLECTORS`](../../../packages/source/src/scopes.ts) | constant | |

### `@ontrails/source` types

| Name | Description |
| --- | --- |
| [`ArrayExpressionNode`](../../../packages/source/src/nodes.ts) | |
| [`AssignmentPatternNode`](../../../packages/source/src/nodes.ts) | |
| [`AstFieldView`](../../../packages/source/src/nodes.ts) | |
| [`AstNode`](../../../packages/source/src/nodes.ts) | The fields Trails reads from a parsed syntax node, whatever its type. |
| [`AstParentContext`](../../../packages/source/src/nodes.ts) | |
| [`AstParseDiagnostic`](../../../packages/source/src/nodes.ts) | |
| [`AstParseDiagnosticLabel`](../../../packages/source/src/nodes.ts) | |
| [`AstParseResult`](../../../packages/source/src/nodes.ts) | |
| [`AstScopeContext`](../../../packages/source/src/nodes.ts) | |
| [`AstScopeDeclaration`](../../../packages/source/src/nodes.ts) | |
| [`BinaryExpressionNode`](../../../packages/source/src/nodes.ts) | |
| [`BlockStatementNode`](../../../packages/source/src/nodes.ts) | |
| [`CallExpressionNode`](../../../packages/source/src/nodes.ts) | |
| [`ClassMemberNode`](../../../packages/source/src/nodes.ts) | |
| [`CollectSourceTreeOptions`](../../../packages/source/src/collection.ts) | Consumer policy for ordinary entries after Git boundaries are derived. |
| [`CollectedSourceFile`](../../../packages/source/src/collection.ts) | One collected file, with both absolute and root-relative identities. |
| [`CuratedAstNode`](../../../packages/source/src/nodes.ts) | |
| [`DeclarationWithIdNode`](../../../packages/source/src/nodes.ts) | |
| [`EntityDefinition`](../../../packages/source/src/trails.ts) | |
| [`ExportDeclarationNode`](../../../packages/source/src/nodes.ts) | |
| [`ExportSpecifierNode`](../../../packages/source/src/nodes.ts) | |
| [`ExpressionStatementNode`](../../../packages/source/src/nodes.ts) | |
| [`FindEntityDefinitionsOptions`](../../../packages/source/src/trails.ts) | |
| [`FrameworkNamespaceContext`](../../../packages/source/src/trails.ts) | Resolution context for namespaced framework-primitive calls. |
| [`FunctionLikeNode`](../../../packages/source/src/nodes.ts) | |
| [`IdentifierNode`](../../../packages/source/src/nodes.ts) | |
| [`ImportDeclarationNode`](../../../packages/source/src/nodes.ts) | |
| [`ImportSpecifierNode`](../../../packages/source/src/nodes.ts) | |
| [`MemberExpressionNode`](../../../packages/source/src/nodes.ts) | |
| [`ObjectExpressionNode`](../../../packages/source/src/nodes.ts) | |
| [`ProgramNode`](../../../packages/source/src/nodes.ts) | |
| [`PropertyNode`](../../../packages/source/src/nodes.ts) | |
| [`ResourceDefinition`](../../../packages/source/src/resources.ts) | |
| [`ResourceDependencyReference`](../../../packages/source/src/resources.ts) | |
| [`RestElementNode`](../../../packages/source/src/nodes.ts) | |
| [`ReturnStatementNode`](../../../packages/source/src/nodes.ts) | |
| [`ScopeAwareVisitor`](../../../packages/source/src/scopes.ts) | |
| [`ScopeWalkOptions`](../../../packages/source/src/scopes.ts) | |
| [`SkippedSourceEntry`](../../../packages/source/src/collection.ts) | One visible collection skip. |
| [`SourceCollectionBoundaryReason`](../../../packages/source/src/collection.ts) | Git-derived reasons a nested directory is outside the current observation tree. |
| [`SourceCollectionDecision`](../../../packages/source/src/collection.ts) | The action a source-collection policy chooses for one entry. |
| [`SourceCollectionEntry`](../../../packages/source/src/collection.ts) | A root-relative filesystem entry offered to a source-collection policy. |
| [`SourceCollectionEntryKind`](../../../packages/source/src/collection.ts) | Filesystem entry kinds exposed to a source-collection policy. |
| [`SourceComment`](../../../packages/source/src/nodes.ts) | Parser-native source comment span. |
| [`SourceEdit`](../../../packages/source/src/nodes.ts) | |
| [`SourceLocation`](../../../packages/source/src/nodes.ts) | |
| [`SourceTreeCollection`](../../../packages/source/src/collection.ts) | Deterministic result of observing one source tree. |
| [`StringLiteralMatch`](../../../packages/source/src/literals.ts) | |
| [`StringLiteralNode`](../../../packages/source/src/nodes.ts) | |
| [`TrailDefinition`](../../../packages/source/src/trails.ts) | |
| [`UnaryExpressionNode`](../../../packages/source/src/nodes.ts) | |
| [`VariableDeclarationNode`](../../../packages/source/src/nodes.ts) | |
| [`VariableDeclaratorNode`](../../../packages/source/src/nodes.ts) | |
| [`WalkFn`](../../../packages/source/src/walk.ts) | |
