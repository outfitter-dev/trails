# Code Standards

Shared coding guidance for Trails packages and apps. Prefer the nearest repo and module conventions when a local file already establishes a stronger pattern.

## TSDoc

TSDoc explains the contract of exported APIs. Start there before reaching for inline comments or longer prose docs.

### When to Add TSDoc

- Add TSDoc to exported functions, classes, interfaces, and types that define package or surface boundaries.
- Add TSDoc to exported constants when their role or runtime behavior is not obvious from the name and type alone.
- Add `@example` blocks for APIs that are easier to understand from a concrete call site than from prose.
- Skip obvious one-line aliases and small internal helpers unless their intent is genuinely hard to infer.

### What Good TSDoc Covers

- Lead with one sentence describing what the API does, not how it is implemented.
- Document behavior the type system cannot express: defaults, invariants, ordering, side effects, and edge cases.
- Keep summaries tight. Prefer one sharp sentence over a paragraph.
- Prefer examples for non-obvious behavior.
- Do not restate parameter names or types in prose when the signature already says it clearly.

### Preferred Tags

- Use `@param` and `@returns` when exported function behavior is not trivial.
- Use `@remarks` for tradeoffs, lifecycle notes, or caveats that would clutter the summary.
- Use `@see` for closely related APIs.
- Avoid `@throws` for implementations. Document `Result` error shapes or relevant `TrailsError` types instead.

### Trails-Specific TSDoc

- Describe the contract a helper or surface exposes, especially derived names, validation boundaries, and `Result` behavior.
- For APIs that return `Result`, document the success shape and the error types callers should expect.
- Prefer examples that mirror how agents, surfaces and adapters will actually consume the API.
- For resource definitions, document the `create` factory's dependencies and the type it produces. Document `dispose` if cleanup is non-trivial. Skip `mock` TSDoc unless the mock behavior differs significantly from the real implementation.

## Cross-References in Source

Cross-references in source are part of the framework's queryable contract: they should point future readers to durable source-of-truth artifacts, not make local prose look authoritative.

### Source-of-Truth Anchoring

When implementation must port behavior from existing code, the new code's TSDoc should name the source location with a file:line anchor. This is the difference between "this function happens to look like X" and "this function intentionally mirrors X." Future readers, human or agent, need to know which.

The discipline applies in two distinct cases. Both produce the same artifact, a file:line TSDoc anchor, but differ in motivation and detectability.

#### When Mirroring Established Semantics

Apply this when authoring code that intentionally mirrors existing semantics: porting behavior from a sibling module, paralleling an established pattern, or building parallel infrastructure that must stay synchronized through a deprecation window.

For example, a helper that ports subset-matching semantics from `packages/testing/src/assertions.ts` should say so in TSDoc and name the source helper. A date shortcut helper that intentionally matches a legacy layer's behavior should leave a short anchor to that legacy behavior while both surfaces coexist.

This case rejects local summaries that hide the source of the semantics:

```typescript
/** Deep equality check for our test fixtures. */
const deepEqual = (a: unknown, b: unknown): boolean => {
  // ...logic intentionally ported from another framework helper...
};
```

If the helper is intentionally porting existing behavior, the TSDoc should name that behavior's source. Otherwise readers cannot tell whether the author was unaware of the existing helper, deliberately diverging, or intentionally mirroring.

This case is author discipline, not a good Warden target. "Looks similar" versus "intentionally mirrors" is a semantic judgment that a lint rule would either over-flag or miss.

#### When Declining to Reuse

Apply this when the framework or a sibling module exposes a helper that would serve, but the implementation authors a local copy or parallel version for a stated reason. The TSDoc should name the constraint that justified the inlining.

The test surface is the framework-helper case: "This file exports its own `isPlainObject` even though `@ontrails/core` exports one, because of this named constraint." If you cannot write the reason, use the framework helper.

This case is partially Warden-detectable for framework helpers: a future rule could flag function declarations that match exported framework helpers by name and signature without a TSDoc anchor explaining the local copy. The broader sibling-module case remains author discipline.

### No Draft-ADR Anchors

Source code, including TSDoc, inline comments, runtime strings, error messages, and log payloads, should reference accepted ADRs by stable number, such as `docs/adr/0043-layer-evolution.md`. It should not directly reference `docs/adr/drafts/<path>` unless the same stack promotes that draft below the implementing branch and the exception is explicitly documented.

Draft paths are not durable anchors. Drafts can be renamed, promoted, replaced, or deleted while source comments still compile. Accepted ADRs carry stable numbers, are versioned explicitly, and survive promotion.

When a feature is implemented from draft doctrine, prefer one of these anchors instead of the draft path:

- Promote the draft first, then reference the accepted ADR.
- Anchor to the source helper, sibling module, or branch that provides the current behavior.
- Reference the introducing Linear issue when the doctrine is still pending.

Do not invent ADR citations to make prose look authoritative. Verify the target exists and names the decision being cited.

### Public Escape-Hatch Bar

An escape hatch earns public-export status only when all four conditions hold:

- **Structural necessity:** the existing primitive cannot express the case. Awkward expression is not enough.
- **Desirable bareness:** the lack of metadata, schema, or governance is actively desirable, not merely tolerated.
- **Downstream legibility:** the escape hatch produces something Warden, survey, traces, error attribution, or agents reading the resolved graph can understand.
- **Empirical exhaustion:** concrete cases prove the existing primitive's options inadequate. Speculative scenarios do not qualify.

When any condition fails, keep the seam internal or strengthen the existing primitive. Public exports are contracts, not convenience handles.

## Code Shape Patterns

These patterns help keep code under the `max-statements` limit without normalizing suppressions. They also tend to produce code that is easier to test, extend, and read.

### Prefer Lookup Tables Over Switch Statements

When mapping a discriminant to behavior, use a `Record` lookup instead of a large switch:

```typescript
// Instead of this (6+ statements from cases alone):
switch (field.type) {
  case 'string':
    return text({ message: field.label });
  case 'number':
    return text({ message: field.label });
  case 'boolean':
    return confirm({ message: field.label });
  case 'enum':
    return select({ options: field.options });
  case 'multiselect':
    return multiselect({ options: field.options });
  default:
    return undefined;
}

// Do this (2 statements):
const promptByType: Record<Field['type'], (f: Field) => Promise<unknown>> = {
  boolean: (f) => confirm({ message: f.label }),
  enum: (f) => select({ message: f.label, options: f.options }),
  multiselect: (f) => multiselect({ message: f.label, options: f.options }),
  number: (f) => text({ message: f.label }),
  string: (f) => text({ message: f.label }),
};

const handler = promptByType[field.type];
return handler(field);
```

Each handler stays focused. Adding a new type becomes a new entry, not a new branch inside a growing function.

### Group Tests By Concern

Use nested `describe()` blocks to organize tests by behavior rather than building one long flat suite:

<!-- ropes-disable-next-line code-block-parse -->

```typescript
// Instead of one describe with 12 tests:
describe('derive', () => {
  test('string field', ...);
  test('number field', ...);
  test('boolean field', ...);
  // ... 9 more
});

// Group by concern:
describe('derive', () => {
  describe('primitive types', () => {
    test('string field', ...);
    test('number field', ...);
    test('boolean field', ...);
  });

  describe('enum and multiselect', () => {
    test('enum with options', ...);
    test('array of enum becomes multiselect', ...);
  });

  describe('modifiers', () => {
    test('describe sets label', ...);
    test('default sets value', ...);
    test('optional marks not required', ...);
  });
});
```

### Collect Work Before Executing I/O

Separate deciding what to write from actually writing it:

```typescript
// Instead of sequential writes (10+ statements):
await Bun.write(join(dir, 'package.json'), content1);
await Bun.write(join(dir, 'tsconfig.json'), content2);
await Bun.write(join(dir, 'src/app.ts'), content3);
// ... 7 more

// Collect first, write once:
const files = new Map([
  ['package.json', generatePackageJson(options)],
  ['tsconfig.json', TSCONFIG_CONTENT],
  ['src/app.ts', generateApp(options)],
]);

const writeFiles = async (dir: string, files: Map<string, string>) => {
  for (const [relativePath, content] of files) {
    const fullPath = join(dir, relativePath);
    await mkdir(dirname(fullPath), { recursive: true });
    await Bun.write(fullPath, content);
  }
};
```

This keeps the generation logic composable and the filesystem boundary small.

### Prefer Guard Clauses Over Nesting

Guard clauses reduce indentation, lower statement count, and make the control flow easier to scan:

```typescript
// Instead of nested conditions:
const processField = (field: Field, provided: Record<string, unknown>) => {
  if (field.required) {
    if (provided[field.name] === undefined) {
      if (field.default === undefined) {
        return prompt(field);
      }
    }
  }
  return provided[field.name];
};

// Guard and return early:
const processField = (field: Field, provided: Record<string, unknown>) => {
  if (!field.required) return provided[field.name];
  if (provided[field.name] !== undefined) return provided[field.name];
  if (field.default !== undefined) return field.default;
  return prompt(field);
};
```

## Bun-Native Defaults

Trails is Bun-native. Use Bun APIs where they improve the developer experience and keep compatibility concerns at the surface boundary.

- Use `Bun.file()` and `Bun.write()` for file I/O.
- Use `Bun.Glob` for discovery.
- Use `Bun.randomUUIDv7()` for sortable IDs.
- Use `Bun.CryptoHasher` for hashing.
- Use `Bun.spawn()` for subprocesses.
- Use `bun:sqlite` for storage.
- Use `node:fs` or `node:fs/promises` for capabilities Bun intentionally mirrors there, such as directory creation or recursive directory reads.

## Workspace Peers and Development Inputs

A peer declaration describes the consumer contract. When a package's implementation, public types, or conformance tests import a workspace peer, also declare that peer in `devDependencies` using the same workspace range. Preserve its `peerDependencies` entry and any `peerDependenciesMeta.optional` flag. An optional surface peer can remain optional for consumers while being available to compile and test the package locally.

For extracted adapters, the owner package must remain a peer dependency even when it is also needed for local development. The adapter check accepts this dual declaration, rejects a development-only owner declaration, and continues to prohibit the owner in runtime or optional dependencies. See [Adapter owner dependencies](../../packages/adapter-kit/README.md#adapter-owner-dependencies).

Turbo 2.11 excludes pure peer relationships from task ordering. Existing `^build` and `^typecheck` dependencies therefore need `dependencies` or `devDependencies` entries to track local compiler and test inputs. These edges do not assert that consumers need built `dist` artifacts: Trails packages ship source. They ensure a peer source change invalidates the affected local build, typecheck, and test tasks.

Use supported Bun commands from the owning workspace to add development dependencies, then review the root lock diff. Keep peer ranges, optional flags, trust, catalogs, and install topology unchanged. Avoid task-specific Turbo overrides that duplicate a dependency the package can declare directly. After dependency-tool upgrades, inspect the actual task graph and run cold, warm, and input-change scenarios; lock-parser fallback warnings do not establish compatibility. See [Turbo 2.11 qualification](../archive/turbo-211-qualification.md) for the graph, cache, and packed-consumer checks.
