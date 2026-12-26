---
'@ontrails/library': minor
---

Breaking: `compile()` now refuses `layers`, which it used to accept and leave out of the package. Attach them to the topo or the trail instead.

The `include` and `exclude` you pass to `compile()` are now kept in the generated package, so an export name calls the trail it was compiled for. Regenerate your packages; they gain a `src/selection.ts` file. Callers of `createClient` and `call(id, …)` can narrow the compiled trails with their own `include` and `exclude`, but cannot add to them, also in a package compiled without either option. The new `deriveLibrarySelection` export does the same for a client you build yourself.
