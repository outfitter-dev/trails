---
'@ontrails/trails': patch
---

`trails revise` and `trails deprecate` edit trail source by its syntax tree. They add the comma when the last property has none, mark the named version when its entry is on one line, and read past quotes and braces in comments. An edit that would not parse is refused and the file stays unchanged.
