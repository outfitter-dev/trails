---
'@ontrails/core': minor
'@ontrails/cli': minor
'@ontrails/http': patch
---

Breaking: derived JSON Schema now lists every value of a multi-value literal, and JSON Schema, field options, and CLI choices list only the numbers of a numeric enum. Before, the schema listed only the first literal, and listed enum member names that the trail rejects. The CLI passes a numeric choice to the trail as a number, and the HTTP query reader converts the values of a multi-value literal when all of them are numbers, booleans, or strings, or when plain text is mixed with one other kind.

If a trail uses either schema, run `trails compile` to refresh `trails.lock`. The corrected field can count as a breaking change, and then compile stops. Check that the report lists only these corrections, then run `trails compile --force`. The lock records the forced change, and Warden's `pending-force` rule reports it. A versioned trail that uses a numeric enum also gets a new version marker, so update calls that select that version by marker.
