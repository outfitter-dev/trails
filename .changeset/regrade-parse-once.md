---
'@ontrails/regrade': minor
---

Regrade parses each source file once for a whole transition instead of once per rename, and skips files that cannot contain the old name. A dry run of a transition with about 100 renames over this repository went from about 8 minutes to 1. The reports are unchanged.

`createAstRewriteClass` accepts `mayMatch(source)`. Return false when nothing in the file can match, and Regrade skips the walk but still reports a file it cannot parse. Visitors must not change the nodes they receive, because later classes read the same tree.
