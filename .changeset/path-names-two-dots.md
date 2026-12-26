---
'@ontrails/core': patch
---

`securePath`, `isPathSafe`, `deriveSafePath` and `isInsideWorkspace` accept file and directory names that begin with two dots, such as `..cache`. Before, they were refused as if they left the base directory. The parent directory and anything under it are still refused.
