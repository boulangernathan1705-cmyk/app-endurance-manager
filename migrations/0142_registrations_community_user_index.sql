-- Speed up streamCrews() lookup (server/stream-crew.ts) so a stream only reads the streamer's registrations
-- in that community instead of scanning every registration in the community via registrations_community.
CREATE INDEX IF NOT EXISTS registrations_community_user
  ON registrations(community_id, user_id, created_at)
  WHERE user_id IS NOT NULL;
