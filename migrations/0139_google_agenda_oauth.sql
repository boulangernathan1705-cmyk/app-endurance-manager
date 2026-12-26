-- DEV pilot: temporary OAuth state and encrypted refresh grant. No events written to Google in this first lot.
CREATE TABLE google_agenda_oauth_states (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL,
  state_hash TEXT NOT NULL UNIQUE,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX google_agenda_oauth_expiry ON google_agenda_oauth_states(expires_at);
CREATE TABLE google_agenda_connections (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  refresh_cipher TEXT NOT NULL,
  connected_at INTEGER NOT NULL
);
