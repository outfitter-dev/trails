---
'@ontrails/config': patch
'@ontrails/trails': patch
'@ontrails/warden': patch
---

`trails create` with a new directory inside a configured app now scaffolds the project there. Commands run from that project act on it, not on the surrounding app, and `trails create` says so. Before, `trails compile` there wrote the surrounding app's lock. Pass `--app <id>` to act on the surrounding app. Inside a workspace but outside every configured app, it names the workspace and the ways forward, whether or not the directory exists yet. The `warden` binary follows the same rule, which `findNestedTrailsProjectRoot()` from `@ontrails/config/workspace` exposes.
