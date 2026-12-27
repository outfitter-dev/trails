---
'@ontrails/warden': patch
---

Project rules can now be class instances. A source rule that throws no longer ends the run: Warden reports an error that names the rule and the file, and the other rules still run.
