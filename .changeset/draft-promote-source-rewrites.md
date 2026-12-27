---
'@ontrails/source': minor
'@ontrails/trails': patch
---

`trails draft promote` updates relative imports of a renamed file in `.ts` and `.tsx` files, whichever of these extensions they use: `.js`, `.ts`, `.jsx`, `.tsx`, or none. It leaves `node_modules`, `dist`, and `.git` directories alone at any depth, and accepts only an established ID for `--to-id`: segments of letters, digits, `_`, or `-`, joined by `.`, `/`, or `:`. Promotion, `trails revise`, and `trails deprecate` stop before writing when a file they must edit is not valid UTF-8, and keep a byte order mark.

`@ontrails/source` exports `decodeSourceText`, which returns null for bytes that are not valid UTF-8.
