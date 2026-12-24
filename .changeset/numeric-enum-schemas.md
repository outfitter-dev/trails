---
'@ontrails/core': minor
'@ontrails/cli': minor
---

Breaking: derived JSON Schema, field options, and CLI choices now describe every value of a multi-value literal and only the numbers of a numeric enum. Before, the schema listed only the first literal, and listed enum member names that the trail rejects. The CLI passes a numeric choice to the trail as a number.

If a trail uses either schema, run `trails compile` to refresh `trails.lock`. The corrected field can count as a breaking change, and then compile stops. Check that the report lists only these corrections, then run `trails compile --force`. The lock records the forced change, and Warden's `pending-force` rule reports it. A versioned trail that uses a numeric enum also gets a new version marker, so update calls that select that version by marker.
