-- Existing challenges and laps remain unchanged; new fields default to empty.
ALTER TABLE time_attack_challenges ADD COLUMN conditions TEXT NOT NULL DEFAULT '' CHECK(length(conditions)<=400);
ALTER TABLE time_attack_challenges ADD COLUMN announcement TEXT NOT NULL DEFAULT '' CHECK(length(announcement)<=1000);
ALTER TABLE time_attack_laps ADD COLUMN last_gain_ms INTEGER CHECK(last_gain_ms IS NULL OR last_gain_ms>0);

CREATE TABLE time_attack_announcement_settings (
 community_id TEXT PRIMARY KEY REFERENCES communities(id) ON DELETE CASCADE,
 channel_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
);
-- A claim is recorded before contacting Discord: a network interruption must never cause a duplicate.
CREATE TABLE time_attack_announcement_log (
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 month TEXT NOT NULL,
 sim TEXT NOT NULL,
 channel_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('sending','sent','error')),
 attempted_at INTEGER NOT NULL,
 message_id TEXT,
 PRIMARY KEY(community_id,month,sim)
);
