---
'@ontrails/cli': minor
---

Breaking: a field whose name cannot be a flag, such as `my field`, now stops the CLI from being built, with an error that names the trail and the field. Before, the CLI built and offered a flag that could not be used, even for an optional field. Rename the field, or exclude the trail from the CLI surface.

Flag values now reach the field that declared them when its name is PascalCase or kebab-case, such as `URL` (`--u-r-l`) or `top-ten`. A kebab-case name with capitals, such as `Content-Type`, cannot be a flag and stops the build too.
