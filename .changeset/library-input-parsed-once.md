---
'@ontrails/library': patch
---

Parse library input once. A trail or layer whose input schema transforms values received them transformed twice through `surface()` and `runLibraryResult()`. A call that selects an earlier `version` is now checked against that version's input instead of the current one.
