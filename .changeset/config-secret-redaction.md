---
'@ontrails/config': patch
---

Config reports now treat a field as secret wherever `secret()` is declared: on the field, on an enclosing object, or inside a readonly object, array, record, tuple, or union. `config.check` and `explain()` share one rule. Generated example files, `.env.example`, JSON Schema, and field descriptions leave out the default of a secret field.

Fields inside a `.readonly()` object are now reported one by one, for example `db.host`, and their `env()` bindings apply.
