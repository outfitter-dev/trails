---
'@ontrails/library': minor
---

Breaking: `runLibraryResult`, and the `call(id, …)` function of a compiled package, now reach the same trails as the rendered exports. A trail the library rendering leaves out (internal visibility, a draft, an activated trail, or one removed by `include` or `exclude`) returns `LibraryNotFoundError` instead of running. Reach such a trail through an exported trail that composes it. An internal trail named exactly in `include` is exported as before, so it stays callable. A trail that only lost its export name to another trail also stays callable by id.

A compiled package now keeps the `include` and `exclude` it was compiled with. Before, its runtime rendered the topo without them, so an internal trail included at compile time failed to load and `call(id, …)` reached trails the package left out. A caller can narrow it with its own `exclude`; a non-empty `include` from the caller replaces the compiled one. Compile the package again to get this.
