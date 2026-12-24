---
'@ontrails/store': patch
---

The JSON file store replaces a table file in one step, so a reader or an interrupted process never leaves or sees half a file. Overlapping connections to one directory also load one at a time. Before, a connection that finished loading late could replace newer rows and lose a committed write.
