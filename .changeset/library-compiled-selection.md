---
'@ontrails/library': patch
---

Keep the `include` and `exclude` you pass to `compile()` in the generated package, so an export name calls the trail it was compiled for. The package gains a `src/selection.ts` file when either option is set; regenerate packages that use them. `compile()` now refuses `layers`, which it used to accept and leave out of the package.
