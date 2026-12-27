---
'@ontrails/drizzle': patch
---

An enum of numbers is kept in a number column, so its rows can be read back. It used to be kept as text, which no read accepted. An enum that mixes text and numbers is refused. Seed rows that refer to other rows of the same table can now be listed in any order. A row whose optional field was left out can be read back.
