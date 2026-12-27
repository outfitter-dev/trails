---
'@ontrails/warden': patch
---

The `warden-rules-use-ast` rule reports a raw syntax-tree field cast as an error instead of a warning. The rule only checks Warden's own rule source, so apps see no change.
