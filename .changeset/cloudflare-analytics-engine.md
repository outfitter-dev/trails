---
'@ontrails/cloudflare': patch
'@ontrails/core': patch
'@ontrails/deploy': patch
'@ontrails/observability': patch
---

A Worker can record each trail run in Cloudflare Analytics Engine. Add `analytics: { binding: 'ANALYTICS' }` to the host value: the Worker then writes the trail's ID, status, error category, surface and duration as one data point, and `fromTrailsLock` and `wranglerFromTrailsLock` declare the dataset. `trails deploy check` reports a missing binding.

`addTraceSink` in `@ontrails/core` adds a sink beside the one from `registerTraceSink` and returns a function that removes it.
