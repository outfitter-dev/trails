---
'@ontrails/trails': patch
---

Let `trails create` be rerun in an app that an earlier release made.

The scaffold now writes Oxlint 1.93.0, and every release through 0.9.0 wrote 1.62.0. A rerun would have refused such an app with `Cannot reconcile the existing app package.json`. It now upgrades the version, as it already did for `@ontrails/*`, `@types/bun` and `@types/node`. A version that no earlier scaffold wrote is still refused, because the author chose it.
