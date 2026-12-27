---
'@ontrails/regrade': patch
---

Regrade leaves a file that is not valid UTF-8 unchanged. When the file holds something the run would change, it goes to review with the reason `not-utf8`, and the completion gate stays open until the file is converted, edited, or excluded. Otherwise it counts under the new `not-utf8` skip reason. A governed file move to another directory also rewrites the moved module's own relative imports, sending one it cannot place to review until it names a file again, and a `$` in a target name or replacement is kept as written.
