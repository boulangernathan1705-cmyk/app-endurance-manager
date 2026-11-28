-- One private preference per organiser and community; event snapshots remain independent.
CREATE TABLE event_stream_preferences (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stream_url TEXT NOT NULL DEFAULT '',
  streamer_name TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (community_id,user_id)
);
