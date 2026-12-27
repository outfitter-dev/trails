---
'@ontrails/trails': patch
---

`trails create` and `trails add surface` are over a second faster. They no longer load TypeScript's library and `@types` files to check whether a project allows top-level `await`.
