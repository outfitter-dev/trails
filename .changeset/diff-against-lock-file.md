---
'@ontrails/trails': patch
---

`trails diff --against trails.lock` reads the lock file. A target file that holds no TopoGraph, including a damaged `trails.lock` or `.json` file, returns a validation error that names the accepted targets.
