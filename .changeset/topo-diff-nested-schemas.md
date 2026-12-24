---
'@ontrails/topography': patch
'@ontrails/trails': patch
---

`deriveTopoGraphDiff` compares schemas at every depth. A change inside a nested object, array item, or union member is now reported: narrowing an input or widening an output is breaking, and the reverse is informational. Entity schemas are breaking in both directions. A changed default is a warning, and a schema keyword the diff does not model is breaking. `trails compile` therefore asks for `--force` on nested breaking changes it used to accept, and `trails diff` lists them.

The diff also reports a public trail made internal as breaking, a layer attached or detached as a warning, and a change to a layer's input schema by the same rules as trail input. Entries are matched by kind and id, so a removed trail is reported even when another kind of entry takes its id. Fields named like built-in object members, such as `constructor`, are compared as ordinary fields.

Some detail lines read differently. For example, a field that gains `null` is reported as `union member added: null`. `deriveSchemaDiffDetailSeverity` returns the severity of one schema detail line.
