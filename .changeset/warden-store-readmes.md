---
'@ontrails/drizzle': patch
'@ontrails/store': patch
'@ontrails/warden': patch
---

The package READMEs now cover what only each package owns, and link to the new Stores guide and the rewritten Warden guide for the steps. The store README says why `fixtures` on a table passed to `crud()` make the derived create example fail, and the Drizzle README says that an existing table is never altered.
