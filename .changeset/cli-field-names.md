---
'@ontrails/cli': patch
---

Pass flag values to the field that declared them when its name is PascalCase or kebab-case, such as `URL` (`--u-r-l`) or `top-ten`. A field whose name cannot be a flag is reported with its trail and name when the CLI is built.
