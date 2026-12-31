-- D4: remember when a pilot chose "Ne plus me le demander" on the alerts discovery window.
ALTER TABLE users ADD COLUMN alerts_prompt_dismissed INTEGER NOT NULL DEFAULT 0;
