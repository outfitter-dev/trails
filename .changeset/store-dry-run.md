---
'@ontrails/store': minor
'@ontrails/drizzle': minor
---

Support dry run in the JSON file and Drizzle SQLite stores. CRUD trails, and any trail that writes only through these stores, offer `--dry-run` with no declaration. A dry run reads real rows, sees its own changes, and leaves the stored data alone. The Drizzle store works on an in-memory copy of the database, which also covers its `query()` handle. Read-only Drizzle resources are marked `access: 'readonly'`.

Breaking: neither store creates its file when the resource is created. The JSON file store writes a table's file on its first change. `connectDrizzle` creates the database, its schema and its `seed` rows on the first query, so a schema or seed problem surfaces there. Creating the resource still fails when the path can't be used.
