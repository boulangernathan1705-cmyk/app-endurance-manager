-- Synchronisation officielle Le Mans Ultimate (endurances equipe, championnat equipe et programme solo hebdomadaire).
-- Toutes les tables sont purement additives et ne modifient aucune donnee existante.

INSERT OR IGNORE INTO users(id, name, role, created_at) VALUES('system:lmu', 'Le Mans Ultimate', 'organizer', 0);

CREATE TABLE lmu_imports (
  community_id TEXT NOT NULL,
  external_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  source_snapshot TEXT,
  source_identity TEXT,
  source_metadata TEXT,
  reconcile_token TEXT,
  PRIMARY KEY (community_id, external_id)
);
CREATE UNIQUE INDEX lmu_imports_identity ON lmu_imports(community_id, source_identity) WHERE source_identity IS NOT NULL;
CREATE INDEX lmu_imports_event ON lmu_imports(event_id);

CREATE TABLE lmu_sync_config (
  id INTEGER PRIMARY KEY CHECK(id=1),
  discord_channel_id TEXT NOT NULL DEFAULT '',
  season_forum_url TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT INTO lmu_sync_config(id, discord_channel_id, season_forum_url, updated_at) VALUES(1, '', '', 0);

CREATE TABLE lmu_sync_sources (
  name TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  etag TEXT,
  saved_at INTEGER NOT NULL
);

CREATE TABLE lmu_sync_lock (
  id INTEGER PRIMARY KEY CHECK(id=1),
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
INSERT INTO lmu_sync_lock(id, token, expires_at) VALUES(1, '', 0);

CREATE TABLE lmu_sync_runs (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL
);
CREATE INDEX lmu_sync_runs_recent ON lmu_sync_runs(mode, started_at DESC);

CREATE TABLE lmu_sync_conflicts (
  source_key TEXT PRIMARY KEY,
  event_id TEXT,
  name TEXT NOT NULL,
  details TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX lmu_sync_open_conflicts ON lmu_sync_conflicts(resolved_at, updated_at DESC);

CREATE TABLE lmu_weekly_solo (
  week_start TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
