---
'@ontrails/trails': patch
---

`trails add trail` writes source that loads for every ID it accepts. An ID that is a reserved word, such as `delete`, exports `deleteTrail`. An ID whose file would be a test or declaration file, such as `_draft.test`, is refused, as `add signal` and `add resource` already do.
