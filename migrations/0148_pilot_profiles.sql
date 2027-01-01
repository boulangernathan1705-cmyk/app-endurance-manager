-- Pilot profiles (Tour 1 & Tour 2 decisions, 2027-01-01):
-- Basic paddock identity editable by the pilot, without race stats, lap times, or LMU in-game name.
CREATE TABLE IF NOT EXISTS pilot_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  simulators TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(simulators)),
  preferred_categories TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(preferred_categories)),
  preferred_cars TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(preferred_cars)),
  usual_slots TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(usual_slots)),
  bio TEXT NOT NULL DEFAULT '',
  channel_url TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);
