-- Monthly TDZ challenges, separated by community. One personal best per pilot and challenge.
CREATE TABLE time_attack_challenges (
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 month TEXT NOT NULL,
 sim TEXT NOT NULL,
 car TEXT NOT NULL CHECK(length(car) BETWEEN 1 AND 100),
 circuit TEXT NOT NULL CHECK(length(circuit) BETWEEN 1 AND 120),
 dlc INTEGER NOT NULL DEFAULT 0 CHECK(dlc IN (0,1)),
 description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=400),
 photo TEXT NOT NULL DEFAULT '' CHECK(length(photo)<=400000),
 version INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(community_id,month)
);
CREATE TABLE time_attack_laps (
 community_id TEXT NOT NULL,
 month TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 entry_id TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL,
 ms INTEGER NOT NULL CHECK(ms BETWEEN 1 AND 5999999),
 PRIMARY KEY(community_id,month,user_id),
 FOREIGN KEY(community_id,month) REFERENCES time_attack_challenges(community_id,month) ON DELETE CASCADE
);
CREATE INDEX time_attack_rank ON time_attack_laps(community_id,month,ms,entry_id);
