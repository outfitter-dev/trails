---
'@ontrails/core': patch
---

A version reference made only of digits that matches the markers of several versions is now reported as `AmbiguousError`, as it is for any other marker prefix. It was reported as `VersionNotSupportedError`.
