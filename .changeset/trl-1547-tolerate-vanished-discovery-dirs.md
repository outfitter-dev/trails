---
'@ontrails/config': patch
---

Eliminate the existence-check race in boundary path canonicalization so unrelated directories vanishing during discovery recover through their canonical parent without failing valid targets.
