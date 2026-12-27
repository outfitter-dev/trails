---
'@ontrails/source': patch
'@ontrails/warden': minor
'@ontrails/trails': patch
---

Breaking: Warden now reads implementations passed by name. `implementation: run` and shorthand `implementation` get the same checks as an inline function when the function is in the same file, so a trail that was skipped before can report new errors. Fix each one as you would for an inline function. If `implementation-returns-result` reports a return whose type Warden cannot trace, such as the result of an unannotated helper, annotate the implementation, the helper, or the local value with `Result<...>`. When the function is imported, its declarations are no longer called unused. `findImplementationBodies` takes the file's AST as an optional second argument to resolve a trail config.
