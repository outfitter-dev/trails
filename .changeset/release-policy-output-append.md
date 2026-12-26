---
'@ontrails/trails': patch
---

The release policy command appends its step outputs to the `GITHUB_OUTPUT` file. It replaced the file, which dropped any output the same workflow step had written before it ran.
