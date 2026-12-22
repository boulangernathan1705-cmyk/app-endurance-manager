-- The planning is shared by the streamers of a community: each keeps his own channel there, and a prepared event says
-- who streams it (NULL: the one who prepared it).
CREATE TABLE streamer_profiles (
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL DEFAULT '',
 -- His channels: the usual one, then the other.
 stream_url TEXT NOT NULL DEFAULT '',
 stream_url_2 TEXT NOT NULL DEFAULT '',
 logo_url TEXT NOT NULL DEFAULT '',
 -- His usual hours, « HH:MM » in Paris time.
 stream_start TEXT NOT NULL DEFAULT '',
 stream_end TEXT NOT NULL DEFAULT '',
 updated_at INTEGER NOT NULL,
 PRIMARY KEY (community_id, user_id)
);
ALTER TABLE event_drafts ADD COLUMN streamer_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE event_drafts ADD COLUMN updated_by TEXT;
