---
'@ontrails/store': patch
---

Fix two JSON file store definitions that open the same table in one process. Each connection now fills defaults and reads stored dates by its own schema. Before, the second connection used the first definition's schema.
