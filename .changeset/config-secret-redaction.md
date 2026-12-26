---
'@ontrails/config': minor
---

Breaking: config reports and generated files treat a field as secret wherever `secret()` is declared: on the field, on an enclosing object, or inside a readonly object, array, record, tuple, or union. `config.check` and `explain()` share one rule. Generated example files, `.env.example`, JSON Schema, and `deriveConfigFields()` no longer show the default of a secret field; an example file comments the field out, and JSON leaves it out, so the default still applies. Apply `secret()` to an object after `.strict()`, `.extend()`, `.partial()`, or `.pick()`, which return a new schema without the mark. If you read a secret's default from any of these, read it from the schema or the resolved config instead.

Fields inside a `.readonly()` object are now reported one by one, for example `db.host` instead of `db`, and their `env()` bindings apply. Update code that looks up the whole object in a report, and check that no environment variable you already set now overrides such a field.
