---
'@ontrails/topography': minor
---

**Breaking:** `activationSources` on a stored trail (`store.trails.get(id)`) now has the same shape as in `trails survey`: a list of sources with `id`, `key` and `kind` at the top level.

To upgrade, read `source.id` instead of `entry.source.id`. Read the `where` and `meta` that a trail adds to a source from `activationEdges`. `trails.lock` and the saved `TopoGraph` do not change, so there is nothing to recompile.
