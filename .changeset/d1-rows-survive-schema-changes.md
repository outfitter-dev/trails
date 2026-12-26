---
'@ontrails/cloudflare': patch
---

Update D1 store rows after the store schema changes. Before, adding a field with a default, removing a field, or reordering fields made every `upsert` of an existing row fail with a conflict or a repeated-concurrent-writes error, even with no other writer.
