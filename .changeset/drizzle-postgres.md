---
'@ontrails/drizzle': minor
'@ontrails/store': patch
---

`@ontrails/drizzle/postgres` keeps a store in Postgres, through Drizzle and `pg`. `connectPostgres()` and `connectReadOnlyPostgres()` take a connection string, or a function that returns a `pg` pool or client. `renderPostgresSchemaSql()` renders the tables and indexes as a first migration. `pg` is an optional peer, needed only for this subpath. The store README names the new binding.
