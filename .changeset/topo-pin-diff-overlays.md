---
'@ontrails/trails': patch
---

`trails topo pin` records the app's overlays and source fingerprint, as `trails compile` does, so Wayfinder still reports a compiled app as aligned after a pin.

`trails diff` includes the app's overlays in the current topo, so a diff right after `trails compile` no longer reports overlay trailheads as removed.
