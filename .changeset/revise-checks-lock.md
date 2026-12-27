---
'@ontrails/trails': patch
---

`trails revise` stops when the trail's schemas changed since the last compile. It copies the schemas in the source into the entry for the old version, so running it after an edit used to save the new contract as the old one. The error lists the changes and says what to do.
