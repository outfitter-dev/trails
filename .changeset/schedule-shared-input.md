---
'@ontrails/core': patch
---

`schedule()` accepts input that uses the same object or array in more than one place. It was refused as not JSON-serializable. Input that contains itself is still refused.
