---
'@ontrails/topography': minor
'@ontrails/trails': minor
---

**Breaking:** `trails wayfind --overview` and the `wayfind.overview` trail no longer return `counts.surfaces`. The lock does not record which surfaces an app's entry files open, so the count was 0 for most apps that had some. `counts.trailheads` is unchanged, and `wayfind.surfaces` still lists the surfaces the lock does record.
