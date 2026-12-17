-- Per-pilot bell reminders (24 h before a start): tracks each pilot and the start time reminded so
-- late registrations and moved starts receive their reminder, and marks + notifications commit atomically.
-- The historical race_reminders table stays intact as a read-only bridge for starts already marked before rollout.
CREATE TABLE race_bell_reminders (
  event_id TEXT NOT NULL,
  departure_id TEXT NOT NULL,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, departure_id, community_id, user_id, starts_at)
);
CREATE INDEX race_bell_reminders_sent ON race_bell_reminders(sent_at);
