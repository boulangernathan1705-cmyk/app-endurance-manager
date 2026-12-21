-- The streamer's planning: events prepared in advance, « Pas publié ». They live apart from events so that no list,
-- count or Discord message can show them before they are published (server/planning.mjs).
CREATE TABLE event_drafts (
 id TEXT PRIMARY KEY,
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 -- The same fields as POST /api/events; only the circuit may still be missing.
 data TEXT NOT NULL,
 -- First and last start (ms).
 starts_at INTEGER NOT NULL,
 last_start INTEGER NOT NULL,
 -- When it goes online by itself (ms); NULL: when someone publishes it.
 publish_at INTEGER,
 -- « Pas publié » told in the bell, the day before (ms).
 reminded_at INTEGER,
 version INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
CREATE INDEX event_drafts_community ON event_drafts(community_id, starts_at);
CREATE INDEX event_drafts_due ON event_drafts(publish_at) WHERE publish_at IS NOT NULL;
CREATE INDEX event_drafts_start ON event_drafts(starts_at);
