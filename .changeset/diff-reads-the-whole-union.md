---
'@ontrails/topography': patch
'@ontrails/trails': patch
---

Rate union changes in `trails diff` by what the whole union accepts, and reject a damaged saved graph with a clear error.

A `boolean` restated as `true | false` is no longer breaking. Neither is a new array member whose items another array member already accepts. The same holds for one member that replaces several and accepts all they did. A default on a union member that another member already covers, or on a field inside it, is now reported when it is added, changed or removed, as `default changed`.

`trails diff` returns a validation error when the committed `trails.lock` is damaged, also with no target or with `--against saved`. A `.json` or `topo.lock` target is checked against the full TopoGraph schema, so a file with malformed entries is refused with the entry named instead of failing with a `TypeError`. `@ontrails/topography` exports that schema as `topoGraphSchema`.
