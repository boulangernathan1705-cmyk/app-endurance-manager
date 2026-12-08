-- Separate sporting changes from editorial changes without invalidating existing challenges.
ALTER TABLE time_attack_challenges ADD COLUMN sport_version INTEGER NOT NULL DEFAULT 1 CHECK(sport_version>0);
UPDATE time_attack_challenges SET sport_version=version;
