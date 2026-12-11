---
'@ontrails/warden': patch
---

Add bounded AST flow-sensitive narrowing for mixed `Result | Raw` unions (nullish checks, primitive `typeof` guards, early exits, ternaries, and `v is Result<...>` type predicates) and bounded relative type-barrel re-export resolution for `@ontrails/core`'s `Result` type in `implementation-returns-result` and `no-redundant-result-error-wrap`.
