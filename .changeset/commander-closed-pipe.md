---
'@ontrails/commander': patch
---

Finish quietly when the program reading a command's output stops early, as in `myapp list | head`. Before, the command printed an `EPIPE` stack trace.
