---
'@ontrails/core': patch
---

Several processes can open a new Trails state database at the same moment. Before, one of them could fail with `database is locked` while the database was being created or a subsystem schema was being migrated. `openWriteTrailsDb` now tries again while the database is busy, and `ensureSubsystemSchema` takes the write lock before it reads the version it is about to migrate.
