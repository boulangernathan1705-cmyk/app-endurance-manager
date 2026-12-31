-- Add token_hash to agenda_links for hashed lookup while keeping token during transition
-- so existing phone/computer calendar subscriptions continue to work seamlessly.
ALTER TABLE agenda_links ADD COLUMN token_hash TEXT;
CREATE INDEX IF NOT EXISTS agenda_links_hash ON agenda_links(token_hash) WHERE token_hash IS NOT NULL;
