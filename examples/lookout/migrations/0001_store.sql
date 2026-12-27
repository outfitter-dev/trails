CREATE TABLE IF NOT EXISTS "lookout.db.checks" (id TEXT PRIMARY KEY, entity TEXT NOT NULL, version INTEGER);
CREATE INDEX IF NOT EXISTS "lookout.db.checks.enabled_idx" ON "lookout.db.checks" (json_extract(entity, '$."enabled"'), id);
CREATE TABLE IF NOT EXISTS "lookout.db.incidents" (id TEXT PRIMARY KEY, entity TEXT NOT NULL, version INTEGER);
CREATE INDEX IF NOT EXISTS "lookout.db.incidents.checkId_idx" ON "lookout.db.incidents" (json_extract(entity, '$."checkId"'), id);
CREATE INDEX IF NOT EXISTS "lookout.db.incidents.status_idx" ON "lookout.db.incidents" (json_extract(entity, '$."status"'), id);
CREATE TABLE IF NOT EXISTS "lookout.db.notifications" (id TEXT PRIMARY KEY, entity TEXT NOT NULL, version INTEGER);
CREATE INDEX IF NOT EXISTS "lookout.db.notifications.incidentId_idx" ON "lookout.db.notifications" (json_extract(entity, '$."incidentId"'), id);
CREATE TABLE IF NOT EXISTS "lookout.db.probes" (id TEXT PRIMARY KEY, entity TEXT NOT NULL, version INTEGER);
CREATE INDEX IF NOT EXISTS "lookout.db.probes.checkId_idx" ON "lookout.db.probes" (json_extract(entity, '$."checkId"'), id);
