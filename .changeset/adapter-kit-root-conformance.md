---
'@ontrails/adapter-kit': patch
---

The adapter check no longer counts a subpath adapter's contract test as proof for the adapter at the package root. A package whose root and subpath adapters share a target needs a test for each.
