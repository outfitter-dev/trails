---
'@ontrails/testing': patch
---

Use the same fixture permit policy in `testContracts`, `testExamples`, and `testAll`. Explicit permits take precedence, and strict mode requires callers to supply their own permits for scoped examples.
