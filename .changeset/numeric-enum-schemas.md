---
'@ontrails/core': patch
'@ontrails/cli': patch
---

Describe every value of a multi-value literal and only the numbers of a numeric enum in derived JSON Schema, field options, and CLI choices. Before, the schema listed only the first literal, and listed enum member names that the trail rejects. The CLI passes a numeric choice to the trail as a number. If a trail uses either schema, run `trails compile` to refresh `trails.lock`. A versioned trail that uses a numeric enum also gets a new version marker.
