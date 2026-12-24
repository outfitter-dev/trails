---
'@ontrails/source': patch
'@ontrails/warden': patch
'@ontrails/trails': patch
---

Warden now reads implementations passed by name. `implementation: run` and shorthand `implementation` get the same checks as an inline function when the function is in the same file, so a trail that was skipped before can report new diagnostics. When the function is imported, its declarations are no longer called unused. `findImplementationBodies` takes the file's AST as an optional second argument to resolve a trail config.
