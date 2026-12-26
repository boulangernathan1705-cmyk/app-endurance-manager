-- DEV pilot (Lot 2): sync state, stable event mapping and persistent outbox for Google Agenda.
-- Strictly additive; does not alter 0139_google_agenda_oauth.sql or agenda_links.
CREATE TABLE google_agenda_sync_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  calendar_id TEXT,
  last_synced_at INTEGER,
  last_attempt_at INTEGER,
  status TEXT NOT NULL DEFAULT 'idle',
  last_error TEXT,
  reconnect_required INTEGER NOT NULL DEFAULT 0,
  synced_count INTEGER NOT NULL DEFAULT 0,
  pending_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE google_agenda_events (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_key TEXT NOT NULL,
  google_event_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, source_key)
);
CREATE INDEX google_agenda_events_user ON google_agenda_events(user_id);

CREATE TABLE google_agenda_outbox (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  queued_at INTEGER NOT NULL,
  last_error TEXT
);
CREATE INDEX google_agenda_outbox_due ON google_agenda_outbox(next_attempt_at);
