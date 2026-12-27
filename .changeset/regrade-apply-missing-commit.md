---
'@ontrails/trails': patch
---

`trails regrade apply` in a directory without a Git commit now reports a validation error that names the missing commit, instead of an internal error. It still leaves the source untouched.
