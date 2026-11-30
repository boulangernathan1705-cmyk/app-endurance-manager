-- Preserve all existing combos, photos, versions and personal bests.
-- Rebuild the parent and child together, using the old combo's simulator for each lap.
CREATE TABLE time_attack_challenges_v2 (
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 month TEXT NOT NULL, sim TEXT NOT NULL,
 car TEXT NOT NULL CHECK(length(car) BETWEEN 1 AND 100),
 circuit TEXT NOT NULL CHECK(length(circuit) BETWEEN 1 AND 120),
 dlc INTEGER NOT NULL DEFAULT 0 CHECK(dlc IN (0,1)),
 description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=400),
 photos TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(photos) AND json_array_length(photos)<=4 AND length(photos)<=1600020),
 logo TEXT NOT NULL DEFAULT '' CHECK(length(logo)<=100000),
 version INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(community_id,month,sim)
);
INSERT INTO time_attack_challenges_v2(community_id,month,sim,car,circuit,dlc,description,photos,version)
 SELECT community_id,month,sim,car,circuit,dlc,description,
 CASE WHEN photo='' THEN '[]' ELSE json_array(photo) END,version FROM time_attack_challenges;
CREATE TABLE time_attack_laps_v2 (
 community_id TEXT NOT NULL, month TEXT NOT NULL, sim TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 entry_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 ms INTEGER NOT NULL CHECK(ms BETWEEN 1 AND 5999999),
 PRIMARY KEY(community_id,month,sim,user_id),
 FOREIGN KEY(community_id,month,sim) REFERENCES time_attack_challenges_v2(community_id,month,sim) ON DELETE CASCADE
);
INSERT INTO time_attack_laps_v2(community_id,month,sim,user_id,entry_id,name,ms)
 SELECT l.community_id,l.month,c.sim,l.user_id,l.entry_id,l.name,l.ms
 FROM time_attack_laps l JOIN time_attack_challenges c ON c.community_id=l.community_id AND c.month=l.month;
DROP TABLE time_attack_laps;
DROP TABLE time_attack_challenges;
ALTER TABLE time_attack_challenges_v2 RENAME TO time_attack_challenges;
ALTER TABLE time_attack_laps_v2 RENAME TO time_attack_laps;
CREATE INDEX time_attack_rank ON time_attack_laps(community_id,month,sim,ms,entry_id);
