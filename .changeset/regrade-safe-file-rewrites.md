---
'@ontrails/regrade': patch
---

Regrade leaves a file that is not valid UTF-8 unchanged and counts it under the new `not-utf8` skip reason. A governed file move to another directory also rewrites the moved module's own relative imports, and a `$` in a target name or replacement is kept as written.
