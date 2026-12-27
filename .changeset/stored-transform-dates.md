---
'@ontrails/store': patch
---

A date that a schema passes to a transform, such as `z.date().transform((date) => date)`, comes back from a D1 or SQLite store as a date again instead of as text. Reading a row now runs only the transform itself on the saved value, not the schemas in front of it, so this also works when those would no longer accept their own result.
