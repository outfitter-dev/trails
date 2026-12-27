---
'@ontrails/regrade': patch
---

Fix file moves for modules that an earlier run already moved. Their imports are now read from where the module is: a file that moves later is followed and listed in the preview, and a correct import is no longer pointed at a file of the same name from the old directory. A path written in a JSX attribute uses entities instead of a backslash, so the file stays valid. An import of the root package's entry or of a `.node` addon is no longer sent to review.
