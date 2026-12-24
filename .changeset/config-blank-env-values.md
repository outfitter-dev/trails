---
'@ontrails/config': patch
---

A blank environment variable bound to a number or boolean field now counts as unset. Before, `PORT=` resolved to port 0 and `DEBUG=` failed validation. An empty string stays a value for string fields.
