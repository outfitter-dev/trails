---
'@ontrails/warden': minor
'@ontrails/regrade': patch
'@ontrails/source': patch
'@ontrails/topography': patch
---

Warden has a new `shape-clone` rule. It warns when modules of different published packages export the same object type or Zod object schema, under any name. Field names, optional fields and types must all match. The rule runs only in the Trails repository, like `duplicate-exported-symbol`.

`WardenFixEdit`, `TopoGraphOverlayRegistration`, `CollectedSource` and `SkippedSource` are now aliases of the `SourceEdit`, `Overlay`, `CollectedSourceFile` and `SkippedSourceEntry` types they copied. Their fields are unchanged.
