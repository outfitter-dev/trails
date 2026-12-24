---
'@ontrails/trails': patch
---

`trails release check` now counts deleted files, both paths of a moved file, and files with non-ASCII names when it derives changed files from Git. A branch that only deletes package source needs release intent like any other package change. The release pack check uses the same file list.
