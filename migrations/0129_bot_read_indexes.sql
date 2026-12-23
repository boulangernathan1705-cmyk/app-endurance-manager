-- The bot looks every few minutes for work which is rarely there: these indexes hold only the rows still open,
-- so a turn with nothing to do no longer reads every message ever published.
CREATE INDEX discord_open_weeks_by_community
ON discord_recap_publications(community_id, checked_at)
WHERE closed_at IS NULL AND event_id LIKE 'week:%' AND message_id IS NOT NULL;
CREATE INDEX discord_open_threads
ON discord_recap_publications(members_checked_at)
WHERE in_thread=1 AND channel_id IS NOT NULL AND message_id IS NOT NULL AND closed_at IS NULL;
-- The bell counts the unread notifications only.
CREATE INDEX notifications_unread ON notifications(user_id) WHERE read_at IS NULL;
