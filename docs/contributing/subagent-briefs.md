---
description: How to brief a subagent on Trails work so it returns findings you can check instead of invented ones.
---

# Subagent Briefs

This page is for an agent or person handing part of a Trails task to a subagent. `AGENTS.md` owns who may edit, use source control or merge; this page covers what the brief must say.

Two principles gate whether a subagent dispatch produces usable findings versus fabricated output. Apply both.

## Concrete anchors beat semantic descriptions

Briefs should name the artifacts the subagent must read, not just the semantics it should produce. Paraphrasing source code, types, or conventions leaves room for the subagent to invent what those artifacts contain.

### Pin the data shape

When the task involves subtle data structures or framework types, name the canonical declaration and file:line in the brief. Do not rely on prose like "render the trace as a tree" when the exact `TraceRecord` fields matter. Pin the field names, discriminants, and source type before asking for implementation or review.

### Port from a named source and line

When the task ports behavior from existing code, name the source helper and line range. A brief that says "implement partial matching" is weaker than one that says "port the semantics of `assertSubset` and `findObjectMatch` from `packages/testing/src/assertions.ts:<line>`." The named source makes alignment testable instead of aspirational.

### Name the narrowing or type-guard pattern

When the codebase has converged patterns, cite them. Examples include `instanceof TrailsError` for error narrowing, `isPlainObject` from `@ontrails/core` for object guards, or established casts in test fixtures. Without the pattern anchor, subagents tend to produce locally plausible but inconsistent checks.

## Unknowns demand grounding, not invention

When the subagent cannot verify something, the correct output is an explicit unknown, not a plausible guess.

### Scope-fit

Before dispatching, ask whether the task can be expressed as bounded predicates over known artifacts, where "predicate fails" and "artifact missing" are both legible answers. If the task is "look around and tell me what you find," keep it in the main context or break it into bounded predicates first.

### Anti-fabrication framing

Briefs should say that "unable to verify" is acceptable and invented references are not. A subagent that cannot cite a claim should report that gap and continue or stop, depending on the brief. Inventing file paths, line numbers, branch descriptions, or source content is a hard failure.

### Quote, do not paraphrase

Every claim about file contents should include a verbatim quote with file path and line range when the task is evidentiary. If the subagent cannot quote the exact text, it should report "unable to quote" rather than approximate from memory.

## How the two fit together

Anchor what you can; ground the rest. Concrete anchors reduce the unknown surface area before dispatch. Grounding handles the residue when an otherwise bounded task hits missing or ambiguous evidence.

## Constraints to state in every brief

Use these constraints alongside the two principles:

- Do not ask subagents to create their own task lists. The main agent owns task tracking.
- State whether source control is read-only or delegated. When delegated, name the exact worktree, branch or stack, scope, and permitted operations.
- Specify exact write targets when a subagent is allowed to write findings.
- Name known pre-existing noise upfront so subagents do not rediscover unrelated issues.
