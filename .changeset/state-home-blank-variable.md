---
'@ontrails/core': patch
---

A blank `TRAILS_STATE_HOME` or `XDG_STATE_HOME` counts as unset. An empty value used to put the Trails state store in the current directory. A relative `XDG_STATE_HOME` is now ignored, as the XDG specification asks; a relative `TRAILS_STATE_HOME` is still resolved against the current directory.
