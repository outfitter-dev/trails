---
'@ontrails/source': patch
---

`applySourceEdits` returns the right text when edits share an offset. An insertion and a replacement that start at the same offset are both applied, in either listing order, with the insertion first. Insertions at one offset keep the order they were given in; they came out reversed before. `validateSourceEdits` orders edits by start and then by end.
