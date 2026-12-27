---
'@ontrails/store': patch
---

A date that a schema passes to a transform, such as `z.date().transform((date) => date)`, comes back from a D1 or SQLite store as a date again instead of as text. Reading a row now runs only the transform itself on the saved value, not the schemas in front of it, so this also works when those would no longer accept their own result. A write saves exactly what the schema returned: it no longer passes the new values through the code that reads saved rows.

If a D1 table's identity field has a transform that changes its own result, such as one that adds a prefix, the released version applied it twice. Rows saved then keep the identity they have, and the same input now gives the identity with the transform applied once. Rename those rows before you upgrade if you look them up or insert them again by the original input.
