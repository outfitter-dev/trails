---
'@ontrails/config': patch
---

Config fields, provenance, checks and generated files handle an object schema that contains itself. The inner object is described as one field, and a generated example comments it out. Before, reading such a schema never finished or ran out of stack.
