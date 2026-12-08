-- Optional circuit layout or rally stage; preserve all existing combo names and laps.
ALTER TABLE time_attack_challenges ADD COLUMN layout TEXT NOT NULL DEFAULT '';
