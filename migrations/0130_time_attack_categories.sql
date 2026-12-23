-- A challenge can be split into categories: one ranking each, and one personal best per pilot and category.
-- Every existing challenge keeps its single ranking (no category), and every lap is preserved.
ALTER TABLE time_attack_challenges ADD COLUMN categories TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(categories) AND json_type(categories)='array' AND length(categories)<=400);
CREATE TABLE time_attack_laps_v3 (
 community_id TEXT NOT NULL, month TEXT NOT NULL, sim TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 category TEXT NOT NULL DEFAULT '',
 entry_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 ms INTEGER NOT NULL CHECK(ms BETWEEN 1 AND 5999999),
 last_gain_ms INTEGER CHECK(last_gain_ms IS NULL OR last_gain_ms>0),
 PRIMARY KEY(community_id,month,sim,user_id,category),
 FOREIGN KEY(community_id,month,sim) REFERENCES time_attack_challenges(community_id,month,sim) ON DELETE CASCADE
);
INSERT INTO time_attack_laps_v3(community_id,month,sim,user_id,entry_id,name,ms,last_gain_ms)
 SELECT community_id,month,sim,user_id,entry_id,name,ms,last_gain_ms FROM time_attack_laps;
DROP TABLE time_attack_laps;
ALTER TABLE time_attack_laps_v3 RENAME TO time_attack_laps;
CREATE INDEX time_attack_rank ON time_attack_laps(community_id,month,sim,category,ms,entry_id);
-- January 2027 on LMU was prepared as « HYPERCARS & LMP2 & GT3 » (Nathan, 2026-12-23): split it, as long as nobody has a lap.
UPDATE time_attack_challenges SET categories='["Hypercar","LMP2","GT3"]',car='Hypercar, LMP2, GT3',world_record_tdz_driver='',world_record_ms=NULL,
 version=version+1,sport_version=sport_version+1
 WHERE month='2027-01' AND sim='lmu' AND upper(car) LIKE 'HYPERCAR%LMP2%GT3%'
 AND NOT EXISTS(SELECT 1 FROM time_attack_laps l WHERE l.community_id=time_attack_challenges.community_id AND l.month=time_attack_challenges.month AND l.sim=time_attack_challenges.sim);
