---
'@ontrails/topography': minor
'@ontrails/trails': minor
---

Breaking: `trails compile` stops on contract changes it used to accept, because `deriveTopoGraphDiff` now compares schemas at every depth instead of one level. The compile error now lists the breaking changes. Read them, then either revert the change or keep it and run `trails compile --force` to record it. Update any code that matches on detail text, because some lines read differently.

A change inside a nested object, array item, or union member is now reported: narrowing an input or widening an output is breaking, and the reverse is informational. Entity schemas and signal payloads are breaking in both directions. An output field with a default counts as always present, because validation fills it in. A changed default is a warning, and a schema keyword the diff does not model is breaking.

A saved schema states no type for a value it cannot describe, such as a date, a record, or a tuple. A change between such a field and a typed one stays breaking in both directions, as it was at the first level. A change from one such type to another, including a record's value type, leaves the saved graph unchanged and is still not reported. The saved graph also holds no string lengths, numeric bounds, patterns, or strictness of objects, so a change to one of those is not reported either.

The diff also reports a public trail made internal as breaking, a layer attached, detached, or moved to another scope as a warning, and a change to a layer's input schema by the same rules as trail input. Entries are matched by kind and id, so a removed trail is reported even when another kind of entry takes its id. A field named like a built-in object member, such as `constructor`, is compared as its own schema and reported as removed when it goes. Adding one stays breaking, even when optional, because an object without the field stops validating; the detail now says so instead of reporting a type change.

Detail wording changes: a field that gains `null` is reported as `union member added: null`, signal payload details start with `Payload` instead of `Input`, a schema declared where none was saved is `schema declared`, and a removed schema is `schema removed`. `deriveSchemaDiffDetailSeverity` returns the severity of one schema detail line, and `deriveTopoGraphBreakingChanges` lists the changes that are breaking on their own, without the harmless ones to the same entry.

A lock compiled with `--force` before this release keeps its old wording. If `trails resolve` meets such a change while merging locks, it does not recognize the earlier approval and asks for `--force` once more.
