-- « Synchroniser mon agenda »: the personal address a pilot's phone or computer calendar reads (server/agenda.ts). It shows
-- his own races only, and is kept in clear because he adds it to another device later. Removed, it answers an empty
-- calendar for a while, so that his races leave his phone, then disappears.
CREATE TABLE agenda_links (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  -- Last reading by a calendar (kept once a day): the synchronisation is really on.
  read_at INTEGER,
  removed_at INTEGER
);
CREATE UNIQUE INDEX agenda_links_user ON agenda_links(user_id) WHERE removed_at IS NULL;
CREATE INDEX agenda_links_removed ON agenda_links(removed_at) WHERE removed_at IS NOT NULL;
