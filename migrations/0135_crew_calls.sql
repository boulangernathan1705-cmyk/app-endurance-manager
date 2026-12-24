-- « Chercher un pilote »: the message the bot posts for a crew with hours nobody drives (server/crew-calls.ts), one at a
-- time per crew. No foreign key on the crew nor the race: once one is deleted, its message must still be found to be removed.
CREATE TABLE crew_calls (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  crew_id TEXT NOT NULL,
  -- The pilots already in the crew when it was asked (JSON): the final message names those who came.
  members TEXT NOT NULL DEFAULT '[]',
  channel_id TEXT,
  message_id TEXT,
  content_hash TEXT NOT NULL DEFAULT '',
  -- A message being posted, so that two passes never post it twice.
  posting_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE UNIQUE INDEX crew_calls_open ON crew_calls(crew_id) WHERE closed_at IS NULL;
CREATE INDEX crew_calls_community ON crew_calls(community_id) WHERE closed_at IS NULL;
