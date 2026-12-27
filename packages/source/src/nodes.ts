/** Shared curated AST node types, guards, and field accessors. */

/** The fields Trails reads from a parsed syntax node, whatever its type. */
export interface AstNode {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly parent?: AstNode | null;
  readonly key?: unknown;
  readonly value?: unknown;
  readonly body?: AstNode | readonly AstNode[];
  readonly [key: string]: unknown;
}

/** The root node of a parsed file, holding its top-level statements. */
export interface ProgramNode extends AstNode {
  readonly type: 'Program';
  readonly body?: readonly AstNode[];
}

/** A name in source, such as a variable, parameter, or property name. */
export interface IdentifierNode extends AstNode {
  readonly type: 'Identifier';
  readonly name?: string;
}

/** A string literal node, as matched by `isStringLiteral`. */
export interface StringLiteralNode extends AstNode {
  readonly type: 'Literal' | 'StringLiteral';
  readonly value?: unknown;
}

/** A function call or a `new` expression. */
export interface CallExpressionNode extends AstNode {
  readonly type: 'CallExpression' | 'NewExpression';
  readonly arguments?: readonly AstNode[];
  readonly callee?: AstNode;
}

/** A property access, such as `a.b` or `a[b]`. */
export interface MemberExpressionNode extends AstNode {
  readonly type: 'MemberExpression' | 'StaticMemberExpression';
  readonly computed?: boolean;
  readonly object?: AstNode;
  readonly property?: AstNode;
  readonly qualifier?: AstNode;
}

/** An `import` statement, with its source module and imported names. */
export interface ImportDeclarationNode extends AstNode {
  readonly importKind?: string;
  readonly type: 'ImportDeclaration';
  readonly source?: AstNode;
  readonly specifiers?: readonly AstNode[];
}

/** One default, namespace, or named binding in an `import` statement. */
export interface ImportSpecifierNode extends AstNode {
  readonly importKind?: string;
  readonly type:
    | 'ImportDefaultSpecifier'
    | 'ImportNamespaceSpecifier'
    | 'ImportSpecifier';
  readonly imported?: AstNode;
  readonly local?: AstNode;
}

/** A named, default, or `export *` statement. */
export interface ExportDeclarationNode extends AstNode {
  readonly type:
    | 'ExportAllDeclaration'
    | 'ExportDefaultDeclaration'
    | 'ExportNamedDeclaration';
  readonly declaration?: AstNode;
  readonly source?: AstNode;
  readonly specifiers?: readonly AstNode[];
}

/** One name in an `export { ... }` list, with its local and exported names. */
export interface ExportSpecifierNode extends AstNode {
  readonly type: 'ExportSpecifier';
  readonly exportKind?: string;
  readonly exported?: AstNode;
  readonly local?: AstNode;
}

/** A `const`, `let`, or `var` statement and the variables it declares. */
export interface VariableDeclarationNode extends AstNode {
  readonly type: 'VariableDeclaration';
  readonly declarations?: readonly AstNode[];
  readonly kind?: string;
}

/** One variable in a declaration, with its binding and initial value. */
export interface VariableDeclaratorNode extends AstNode {
  readonly type: 'VariableDeclarator';
  readonly id?: AstNode;
  readonly init?: AstNode;
}

/** A class, function, interface, enum, or type alias declaration. */
export interface DeclarationWithIdNode extends AstNode {
  readonly type:
    | 'ClassDeclaration'
    | 'EnumDeclaration'
    | 'FunctionDeclaration'
    | 'InterfaceDeclaration'
    | 'TSInterfaceDeclaration'
    | 'TSEnumDeclaration'
    | 'TSTypeAliasDeclaration';
  readonly id?: AstNode;
}

/** A method, getter, setter, constructor, or property in a class body. */
export interface ClassMemberNode extends AstNode {
  readonly type: 'MethodDefinition' | 'PropertyDefinition';
  readonly computed?: boolean;
  readonly key?: AstNode;
  readonly value?: AstNode;
}

/**
 * An array literal and its elements in source order. A null element is a hole,
 * as in `[a, , b]`.
 */
export interface ArrayExpressionNode extends AstNode {
  readonly type: 'ArrayExpression';
  readonly elements?: readonly (AstNode | null)[];
}

/** An object literal or an object destructuring pattern. */
export interface ObjectExpressionNode extends AstNode {
  readonly type: 'ObjectExpression' | 'ObjectPattern';
  readonly properties?: readonly AstNode[];
}

/** One key and value in an object literal or destructuring pattern. */
export interface PropertyNode extends AstNode {
  readonly type: 'Property';
  readonly computed?: boolean;
  readonly key?: AstNode;
  readonly value?: AstNode;
}

/** A `...rest` target in a parameter list or destructuring pattern. */
export interface RestElementNode extends AstNode {
  readonly type: 'RestElement';
  readonly argument?: AstNode;
}

/** A parameter or destructured binding with a default value. */
export interface AssignmentPatternNode extends AstNode {
  readonly type: 'AssignmentPattern';
  readonly left?: AstNode;
  readonly right?: AstNode;
}

/** An expression used as a statement, such as a bare function call. */
export interface ExpressionStatementNode extends AstNode {
  readonly type: 'ExpressionStatement';
  readonly expression?: AstNode;
}

/**
 * An `await`, an optional chain, or a prefix operator such as `!` or `typeof`.
 * An optional chain has no `argument`; read its operand with
 * `getNodeExpression`.
 */
export interface UnaryExpressionNode extends AstNode {
  readonly type: 'AwaitExpression' | 'ChainExpression' | 'UnaryExpression';
  readonly argument?: AstNode;
}

/**
 * A binary, logical, assignment, or conditional (`a ? b : c`) expression. The
 * conditional form uses `test`, `consequent`, and `alternate`; the others use
 * `left`, `operator`, and `right`.
 */
export interface BinaryExpressionNode extends AstNode {
  readonly type:
    | 'AssignmentExpression'
    | 'BinaryExpression'
    | 'ConditionalExpression'
    | 'LogicalExpression';
  readonly alternate?: AstNode;
  readonly consequent?: AstNode;
  readonly left?: AstNode;
  readonly operator?: string;
  readonly right?: AstNode;
  readonly test?: AstNode;
}

/** A function declaration, function expression, or arrow function. */
export interface FunctionLikeNode extends AstNode {
  readonly type:
    | 'ArrowFunctionExpression'
    | 'FunctionDeclaration'
    | 'FunctionExpression';
  readonly body?: AstNode;
  readonly params?: readonly AstNode[];
}

/** A `{ ... }` block of statements, or a class `static` block. */
export interface BlockStatementNode extends AstNode {
  readonly type: 'BlockStatement' | 'StaticBlock';
  readonly body?: readonly AstNode[];
}

/** A `return` statement, with the returned expression when there is one. */
export interface ReturnStatementNode extends AstNode {
  readonly type: 'ReturnStatement';
  readonly argument?: AstNode;
}

/** Any syntax node shape that this package has a type guard for. */
export type CuratedAstNode =
  | ArrayExpressionNode
  | AssignmentPatternNode
  | BinaryExpressionNode
  | BlockStatementNode
  | CallExpressionNode
  | ClassMemberNode
  | DeclarationWithIdNode
  | ExportDeclarationNode
  | ExportSpecifierNode
  | ExpressionStatementNode
  | FunctionLikeNode
  | IdentifierNode
  | ImportDeclarationNode
  | ImportSpecifierNode
  | MemberExpressionNode
  | ObjectExpressionNode
  | ProgramNode
  | PropertyNode
  | RestElementNode
  | ReturnStatementNode
  | StringLiteralNode
  | UnaryExpressionNode
  | VariableDeclarationNode
  | VariableDeclaratorNode;

/**
 * Where a visited node sits in its parent: the parent, field, and list index.
 * `index` is null when the field holds a single node rather than a list.
 */
export interface AstParentContext {
  readonly index: number | null;
  readonly key: string | number | symbol | null | undefined;
  readonly parent: AstNode | null;
}

/** Where a name is declared, and what kind of declaration it is. */
export interface AstScopeDeclaration {
  readonly end: number;
  readonly node: AstNode;
  readonly start: number;
  readonly type: string;
}

/**
 * A visited node's position in its parent, plus lookups for the names in scope
 * there.
 */
export interface AstScopeContext extends AstParentContext {
  readonly currentScope: string;
  readonly getDeclaration: (name: string) => AstScopeDeclaration | null;
  readonly isDeclared: (name: string) => boolean;
  readonly isCurrentScopeUnder: (scope: string) => boolean;
}

/**
 * A replacement for one range of source text. `start` is included and `end` is
 * not.
 */
export interface SourceEdit {
  /** Exclusive end offset into the source. */
  readonly end: number;
  /** Text that replaces the `[start, end)` span. */
  readonly replacement: string;
  /** Inclusive start offset into the source. */
  readonly start: number;
}

/** A position in source text, as a line and column. */
export interface SourceLocation {
  readonly column: number;
  readonly line: number;
}

/** A source range that a parse diagnostic points at, with an optional note. */
export interface AstParseDiagnosticLabel {
  readonly end: number;
  readonly message: string | null;
  readonly start: number;
}

/**
 * A problem the parser reported, with its message, severity, and source ranges.
 */
export interface AstParseDiagnostic {
  readonly helpMessage: string | null;
  readonly labels: readonly AstParseDiagnosticLabel[];
  readonly message: string;
  readonly severity: string;
}

/** Parser-native source comment span. Offsets include the comment delimiters. */
export interface SourceComment {
  readonly end: number;
  readonly start: number;
  readonly type: 'Block' | 'Line';
  /** Comment text without the line or block delimiters. */
  readonly value: string;
}

/**
 * The syntax tree, comments, and diagnostics from parsing one file. When there
 * are diagnostics, `ast` can be a partial tree or null.
 */
export interface AstParseResult {
  readonly ast: AstNode | null;
  /** Exact parser-native comments for a diagnostic-free parse; empty on errors. */
  readonly comments: readonly SourceComment[];
  readonly diagnostics: readonly AstParseDiagnostic[];
}

/**
 * The child fields that syntax nodes can carry, all optional, so a rule can
 * read one without a cast.
 */
export interface AstFieldView {
  readonly alternate?: AstNode;
  readonly argument?: AstNode;
  readonly arguments?: readonly AstNode[];
  readonly body?: AstNode | readonly AstNode[];
  readonly callee?: AstNode;
  readonly cases?: readonly AstNode[];
  readonly computed?: boolean;
  readonly consequent?: AstNode;
  readonly declaration?: AstNode;
  readonly declarations?: readonly AstNode[];
  readonly discriminant?: AstNode;
  readonly elements?: readonly (AstNode | null)[];
  readonly exportKind?: string;
  readonly exported?: AstNode;
  readonly expression?: AstNode;
  readonly id?: AstNode;
  readonly imported?: AstNode;
  readonly importKind?: string;
  readonly init?: AstNode;
  readonly key?: AstNode;
  readonly kind?: string;
  readonly left?: AstNode;
  readonly local?: AstNode;
  readonly name?: string;
  readonly object?: AstNode;
  readonly operator?: string;
  readonly param?: AstNode;
  readonly params?: readonly AstNode[];
  readonly properties?: readonly AstNode[];
  readonly property?: AstNode;
  readonly qualifier?: AstNode;
  readonly returnType?: AstNode;
  readonly right?: AstNode;
  readonly source?: AstNode;
  readonly specifiers?: readonly AstNode[];
  readonly superClass?: AstNode;
  readonly test?: AstNode;
  readonly typeAnnotation?: AstNode;
  readonly typeArguments?: AstNode;
  readonly typeParameters?: AstNode;
  readonly typeName?: AstNode;
  readonly types?: readonly AstNode[];
  readonly static?: boolean;
  readonly optional?: boolean;
  readonly value?: unknown;
}

/** Check if a value is a syntax node, meaning an object with a `type`. */
export const isAstNode = (value: unknown): value is AstNode =>
  Boolean(value && typeof value === 'object' && (value as AstNode).type);

const isNodeType = <TNode extends CuratedAstNode>(
  node: AstNode | null | undefined,
  types: readonly string[]
): node is TNode =>
  node !== null && node !== undefined && types.includes(node.type);

/** Check if a node is the root of a parsed file. */
export const isProgram = (
  node: AstNode | null | undefined
): node is ProgramNode => isNodeType<ProgramNode>(node, ['Program']);

/** Check if a node is an identifier. */
export const isIdentifier = (
  node: AstNode | null | undefined
): node is IdentifierNode => isNodeType<IdentifierNode>(node, ['Identifier']);

/** Check if a node is a function call or a `new` expression. */
export const isCallExpression = (
  node: AstNode | null | undefined
): node is CallExpressionNode =>
  isNodeType<CallExpressionNode>(node, ['CallExpression', 'NewExpression']);

/** Check if a node is a property access, such as `a.b` or `a[b]`. */
export const isMemberExpression = (
  node: AstNode | null | undefined
): node is MemberExpressionNode =>
  isNodeType<MemberExpressionNode>(node, [
    'MemberExpression',
    'StaticMemberExpression',
  ]);

/**
 * Check if a node is an `import` statement. Dynamic `import()` calls do not
 * match.
 */
export const isImportDeclaration = (
  node: AstNode | null | undefined
): node is ImportDeclarationNode =>
  isNodeType<ImportDeclarationNode>(node, ['ImportDeclaration']);

/** Check if a node is a default, namespace, or named import binding. */
export const isImportSpecifier = (
  node: AstNode | null | undefined
): node is ImportSpecifierNode =>
  isNodeType<ImportSpecifierNode>(node, [
    'ImportDefaultSpecifier',
    'ImportNamespaceSpecifier',
    'ImportSpecifier',
  ]);

/** Check if a node is a named, default, or `export *` statement. */
export const isExportDeclaration = (
  node: AstNode | null | undefined
): node is ExportDeclarationNode =>
  isNodeType<ExportDeclarationNode>(node, [
    'ExportAllDeclaration',
    'ExportDefaultDeclaration',
    'ExportNamedDeclaration',
  ]);

/**
 * Check if a node is a named export, such as `export const` or `export { a }`.
 */
export const isExportNamedDeclaration = (
  node: AstNode | null | undefined
): node is ExportDeclarationNode & {
  readonly type: 'ExportNamedDeclaration';
} =>
  isNodeType<
    ExportDeclarationNode & { readonly type: 'ExportNamedDeclaration' }
  >(node, ['ExportNamedDeclaration']);

/** Check if a node is an `export default` statement. */
export const isExportDefaultDeclaration = (
  node: AstNode | null | undefined
): node is ExportDeclarationNode & {
  readonly type: 'ExportDefaultDeclaration';
} =>
  isNodeType<
    ExportDeclarationNode & { readonly type: 'ExportDefaultDeclaration' }
  >(node, ['ExportDefaultDeclaration']);

/** Check if a node is an `export * from` statement. */
export const isExportAllDeclaration = (
  node: AstNode | null | undefined
): node is ExportDeclarationNode & { readonly type: 'ExportAllDeclaration' } =>
  isNodeType<ExportDeclarationNode & { readonly type: 'ExportAllDeclaration' }>(
    node,
    ['ExportAllDeclaration']
  );

/** Check if a node is one name in an `export { ... }` list. */
export const isExportSpecifier = (
  node: AstNode | null | undefined
): node is ExportSpecifierNode =>
  isNodeType<ExportSpecifierNode>(node, ['ExportSpecifier']);

/** Check if a node is a `const`, `let`, or `var` statement. */
export const isVariableDeclaration = (
  node: AstNode | null | undefined
): node is VariableDeclarationNode =>
  isNodeType<VariableDeclarationNode>(node, ['VariableDeclaration']);

/** Check if a node is one variable within a declaration statement. */
export const isVariableDeclarator = (
  node: AstNode | null | undefined
): node is VariableDeclaratorNode =>
  isNodeType<VariableDeclaratorNode>(node, ['VariableDeclarator']);

/**
 * Check if a node declares a class, function, interface, enum, or type alias.
 */
export const isDeclarationWithId = (
  node: AstNode | null | undefined
): node is DeclarationWithIdNode =>
  isNodeType<DeclarationWithIdNode>(node, [
    'ClassDeclaration',
    'EnumDeclaration',
    'FunctionDeclaration',
    'InterfaceDeclaration',
    'TSInterfaceDeclaration',
    'TSEnumDeclaration',
    'TSTypeAliasDeclaration',
  ]);

/**
 * Check if a node is a class method, getter, setter, constructor, or property.
 * Abstract members and `accessor` fields do not match.
 */
export const isClassMember = (
  node: AstNode | null | undefined
): node is ClassMemberNode =>
  isNodeType<ClassMemberNode>(node, ['MethodDefinition', 'PropertyDefinition']);

/** Check if a node is an array literal. */
export const isArrayExpression = (
  node: AstNode | null | undefined
): node is ArrayExpressionNode =>
  isNodeType<ArrayExpressionNode>(node, ['ArrayExpression']);

/**
 * Check if a node is an object literal or an object destructuring pattern.
 * Compare `type` with `ObjectExpression` when only literals should match.
 */
export const isObjectExpression = (
  node: AstNode | null | undefined
): node is ObjectExpressionNode =>
  isNodeType<ObjectExpressionNode>(node, ['ObjectExpression', 'ObjectPattern']);

/**
 * Check if a node is a property in an object literal or destructuring pattern.
 */
export const isProperty = (
  node: AstNode | null | undefined
): node is PropertyNode => isNodeType<PropertyNode>(node, ['Property']);

/**
 * Check if a node is a `...rest` parameter or destructuring target. Spreads in
 * calls and literals do not match.
 */
export const isRestElement = (
  node: AstNode | null | undefined
): node is RestElementNode =>
  isNodeType<RestElementNode>(node, ['RestElement']);

/**
 * Check if a node is a parameter or destructured binding with a default value.
 */
export const isAssignmentPattern = (
  node: AstNode | null | undefined
): node is AssignmentPatternNode =>
  isNodeType<AssignmentPatternNode>(node, ['AssignmentPattern']);

/** Check if a node is an expression used as a statement. */
export const isExpressionStatement = (
  node: AstNode | null | undefined
): node is ExpressionStatementNode =>
  isNodeType<ExpressionStatementNode>(node, ['ExpressionStatement']);

/**
 * Check if a node is an `await`, optional chain, or prefix operator expression.
 * Increments and decrements do not match.
 */
export const isUnaryExpression = (
  node: AstNode | null | undefined
): node is UnaryExpressionNode =>
  isNodeType<UnaryExpressionNode>(node, [
    'AwaitExpression',
    'ChainExpression',
    'UnaryExpression',
  ]);

/**
 * Check if a node is a binary, logical, assignment, or conditional expression.
 */
export const isBinaryExpression = (
  node: AstNode | null | undefined
): node is BinaryExpressionNode =>
  isNodeType<BinaryExpressionNode>(node, [
    'AssignmentExpression',
    'BinaryExpression',
    'ConditionalExpression',
    'LogicalExpression',
  ]);

/**
 * Check if a node is a function declaration, function expression, or arrow
 * function.
 */
export const isFunctionLike = (
  node: AstNode | null | undefined
): node is FunctionLikeNode =>
  isNodeType<FunctionLikeNode>(node, [
    'ArrowFunctionExpression',
    'FunctionDeclaration',
    'FunctionExpression',
  ]);

/** Check if a node is a `{ ... }` block or a class `static` block. */
export const isBlockStatement = (
  node: AstNode | null | undefined
): node is BlockStatementNode =>
  isNodeType<BlockStatementNode>(node, ['BlockStatement', 'StaticBlock']);

/** Check if a node is a `return` statement. */
export const isReturnStatement = (
  node: AstNode | null | undefined
): node is ReturnStatementNode =>
  isNodeType<ReturnStatementNode>(node, ['ReturnStatement']);

const deriveAstFieldView = (
  node: AstNode | null | undefined
): AstFieldView | null => (node ? (node as AstFieldView) : null);

/** Return the `else` branch of an `if` or conditional expression. */
export const getNodeAlternate = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.alternate;

/** Return the operand of a node such as `return`, `await`, a spread, or `!`. */
export const getNodeArgument = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.argument;

/** Return the arguments of a call or `new` expression, or an empty list. */
export const getNodeArguments = (
  node: AstNode | null | undefined
): readonly AstNode[] => (isCallExpression(node) ? (node.arguments ?? []) : []);

/**
 * Return the body of a node, as either one node or a list of statements. Use
 * `getNodeBodyNode` or `getNodeBodyStatements` when only one form is wanted.
 */
export const getNodeBody = (
  node: AstNode | null | undefined
): AstNode | readonly AstNode[] | undefined => deriveAstFieldView(node)?.body;

/**
 * Return the body of a node when it is a single node, such as a function's
 * block. Returns undefined when the body is a list of statements.
 */
export const getNodeBodyNode = (
  node: AstNode | null | undefined
): AstNode | undefined => {
  const body = getNodeBody(node);
  return isAstNode(body) ? body : undefined;
};

/**
 * Return the entries listed directly in a file, block, or class body. Returns
 * an empty list for a function, whose body is a block node.
 */
export const getNodeBodyStatements = (
  node: AstNode | null | undefined
): readonly AstNode[] => {
  const body = getNodeBody(node);
  return Array.isArray(body) ? body : [];
};

/** Return the expression being called by a call or `new` expression. */
export const getNodeCallee = (
  node: AstNode | null | undefined
): AstNode | undefined => (isCallExpression(node) ? node.callee : undefined);

/** Return the cases of a `switch` statement, or an empty list. */
export const getNodeCases = (
  node: AstNode | null | undefined
): readonly AstNode[] => deriveAstFieldView(node)?.cases ?? [];

/**
 * Return whether a property or member access uses a bracketed `[key]`. Returns
 * undefined for nodes that have no key to compute.
 */
export const getNodeComputed = (
  node: AstNode | null | undefined
): boolean | undefined => deriveAstFieldView(node)?.computed;

/** Return the branch taken when an `if` or conditional expression is true. */
export const getNodeConsequent = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.consequent;

/** Return the declaration or value wrapped by an `export` statement. */
export const getNodeDeclaration = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.declaration;

/**
 * Return the variables declared by a `const`, `let`, or `var` statement.
 * Returns an empty list for any other node.
 */
export const getNodeDeclarations = (
  node: AstNode | null | undefined
): readonly AstNode[] =>
  isVariableDeclaration(node) ? (node.declarations ?? []) : [];

/** Return the expression that a `switch` statement tests. */
export const getNodeDiscriminant = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.discriminant;

/**
 * Return the elements of an array literal or pattern, or an empty list. A null
 * element is a hole, as in `[a, , b]`.
 */
export const getNodeElements = (
  node: AstNode | null | undefined
): readonly (AstNode | null)[] => deriveAstFieldView(node)?.elements ?? [];

/** Return the public name of an export specifier or `export * as name`. */
export const getNodeExported = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.exported;

/** Return whether an export is a `value` or a `type` export. */
export const getNodeExportKind = (
  node: AstNode | null | undefined
): string | undefined => deriveAstFieldView(node)?.exportKind;

/**
 * Return the inner expression of a statement, parenthesized group, optional
 * chain, or type cast.
 */
export const getNodeExpression = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.expression;

/** Return the name or pattern that a declaration binds. */
export const getNodeId = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.id;

/** Return the name a named import has in the module it comes from. */
export const getNodeImported = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.imported;

/** Return whether an import is a `value` or a `type` import. */
export const getNodeImportKind = (
  node: AstNode | null | undefined
): string | undefined => deriveAstFieldView(node)?.importKind;

/**
 * Return the initial value of a variable, or the initializer of a `for` loop.
 */
export const getNodeInit = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.init;

/** Return the key of an object property or class member. */
export const getNodeKey = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.key;

/**
 * Return the keyword or role of a node, such as `const`, `get`, or
 * `constructor`.
 */
export const getNodeKind = (
  node: AstNode | null | undefined
): string | undefined => deriveAstFieldView(node)?.kind;

/**
 * Return the left side of a binary expression, assignment, or default value.
 */
export const getNodeLeft = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.left;

/** Return the name an import or export specifier uses inside the file. */
export const getNodeLocal = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.local;

/** Return the text of an identifier. */
export const getNodeName = (
  node: AstNode | null | undefined
): string | undefined => deriveAstFieldView(node)?.name;

/** Return the object whose property is accessed, such as `a` in `a.b`. */
export const getNodeObject = (
  node: AstNode | null | undefined
): AstNode | undefined => (isMemberExpression(node) ? node.object : undefined);

/** Return the operator of an expression, such as `+`, `&&`, `=`, or `!`. */
export const getNodeOperator = (
  node: AstNode | null | undefined
): string | undefined => deriveAstFieldView(node)?.operator;

/** Return the error binding of a `catch` clause. */
export const getNodeParam = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.param;

/** Return the parameters of a function or arrow function, or an empty list. */
export const getNodeParams = (
  node: AstNode | null | undefined
): readonly AstNode[] => (isFunctionLike(node) ? (node.params ?? []) : []);

/** Return the properties of an object literal or pattern, or an empty list. */
export const getNodeProperties = (
  node: AstNode | null | undefined
): readonly AstNode[] =>
  isObjectExpression(node) ? (node.properties ?? []) : [];

/** Return the property being accessed, such as `b` in `a.b`. */
export const getNodeProperty = (
  node: AstNode | null | undefined
): AstNode | undefined =>
  isMemberExpression(node) ? node.property : undefined;

/**
 * Return the declared return type of a function. The result is an annotation
 * wrapper; pass it to `getNodeTypeAnnotation` for the type itself.
 */
export const getNodeReturnType = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.returnType;

/**
 * Return the right side of a binary expression, assignment, or default value.
 */
export const getNodeRight = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.right;

/**
 * Return the module path literal of an `import` or `export ... from` statement.
 */
export const getNodeSource = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.source;

/**
 * Return the names listed in an import or export statement, or an empty list.
 */
export const getNodeSpecifiers = (
  node: AstNode | null | undefined
): readonly AstNode[] => deriveAstFieldView(node)?.specifiers ?? [];

/** Return the expression a class extends. */
export const getNodeSuperClass = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.superClass;

/** Return the condition of an `if`, loop, or conditional, or a `case` value. */
export const getNodeTest = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.test;

/** Return explicit generic type arguments on calls and type references. */
export const getNodeTypeArguments = (
  node: AstNode | null | undefined
): readonly AstNode[] => {
  const argumentsNode = deriveAstFieldView(node)?.typeArguments;
  return deriveAstFieldView(argumentsNode)?.params ?? [];
};

/** Return the names of explicitly declared TypeScript type parameters. */
export const getNodeTypeParameterNames = (
  node: AstNode | null | undefined
): readonly string[] => {
  const parameters = deriveAstFieldView(node)?.typeParameters;
  return (deriveAstFieldView(parameters)?.params ?? []).flatMap((parameter) => {
    const { name } = parameter;
    return isAstNode(name) && isIdentifier(name) && name.name
      ? [name.name]
      : [];
  });
};

/** Return the authored name of a TypeScript type reference. */
export const getNodeTypeName = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.typeName;

/** Return only the immediate members of a TypeScript intersection. */
export const getNodeIntersectionTypes = (
  node: AstNode | null | undefined
): readonly AstNode[] =>
  node?.type === 'TSIntersectionType'
    ? (deriveAstFieldView(node)?.types ?? [])
    : [];

/** Return only the immediate members of a TypeScript union. */
export const getNodeUnionTypes = (
  node: AstNode | null | undefined
): readonly AstNode[] =>
  node?.type === 'TSUnionType' ? (deriveAstFieldView(node)?.types ?? []) : [];

/** Return the exported type selected by an inline TypeScript import. */
export const getNodeQualifier = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.qualifier;

/** Whether a call or member access uses optional chaining. */
export const getNodeOptional = (node: AstNode | null | undefined): boolean =>
  deriveAstFieldView(node)?.optional === true;

/** Whether a class member belongs to the class rather than its instances. */
export const getNodeStatic = (node: AstNode | null | undefined): boolean =>
  deriveAstFieldView(node)?.static === true;

/**
 * Return the type annotation of a binding, or the type inside an annotation. On
 * a variable or parameter the result is a wrapper node; call this again on the
 * wrapper for the type itself.
 */
export const getNodeTypeAnnotation = (
  node: AstNode | null | undefined
): AstNode | undefined => deriveAstFieldView(node)?.typeAnnotation;

/** Return the value of a literal, or the value node of a property. */
export const getNodeValue = (node: AstNode | null | undefined): unknown =>
  deriveAstFieldView(node)?.value;

/**
 * Return the value of a property or class member when it is a syntax node.
 * Returns undefined for literals, whose value is plain data.
 */
export const getNodeValueNode = (
  node: AstNode | null | undefined
): AstNode | undefined => {
  const value = getNodeValue(node);
  return isAstNode(value) ? value : undefined;
};
