---
'@ontrails/trails': patch
---

`trails create` with a new directory inside a configured app now scaffolds the project there. Run that project's commands with `--root-dir .`, because the surrounding app still owns the directory. Inside a workspace but outside every configured app, it names the workspace and the ways forward, whether or not the directory exists yet.
