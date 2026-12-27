---
'@ontrails/warden': patch
---

Warden now reads `composes`, `resources`, and `fires` lists written with `as const` or `satisfies`, named by a `const` in the same file, or built with spreads of such lists. Valid declarations in those forms no longer report "not declared" errors. When part of a list is imported, Warden does not claim that an entry is missing. An entry of a shared list is not reported as unused by a single trail.
