---
'@ontrails/core': patch
---

`retry` removes its abort listener when each delay ends. Before, every delay left one listener on the caller's signal, so a long-lived signal collected them.
