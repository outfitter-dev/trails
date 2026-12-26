---
'@ontrails/library': minor
---

Breaking: `runLibraryResult`, and the `call(id, …)` function of a compiled package, now reach the same trails as the rendered exports. A trail the library rendering leaves out (internal visibility, a draft, an activated trail, or one removed by `include` or `exclude`) returns `LibraryNotFoundError` instead of running. Reach such a trail through an exported trail that composes it. An internal trail named exactly in `include` is exported as before, so it stays callable; for a compiled package, that is the `include` it was compiled with. A trail that only lost its export name to another trail also stays callable by id, in a compiled package as long as the caller selects both.
