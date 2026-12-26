---
'@ontrails/core': patch
---

A resource config that holds a `Set`, `Map`, `RegExp` or non-finite number now gets its own singleton when that value differs. Before, such values were lost when the cache key was built, so two configs that differed only there shared the first instance. Sets, Maps and patterns are compared by content. Functions are still not part of the comparison, so two configs that differ only in a callback share one instance.
