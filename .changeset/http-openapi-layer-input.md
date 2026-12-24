---
'@ontrails/http': patch
---

`deriveOpenApiSpec()` now builds each operation's parameters and request body from the route's input schema. Fields contributed by typed layers, including required ones, and the `trailVersion` field of a versioned trail appear in the document as the route accepts them. Pass the surface's `layers` in the options to include surface-scope layers.
