<!-- GENERATED from each package's exports: in the Trails repository, run `bun run reference:sync`; check with `bun run reference:check`. -->

# `@ontrails/source` exports

Shared source-code parsing, walking, edits and Trails syntax helpers.

Every name the package exports, by import path. See the [API reference](../api-reference.md) for the other packages, and the [package source](../../../packages/source) for full types.

## `@ontrails/source`

### `@ontrails/source` functions

| Name | Call | Description |
| --- | --- | --- |
| [`applySourceEdits`](../../../packages/source/src/edits.ts) | `applySourceEdits(sourceCode, edits): string` | Return the source text with every edit applied. |
| [`buildFrameworkNamespaceContext`](../../../packages/source/src/trails.ts) | `buildFrameworkNamespaceContext(ast): FrameworkNamespaceContext` | Find a file's `@ontrails/` namespace imports and the calls made through them. |
| [`collectPatternBindingNames`](../../../packages/source/src/scopes.ts) | `collectPatternBindingNames(pattern): ReadonlySet<string>` | Collect identifier targets in a binding or assignment pattern. |
| [`collectScopeFrameBindings`](../../../packages/source/src/scopes.ts) | `collectScopeFrameBindings(node): ReadonlySet<string>` | Collect the identifier bindings introduced \*directly\* by a scope frame node. |
| [`collectSourceTree`](../../../packages/source/src/collection.ts) | `collectSourceTree(root, options?): SourceTreeCollection \| null` | Collect files from exactly one working tree, pruning nested Git observations. |
| [`createSourceEdit`](../../../packages/source/src/edits.ts) | `createSourceEdit(start, end, replacement): SourceEdit` | Build an edit that replaces the text from `start` up to `end`. |
| [`decodeSourceText`](../../../packages/source/src/text.ts) | `decodeSourceText(bytes): string \| null` | Decode source bytes as UTF-8, or return null when they are not valid UTF-8. |
| [`deriveConstString`](../../../packages/source/src/literals.ts) | `deriveConstString(name, sourceCode): string \| null` | Best-effort resolution of `const NAME = 'value'` declarations via regex. |
| [`extractBindingName`](../../../packages/source/src/literals.ts) | `extractBindingName(node): string \| null` | Return the name a variable or parameter binds, ignoring any default value. |
| [`extractEntityDefinition`](../../../packages/source/src/trails.ts) | `extractEntityDefinition(node, context?): Omit<EntityDefinition, 'bindingName'> \| null` | Read the name, shape, and options from an `entity()` call. |
| [`extractFirstStringArg`](../../../packages/source/src/literals.ts) | `extractFirstStringArg(node): string \| null` | Extract the first string argument from a CallExpression. |
| [`extractPlainTemplateLiteral`](../../../packages/source/src/literals.ts) | `extractPlainTemplateLiteral(node): string \| null` | Return the text of a backtick string that has no `${...}` parts, or null. |
| [`extractResourceDefinition`](../../../packages/source/src/resources.ts) | `extractResourceDefinition(node, context?): Omit<ResourceDefinition, 'bindingName'> \| null` | Extract a single `resource('id', { ... })` or namespaced `core.resource(...)` definition from a `CallExpression` node. |
| [`extractStringLiteral`](../../../packages/source/src/literals.ts) | `extractStringLiteral(node): string \| null` | Extract a string literal value, or null when the node is not a string. |
| [`extractStringOrTemplateLiteral`](../../../packages/source/src/literals.ts) | `extractStringOrTemplateLiteral(node): string \| null` | Extract a string value from either a string literal or a plain template literal (no `${...}` expressions). |
| [`extractTrailDefinition`](../../../packages/source/src/trails.ts) | `extractTrailDefinition(node, context?): TrailDefinition \| null` | Read the ID, kind, and config from a `trail()` or `signal()` call. |
| [`findConfigProperty`](../../../packages/source/src/literals.ts) | `findConfigProperty(config, propertyName): AstNode \| null` | Find a Property node by key name inside an ObjectExpression config. |
| [`findEntityDefinitions`](../../../packages/source/src/trails.ts) | `findEntityDefinitions(ast, context?, options?): EntityDefinition[]` | Return every `entity('name', ...)` definition reachable from the AST, in source order, deduplicated by call-expression start offset. |
| [`findImplementationBodies`](../../../packages/source/src/trails.ts) | `findImplementationBodies(node, program?): AstNode[]` | Find the functions that `implementation:` properties name or contain. |
| [`findResourceDefinitions`](../../../packages/source/src/resources.ts) | `findResourceDefinitions(ast, context?): readonly ResourceDefinition[]` | Find every `resource('id', { ... })` definition in an AST in source order, resolving same-file dependency binding references through lexical scope. |
| [`findStringLiterals`](../../../packages/source/src/literals.ts) | `findStringLiterals(ast, predicate?): StringLiteralMatch[]` | Find every string literal under a node, optionally filtered by a predicate. |
| [`findTrailDefinitions`](../../../packages/source/src/trails.ts) | `findTrailDefinitions(ast): TrailDefinition[]` | Find every `trail()` and `signal()` call with a readable ID in a file. |
| [`findTrailDefinitionsWithForks`](../../../packages/source/src/trails.ts) | `findTrailDefinitionsWithForks(ast): TrailDefinition[]` | Find every trail and signal in a file, each followed by its fork versions. |
| [`findTrailForks`](../../../packages/source/src/trails.ts) | `findTrailForks(trail): TrailDefinition[]` | Find the fork versions of a trail: the inline `versions` entries that keep their own `implementation`. |
| [`forEachAstChild`](../../../packages/source/src/scopes.ts) | `forEachAstChild(node, visit): void` | Call `visit` on each direct child of a node, without going deeper. |
| [`getImportSourceValue`](../../../packages/source/src/trails.ts) | `getImportSourceValue(node): unknown` | Read the module specifier of an import node, or `undefined` without one. |
| [`getNodeAlternate`](../../../packages/source/src/nodes.ts) | `getNodeAlternate(node): AstNode \| undefined` | Return the `else` branch of an `if` or conditional expression. |
| [`getNodeArgument`](../../../packages/source/src/nodes.ts) | `getNodeArgument(node): AstNode \| undefined` | Return the operand of a node such as `return`, `await`, a spread, or `!`. |
| [`getNodeArguments`](../../../packages/source/src/nodes.ts) | `getNodeArguments(node): readonly AstNode[]` | Return the arguments of a call or `new` expression, or an empty list. |
| [`getNodeBody`](../../../packages/source/src/nodes.ts) | `getNodeBody(node): AstNode \| readonly AstNode[] \| undefined` | Return the body of a node, as either one node or a list of statements. |
| [`getNodeBodyNode`](../../../packages/source/src/nodes.ts) | `getNodeBodyNode(node): AstNode \| undefined` | Return the body of a node when it is a single node, such as a function's block. |
| [`getNodeBodyStatements`](../../../packages/source/src/nodes.ts) | `getNodeBodyStatements(node): readonly AstNode[]` | Return the entries listed directly in a file, block, or class body. |
| [`getNodeCallee`](../../../packages/source/src/nodes.ts) | `getNodeCallee(node): AstNode \| undefined` | Return the expression being called by a call or `new` expression. |
| [`getNodeCases`](../../../packages/source/src/nodes.ts) | `getNodeCases(node): readonly AstNode[]` | Return the cases of a `switch` statement, or an empty list. |
| [`getNodeComputed`](../../../packages/source/src/nodes.ts) | `getNodeComputed(node): boolean \| undefined` | Return whether a property or member access uses a bracketed `[key]`. |
| [`getNodeConsequent`](../../../packages/source/src/nodes.ts) | `getNodeConsequent(node): AstNode \| undefined` | Return the branch taken when an `if` or conditional expression is true. |
| [`getNodeDeclaration`](../../../packages/source/src/nodes.ts) | `getNodeDeclaration(node): AstNode \| undefined` | Return the declaration or value wrapped by an `export` statement. |
| [`getNodeDeclarations`](../../../packages/source/src/nodes.ts) | `getNodeDeclarations(node): readonly AstNode[]` | Return the variables declared by a `const`, `let`, or `var` statement. |
| [`getNodeDiscriminant`](../../../packages/source/src/nodes.ts) | `getNodeDiscriminant(node): AstNode \| undefined` | Return the expression that a `switch` statement tests. |
| [`getNodeElements`](../../../packages/source/src/nodes.ts) | `getNodeElements(node): readonly (AstNode \| null)[]` | Return the elements of an array literal or pattern, or an empty list. |
| [`getNodeExportKind`](../../../packages/source/src/nodes.ts) | `getNodeExportKind(node): string \| undefined` | Return whether an export is a `value` or a `type` export. |
| [`getNodeExported`](../../../packages/source/src/nodes.ts) | `getNodeExported(node): AstNode \| undefined` | Return the public name of an export specifier or `export * as name`. |
| [`getNodeExpression`](../../../packages/source/src/nodes.ts) | `getNodeExpression(node): AstNode \| undefined` | Return the inner expression of a statement, parenthesized group, optional chain, or type cast. |
| [`getNodeId`](../../../packages/source/src/nodes.ts) | `getNodeId(node): AstNode \| undefined` | Return the name or pattern that a declaration binds. |
| [`getNodeImportKind`](../../../packages/source/src/nodes.ts) | `getNodeImportKind(node): string \| undefined` | Return whether an import is a `value` or a `type` import. |
| [`getNodeImported`](../../../packages/source/src/nodes.ts) | `getNodeImported(node): AstNode \| undefined` | Return the name a named import has in the module it comes from. |
| [`getNodeInit`](../../../packages/source/src/nodes.ts) | `getNodeInit(node): AstNode \| undefined` | Return the initial value of a variable, or the initializer of a `for` loop. |
| [`getNodeIntersectionTypes`](../../../packages/source/src/nodes.ts) | `getNodeIntersectionTypes(node): readonly AstNode[]` | Return only the immediate members of a TypeScript intersection. |
| [`getNodeKey`](../../../packages/source/src/nodes.ts) | `getNodeKey(node): AstNode \| undefined` | Return the key of an object property or class member. |
| [`getNodeKind`](../../../packages/source/src/nodes.ts) | `getNodeKind(node): string \| undefined` | Return the keyword or role of a node, such as `const`, `get`, or `constructor`. |
| [`getNodeLeft`](../../../packages/source/src/nodes.ts) | `getNodeLeft(node): AstNode \| undefined` | Return the left side of a binary expression, assignment, or default value. |
| [`getNodeLocal`](../../../packages/source/src/nodes.ts) | `getNodeLocal(node): AstNode \| undefined` | Return the name an import or export specifier uses inside the file. |
| [`getNodeName`](../../../packages/source/src/nodes.ts) | `getNodeName(node): string \| undefined` | Return the text of an identifier. |
| [`getNodeObject`](../../../packages/source/src/nodes.ts) | `getNodeObject(node): AstNode \| undefined` | Return the object whose property is accessed, such as `a` in `a.b`. |
| [`getNodeOperator`](../../../packages/source/src/nodes.ts) | `getNodeOperator(node): string \| undefined` | Return the operator of an expression, such as `+`, `&&`, `=`, or `!`. |
| [`getNodeOptional`](../../../packages/source/src/nodes.ts) | `getNodeOptional(node): boolean` | Whether a call or member access uses optional chaining. |
| [`getNodeParam`](../../../packages/source/src/nodes.ts) | `getNodeParam(node): AstNode \| undefined` | Return the error binding of a `catch` clause. |
| [`getNodeParams`](../../../packages/source/src/nodes.ts) | `getNodeParams(node): readonly AstNode[]` | Return the parameters of a function or arrow function, or an empty list. |
| [`getNodeProperties`](../../../packages/source/src/nodes.ts) | `getNodeProperties(node): readonly AstNode[]` | Return the properties of an object literal or pattern, or an empty list. |
| [`getNodeProperty`](../../../packages/source/src/nodes.ts) | `getNodeProperty(node): AstNode \| undefined` | Return the property being accessed, such as `b` in `a.b`. |
| [`getNodeQualifier`](../../../packages/source/src/nodes.ts) | `getNodeQualifier(node): AstNode \| undefined` | Return the exported type selected by an inline TypeScript import. |
| [`getNodeReturnType`](../../../packages/source/src/nodes.ts) | `getNodeReturnType(node): AstNode \| undefined` | Return the declared return type of a function. |
| [`getNodeRight`](../../../packages/source/src/nodes.ts) | `getNodeRight(node): AstNode \| undefined` | Return the right side of a binary expression, assignment, or default value. |
| [`getNodeSource`](../../../packages/source/src/nodes.ts) | `getNodeSource(node): AstNode \| undefined` | Return the module path literal of an `import` or `export ... from` statement. |
| [`getNodeSpecifiers`](../../../packages/source/src/nodes.ts) | `getNodeSpecifiers(node): readonly AstNode[]` | Return the names listed in an import or export statement, or an empty list. |
| [`getNodeStatic`](../../../packages/source/src/nodes.ts) | `getNodeStatic(node): boolean` | Whether a class member belongs to the class rather than its instances. |
| [`getNodeSuperClass`](../../../packages/source/src/nodes.ts) | `getNodeSuperClass(node): AstNode \| undefined` | Return the expression a class extends. |
| [`getNodeTest`](../../../packages/source/src/nodes.ts) | `getNodeTest(node): AstNode \| undefined` | Return the condition of an `if`, loop, or conditional, or a `case` value. |
| [`getNodeTypeAnnotation`](../../../packages/source/src/nodes.ts) | `getNodeTypeAnnotation(node): AstNode \| undefined` | Return the type annotation of a binding, or the type inside an annotation. |
| [`getNodeTypeArguments`](../../../packages/source/src/nodes.ts) | `getNodeTypeArguments(node): readonly AstNode[]` | Return explicit generic type arguments on calls and type references. |
| [`getNodeTypeName`](../../../packages/source/src/nodes.ts) | `getNodeTypeName(node): AstNode \| undefined` | Return the authored name of a TypeScript type reference. |
| [`getNodeTypeParameterNames`](../../../packages/source/src/nodes.ts) | `getNodeTypeParameterNames(node): readonly string[]` | Return the names of explicitly declared TypeScript type parameters. |
| [`getNodeUnionTypes`](../../../packages/source/src/nodes.ts) | `getNodeUnionTypes(node): readonly AstNode[]` | Return only the immediate members of a TypeScript union. |
| [`getNodeValue`](../../../packages/source/src/nodes.ts) | `getNodeValue(node): unknown` | Return the value of a literal, or the value node of a property. |
| [`getNodeValueNode`](../../../packages/source/src/nodes.ts) | `getNodeValueNode(node): AstNode \| undefined` | Return the value of a property or class member when it is a syntax node. |
| [`getPropertyName`](../../../packages/source/src/literals.ts) | `getPropertyName(node): string \| null` | Read a property key or member access identifier. |
| [`getStringValue`](../../../packages/source/src/literals.ts) | `getStringValue(node): string \| null` | Extract the string value from a string literal node. |
| [`identifierName`](../../../packages/source/src/literals.ts) | `identifierName(node): string \| null` | Return the name of an identifier node, or null for any other node. |
| [`isArrayExpression`](../../../packages/source/src/nodes.ts) | `isArrayExpression(node): node is ArrayExpressionNode` | Check if a node is an array literal. |
| [`isAssignmentPattern`](../../../packages/source/src/nodes.ts) | `isAssignmentPattern(node): node is AssignmentPatternNode` | Check if a node is a parameter or destructured binding with a default value. |
| [`isAstNode`](../../../packages/source/src/nodes.ts) | `isAstNode(value): value is AstNode` | Check if a value is a syntax node, meaning an object with a `type`. |
| [`isBinaryExpression`](../../../packages/source/src/nodes.ts) | `isBinaryExpression(node): node is BinaryExpressionNode` | Check if a node is a binary, logical, assignment, or conditional expression. |
| [`isBlockStatement`](../../../packages/source/src/nodes.ts) | `isBlockStatement(node): node is BlockStatementNode` | Check if a node is a `{ ... }` block or a class `static` block. |
| [`isCallExpression`](../../../packages/source/src/nodes.ts) | `isCallExpression(node): node is CallExpressionNode` | Check if a node is a function call or a `new` expression. |
| [`isClassMember`](../../../packages/source/src/nodes.ts) | `isClassMember(node): node is ClassMemberNode` | Check if a node is a class method, getter, setter, constructor, or property. |
| [`isDeclarationWithId`](../../../packages/source/src/nodes.ts) | `isDeclarationWithId(node): node is DeclarationWithIdNode` | Check if a node declares a class, function, interface, enum, or type alias. |
| [`isExportAllDeclaration`](../../../packages/source/src/nodes.ts) | `isExportAllDeclaration(node)` | Check if a node is an `export * from` statement. |
| [`isExportDeclaration`](../../../packages/source/src/nodes.ts) | `isExportDeclaration(node): node is ExportDeclarationNode` | Check if a node is a named, default, or `export *` statement. |
| [`isExportDefaultDeclaration`](../../../packages/source/src/nodes.ts) | `isExportDefaultDeclaration(node)` | Check if a node is an `export default` statement. |
| [`isExportNamedDeclaration`](../../../packages/source/src/nodes.ts) | `isExportNamedDeclaration(node)` | Check if a node is a named export, such as `export const` or `export { a }`. |
| [`isExportSpecifier`](../../../packages/source/src/nodes.ts) | `isExportSpecifier(node): node is ExportSpecifierNode` | Check if a node is one name in an `export { ... }` list. |
| [`isExpressionStatement`](../../../packages/source/src/nodes.ts) | `isExpressionStatement(node): node is ExpressionStatementNode` | Check if a node is an expression used as a statement. |
| [`isFrameworkNamespaceSource`](../../../packages/source/src/trails.ts) | `isFrameworkNamespaceSource(value): boolean` | Check if an import path belongs to an `@ontrails/` package. |
| [`isFunctionLike`](../../../packages/source/src/nodes.ts) | `isFunctionLike(node): node is FunctionLikeNode` | Check if a node is a function declaration, function expression, or arrow function. |
| [`isIdentifier`](../../../packages/source/src/nodes.ts) | `isIdentifier(node): node is IdentifierNode` | Check if a node is an identifier. |
| [`isImplementationCall`](../../../packages/source/src/trails.ts) | `isImplementationCall(node): boolean` | Recognize direct `.implementation(...)` member calls in source code. |
| [`isImportDeclaration`](../../../packages/source/src/nodes.ts) | `isImportDeclaration(node): node is ImportDeclarationNode` | Check if a node is an `import` statement. |
| [`isImportSpecifier`](../../../packages/source/src/nodes.ts) | `isImportSpecifier(node): node is ImportSpecifierNode` | Check if a node is a default, namespace, or named import binding. |
| [`isMemberAccessNonComputed`](../../../packages/source/src/scopes.ts) | `isMemberAccessNonComputed(node): boolean` | Return `true` when `node` is a non-computed member access (`a.b` / `a?.b`) and `false` for anything else, including computed access (`a[b]`) or non-member nodes. |
| [`isMemberExpression`](../../../packages/source/src/nodes.ts) | `isMemberExpression(node): node is MemberExpressionNode` | Check if a node is a property access, such as `a.b` or `a[b]`. |
| [`isObjectExpression`](../../../packages/source/src/nodes.ts) | `isObjectExpression(node): node is ObjectExpressionNode` | Check if a node is an object literal or an object destructuring pattern. |
| [`isProgram`](../../../packages/source/src/nodes.ts) | `isProgram(node): node is ProgramNode` | Check if a node is the root of a parsed file. |
| [`isProperty`](../../../packages/source/src/nodes.ts) | `isProperty(node): node is PropertyNode` | Check if a node is a property in an object literal or destructuring pattern. |
| [`isRestElement`](../../../packages/source/src/nodes.ts) | `isRestElement(node): node is RestElementNode` | Check if a node is a `...rest` parameter or destructuring target. |
| [`isReturnStatement`](../../../packages/source/src/nodes.ts) | `isReturnStatement(node): node is ReturnStatementNode` | Check if a node is a `return` statement. |
| [`isScopeFrameNode`](../../../packages/source/src/scopes.ts) | `isScopeFrameNode(node): boolean` | Check if a node opens a scope, such as a file, function, block, or `for` loop. |
| [`isShadowed`](../../../packages/source/src/scopes.ts) | `isShadowed(receiverName, scopeStack): boolean` | Check if a scope inside the outermost one declares the given name. |
| [`isStringLiteral`](../../../packages/source/src/literals.ts) | `isStringLiteral(node): node is StringLiteralNode` | Check if a node is a string literal. |
| [`isUnaryExpression`](../../../packages/source/src/nodes.ts) | `isUnaryExpression(node): node is UnaryExpressionNode` | Check if a node is an `await`, optional chain, or prefix operator expression. |
| [`isVariableDeclaration`](../../../packages/source/src/nodes.ts) | `isVariableDeclaration(node): node is VariableDeclarationNode` | Check if a node is a `const`, `let`, or `var` statement. |
| [`isVariableDeclarator`](../../../packages/source/src/nodes.ts) | `isVariableDeclarator(node): node is VariableDeclaratorNode` | Check if a node is one variable within a declaration statement. |
| [`offsetToLine`](../../../packages/source/src/locations.ts) | `offsetToLine(sourceCode, offset): number` | Find the 1-based line number of a string offset in source code. |
| [`offsetToLineColumn`](../../../packages/source/src/locations.ts) | `offsetToLineColumn(sourceCode, offset): SourceLocation` | Find the 1-based line and column of a string offset in source code. |
| [`parse`](../../../packages/source/src/parse.ts) | `parse(filePath, sourceCode): AstNode \| null` | Parse TypeScript source into an AST. |
| [`parseWithDiagnostics`](../../../packages/source/src/parse.ts) | `parseWithDiagnostics(filePath, sourceCode): AstParseResult` | Parse TypeScript source and surface parser diagnostics. |
| [`propertyKeyName`](../../../packages/source/src/literals.ts) | `propertyKeyName(prop): string \| null` | Return the name of an object property, or null when it is computed. |
| [`staticPropertyKeyName`](../../../packages/source/src/literals.ts) | `staticPropertyKeyName(key): string \| null` | Return the property name written by an identifier, string, or number key. |
| [`validateSourceEdits`](../../../packages/source/src/edits.ts) | `validateSourceEdits(edits, sourceLength?): readonly SourceEdit[]` | Check that edits have valid, non-overlapping ranges and return them in source order. |
| [`walk`](../../../packages/source/src/walk.ts) | `walk(node, visit): void` | Walk an AST node tree, calling `visit` on every node. |
| [`walkChildren`](../../../packages/source/src/walk.ts) | `walkChildren(node, visit, recurse): void` | Pass each child value of a node to `recurse`, for walkers that decide how to go deeper themselves. |
| [`walkScope`](../../../packages/source/src/scopes.ts) | `walkScope(node, visit): void` | Walk an AST node tree without descending into nested function scopes. |
| [`walkWithOxcFacade`](../../../packages/source/src/walk.ts) | `walkWithOxcFacade(node, enter, scopeTracker?): void` | Walk a tree with parent context and an optional `oxc-walker` scope tracker. |
| [`walkWithParents`](../../../packages/source/src/walk.ts) | `walkWithParents(node, visit): void` | Walk an AST node tree with parent, key, and index context for each visited node. |
| [`walkWithScopeContext`](../../../packages/source/src/scopes.ts) | `walkWithScopeContext(node, visit): void` | Visit every node with its parent position and lookups for the names in scope. |
| [`walkWithScopes`](../../../packages/source/src/scopes.ts) | `walkWithScopes(node, visit, options?): void` | Walk an AST subtree while threading lexical scope bindings through each visit. |

### `@ontrails/source` values

| Name | Kind | Description |
| --- | --- | --- |
| [`SCOPE_FRAME_COLLECTORS`](../../../packages/source/src/scopes.ts) | constant | For each node type that opens a scope, the function that collects the names that scope binds. |

### `@ontrails/source` types

| Name | Description |
| --- | --- |
| [`ArrayExpressionNode`](../../../packages/source/src/nodes.ts) | An array literal and its elements in source order. |
| [`AssignmentPatternNode`](../../../packages/source/src/nodes.ts) | A parameter or destructured binding with a default value. |
| [`AstFieldView`](../../../packages/source/src/nodes.ts) | The child fields that syntax nodes can carry, all optional, so a rule can read one without a cast. |
| [`AstNode`](../../../packages/source/src/nodes.ts) | The fields Trails reads from a parsed syntax node, whatever its type. |
| [`AstParentContext`](../../../packages/source/src/nodes.ts) | Where a visited node sits in its parent: the parent, field, and list index. |
| [`AstParseDiagnostic`](../../../packages/source/src/nodes.ts) | A problem the parser reported, with its message, severity, and source ranges. |
| [`AstParseDiagnosticLabel`](../../../packages/source/src/nodes.ts) | A source range that a parse diagnostic points at, with an optional note. |
| [`AstParseResult`](../../../packages/source/src/nodes.ts) | The syntax tree, comments, and diagnostics from parsing one file. |
| [`AstScopeContext`](../../../packages/source/src/nodes.ts) | A visited node's position in its parent, plus lookups for the names in scope there. |
| [`AstScopeDeclaration`](../../../packages/source/src/nodes.ts) | Where a name is declared, and what kind of declaration it is. |
| [`BinaryExpressionNode`](../../../packages/source/src/nodes.ts) | A binary, logical, assignment, or conditional (`a ? b : c`) expression. |
| [`BlockStatementNode`](../../../packages/source/src/nodes.ts) | A `{ ... }` block of statements, or a class `static` block. |
| [`CallExpressionNode`](../../../packages/source/src/nodes.ts) | A function call or a `new` expression. |
| [`ClassMemberNode`](../../../packages/source/src/nodes.ts) | A method, getter, setter, constructor, or property in a class body. |
| [`CollectSourceTreeOptions`](../../../packages/source/src/collection.ts) | Consumer policy for ordinary entries after Git boundaries are derived. |
| [`CollectedSourceFile`](../../../packages/source/src/collection.ts) | One collected file, with both absolute and root-relative identities. |
| [`CuratedAstNode`](../../../packages/source/src/nodes.ts) | Any syntax node shape that this package has a type guard for. |
| [`DeclarationWithIdNode`](../../../packages/source/src/nodes.ts) | A class, function, interface, enum, or type alias declaration. |
| [`EntityDefinition`](../../../packages/source/src/trails.ts) | An `entity()` call found in source, with its name, shape, and options. |
| [`ExportDeclarationNode`](../../../packages/source/src/nodes.ts) | A named, default, or `export *` statement. |
| [`ExportSpecifierNode`](../../../packages/source/src/nodes.ts) | One name in an `export { ... }` list, with its local and exported names. |
| [`ExpressionStatementNode`](../../../packages/source/src/nodes.ts) | An expression used as a statement, such as a bare function call. |
| [`FindEntityDefinitionsOptions`](../../../packages/source/src/trails.ts) | Options for `findEntityDefinitions`: whether to skip nested entity calls. |
| [`FrameworkNamespaceContext`](../../../packages/source/src/trails.ts) | Resolution context for namespaced framework-primitive calls. |
| [`FunctionLikeNode`](../../../packages/source/src/nodes.ts) | A function declaration, function expression, or arrow function. |
| [`IdentifierNode`](../../../packages/source/src/nodes.ts) | A name in source, such as a variable, parameter, or property name. |
| [`ImportDeclarationNode`](../../../packages/source/src/nodes.ts) | An `import` statement, with its source module and imported names. |
| [`ImportSpecifierNode`](../../../packages/source/src/nodes.ts) | One default, namespace, or named binding in an `import` statement. |
| [`MemberExpressionNode`](../../../packages/source/src/nodes.ts) | A property access, such as `a.b` or `a[b]`. |
| [`ObjectExpressionNode`](../../../packages/source/src/nodes.ts) | An object literal or an object destructuring pattern. |
| [`ProgramNode`](../../../packages/source/src/nodes.ts) | The root node of a parsed file, holding its top-level statements. |
| [`PropertyNode`](../../../packages/source/src/nodes.ts) | One key and value in an object literal or destructuring pattern. |
| [`ResourceDefinition`](../../../packages/source/src/resources.ts) | A `resource()` call found in source, with its ID, spec, and declared resources. |
| [`ResourceDependencyReference`](../../../packages/source/src/resources.ts) | One entry in the `resources` a resource definition declares. |
| [`RestElementNode`](../../../packages/source/src/nodes.ts) | A `...rest` target in a parameter list or destructuring pattern. |
| [`ReturnStatementNode`](../../../packages/source/src/nodes.ts) | A `return` statement, with the returned expression when there is one. |
| [`ScopeAwareVisitor`](../../../packages/source/src/scopes.ts) | Callback for `walkWithScopes`, given a node and the names bound in each scope. |
| [`ScopeWalkOptions`](../../../packages/source/src/scopes.ts) | Options for `walkWithScopes`: outer scopes to start with and where to stop. |
| [`SkippedSourceEntry`](../../../packages/source/src/collection.ts) | One visible collection skip. |
| [`SourceCollectionBoundaryReason`](../../../packages/source/src/collection.ts) | Git-derived reasons a nested directory is outside the current observation tree. |
| [`SourceCollectionDecision`](../../../packages/source/src/collection.ts) | The action a source-collection policy chooses for one entry. |
| [`SourceCollectionEntry`](../../../packages/source/src/collection.ts) | A root-relative filesystem entry offered to a source-collection policy. |
| [`SourceCollectionEntryKind`](../../../packages/source/src/collection.ts) | Filesystem entry kinds exposed to a source-collection policy. |
| [`SourceComment`](../../../packages/source/src/nodes.ts) | Parser-native source comment span. |
| [`SourceEdit`](../../../packages/source/src/nodes.ts) | A replacement for one range of source text. |
| [`SourceLocation`](../../../packages/source/src/nodes.ts) | A position in source text, as a line and column. |
| [`SourceTreeCollection`](../../../packages/source/src/collection.ts) | Deterministic result of observing one source tree. |
| [`StringLiteralMatch`](../../../packages/source/src/literals.ts) | A string literal found in source, with its value and position. |
| [`StringLiteralNode`](../../../packages/source/src/nodes.ts) | A string literal node, as matched by `isStringLiteral`. |
| [`TrailDefinition`](../../../packages/source/src/trails.ts) | A `trail()` or `signal()` call found in source, with its ID and config. |
| [`UnaryExpressionNode`](../../../packages/source/src/nodes.ts) | An `await`, an optional chain, or a prefix operator such as `!` or `typeof`. |
| [`VariableDeclarationNode`](../../../packages/source/src/nodes.ts) | A `const`, `let`, or `var` statement and the variables it declares. |
| [`VariableDeclaratorNode`](../../../packages/source/src/nodes.ts) | One variable in a declaration, with its binding and initial value. |
| [`WalkFn`](../../../packages/source/src/walk.ts) | A function that walks a syntax tree and calls `visit` on the nodes it reaches. |
