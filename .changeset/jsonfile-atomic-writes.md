---
'@ontrails/store': patch
---

The JSON file store replaces a table file in one step, so a reader or an interrupted process never leaves or sees half a file. A table file that cannot be replaced that way, such as one in a read-only directory or mounted on its own, is still written in place. The replaced file belongs to the user that runs the process. Overlapping connections to one directory also load one at a time. Before, a connection that finished loading late could replace newer rows and lose a committed write.
