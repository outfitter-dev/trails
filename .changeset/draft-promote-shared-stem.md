---
'@ontrails/trails': patch
---

`trails draft promote` refuses to put a `.ts` and a `.tsx` file with the same name side by side, for example `view.tsx` beside an existing `view.ts`. An import of `./view.js` could then mean the other file. The error names both files, and nothing is written.
