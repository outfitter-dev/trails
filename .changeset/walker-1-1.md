---
'@ontrails/source': patch
'@ontrails/warden': patch
'@ontrails/regrade': patch
---

Regrade identifier renames now send a constructor parameter property, such as `constructor(public name: string)`, to review instead of rewriting it, because the rename would also change a public class property.

`walkWithScopeContext` now finds interfaces, type aliases, type parameters, enums and constructor parameter properties as declarations. `@ontrails/source` uses `oxc-walker` 1.1, which installs six fewer packages.
