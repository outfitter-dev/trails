---
'@ontrails/config': minor
---

Breaking: a blank environment variable bound to a number or boolean field now counts as unset. Before, `PORT=` resolved to port 0 and `DEBUG=` failed validation. If you relied on a blank value to mean 0, set `0` explicitly. An empty string stays a value for string fields.
