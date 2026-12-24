---
'@ontrails/core': patch
---

A resource config that holds a `Set`, `Map`, `RegExp`, function or non-finite number now gets its own singleton when that value differs. Before, such values were lost when the cache key was built, so two configs that differed only there shared the first instance. Sets, Maps and patterns are compared by content, and functions by identity.
