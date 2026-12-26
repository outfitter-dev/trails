---
'@ontrails/config': patch
---

`checkConfig()` and `config.check` accept an absent optional object, a null nullable object, and an absent object that has a default. Before, they reported its fields as missing and the config as invalid, although it resolved. They also accept an absent field whose default sits under another wrapper, such as `.readonly()` or a transform, and field descriptions no longer call it required. A null or a value of another type in place of an object that does not allow it is reported as invalid at the object's own path. They now also report what only a whole object can reject, such as an unknown key of a strict object or a `.refine()` across its fields, at the object's own path and without its values.
