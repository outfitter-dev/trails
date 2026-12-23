---
'@ontrails/warden': minor
---

Add two error rules for dry run. `dry-run-direct-write` reports a trail whose dry run comes from its resources but that writes files, starts processes, or sends requests itself. `undeclared-dry-run-read` reports a trail that reads `ctx.dryRun` without supporting dry run. Both run with the topo-aware rules, because they need the app's topo, and follow the implementation and its detours into the project files they import. In a workspace, each app's files are checked against that app's own topo.
