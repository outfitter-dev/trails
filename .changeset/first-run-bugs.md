---
'@ontrails/http': patch
'@ontrails/trails': patch
---

`trails run <id>` and `trails run <id> '{}'` now run a trail whose input has no required fields, and name the missing fields of one that has some. An HTTP surface without a permit resolver names each protected trail once, and no longer refuses to start because of a protected trail that only a schedule, a signal or a queue runs.
