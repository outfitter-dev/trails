---
'@ontrails/config': patch
---

`checkConfig()` and `config.check` accept an absent optional object, a null nullable object, and an absent object that has a default. Before, they reported its fields as missing and the config as invalid, although it resolved. A value of the wrong type in place of an object is reported as invalid at the object's own path.
