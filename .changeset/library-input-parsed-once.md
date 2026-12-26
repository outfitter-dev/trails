---
'@ontrails/library': patch
---

Parse library input once. A trail or layer whose input schema transforms values received them transformed twice through `surface()` and `runLibraryResult()`. A call that selects an earlier `version` is now checked against that version's input instead of the current one. Layer input is checked and passed on for such a call too, also when the version is part of the id, as in `note.list@1`. If that version declares a field with the same name as a layer field, the layer field takes a prefixed name, such as `auditReason`.
