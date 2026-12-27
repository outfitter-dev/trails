# @ontrails/source

Shared source-code machinery for Trails packages and repo tooling.

`source` means source code: TypeScript and JavaScript text parsed into an OXC AST. It does not mean activation source, signal source, data source, event source, or execution source.

## What It Owns

`@ontrails/source` owns reusable source-code mechanics:

- AST node guards and accessors for the OXC node shapes Trails tooling uses.
- `parse` and `parseWithDiagnostics` wrappers over `oxc-parser`, including
  parser-native comment spans for tools that must distinguish source trivia.
- `decodeSourceText`, which reads UTF-8 bytes without loss, so a rewrite can leave other encodings alone.
- `walk`, parent-aware walking, and scope-aware walking over `oxc-walker`.
- Source locations, source edits, literal extraction, and generic Trails syntax recognition.
- Git-aware source-tree collection through `collectSourceTree`, which stops at nested repositories, linked worktrees, and submodules.
- Generic trail/entity discovery helpers such as `findTrailDefinitions`, `findTrailDefinitionsWithForks`, `findTrailForks`, `findImplementationBodies`, `findEntityDefinitions`, and `isImplementationCall`.

`getNodeTypeArguments`, `getNodeTypeName`, `getNodeTypeParameterNames`, `getNodeIntersectionTypes`, `getNodeUnionTypes`, and `getNodeQualifier` expose authored type syntax. `getNodeStatic` and `getNodeOptional` expose member/call flags. `collectPatternBindingNames` extracts identifier targets from binding and assignment patterns. These helpers preserve AST facts without resolving types or assigning Result/resource semantics, which remain with Warden.

The package root is the public API. Import from `@ontrails/source`; there are no supported `/ast`, `/trails`, or `/utils` subpaths.

## Package Admission Test

`@ontrails/source` exists because the same source-code contract is reused by independent toolchain owners:

- Warden uses it to implement source-static governance without owning the parser facade.
- Regrade uses it for safe downstream source rewrites.
- The Trails operator uses it for live source-file outlines, draft promotion, and version-lifecycle support.
- Config and Topography use it to collect source trees, and Config also parses static workspace config with it.
- Adapter Kit uses it to check adapter source.

The package is admitted only for reusable source machinery with at least two independent toolchain owners and a genuinely shared contract. It must not absorb product verdicts, release plans, query semantics, rendering, Warden rule policy, Regrade engines, Topography artifact assembly, or Wayfinder answer composition.

This boundary follows the package-worthiness rule in [ADR-0051: Package Ownership Follows Natural Altitude](../../docs/adr/0051-package-ownership-follows-natural-altitude.md): move code when the natural owner is above one consumer, not when a file merely feels crowded.

## Examples

Parse source and inspect trail declarations:

```ts
import { findTrailDefinitions, parse } from '@ontrails/source';

const ast = parse(
  'example.ts',
  "import { trail } from '@ontrails/core';\nexport const show = trail('user.show', {});\n"
);

const trailIds = ast ? findTrailDefinitions(ast).map((trail) => trail.id) : [];
```

Inspect exact comment spans without rebuilding a JavaScript or TypeScript lexer:

```ts
import { parseWithDiagnostics } from '@ontrails/source';

const sourceCode = '/** Describe a trail. */\nexport const show = 1;\n';
const parsed = parseWithDiagnostics('example.ts', sourceCode);
const comments = parsed.comments.map((comment) => ({
  ...comment,
  source: sourceCode.slice(comment.start, comment.end),
}));
```

Comment spans are returned only when the parser reports no diagnostics. Tools must treat an empty comment inventory on a recovered parse as unknown rather than as proof that the source contains no comments.

Walk source with parent context:

```ts
import { parse, walkWithParents } from '@ontrails/source';

const ast = parse('example.ts', 'const value = trail("demo.show", {});\n');
const callParents: string[] = [];

if (ast) {
  walkWithParents(ast, (node, context) => {
    if (node.type === 'CallExpression') {
      callParents.push(
        `${context.parent?.type ?? 'root'}:${String(context.key)}`
      );
    }
  });
}
```

Apply source edits:

```ts
import { applySourceEdits, createSourceEdit } from '@ontrails/source';

const updated = applySourceEdits('const name = "old";\n', [
  createSourceEdit(14, 17, 'new'),
]);
```

Every offset refers to the original text. Edits may be listed in any order and must not overlap. An insertion (`start` equal to `end`) at the start of a replaced range lands before the replacement, and insertions at one offset keep the order they were given in.

## Non-Goals

- Warden rule policy and rule-specific facts remain in `@ontrails/warden`.
- Regrade migration planning and execution remain in `@ontrails/regrade`.
- Topography graph artifacts and outline assembly remain outside this package.
- Wayfinder query trails and answer rendering remain in `@ontrails/topography`.
- Runtime Trails contracts remain in `@ontrails/core`.
