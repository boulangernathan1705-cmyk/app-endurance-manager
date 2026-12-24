-- The bell outside the site (server/alerts.ts): a pilot switches on the private messages of the bot on Discord, or the
-- notifications of a phone or computer. Off for everyone at first; nothing else changes.
CREATE TABLE alert_channels (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('discord','push')),
  -- The private conversation on Discord, or the address the browser gave for this device.
  address TEXT NOT NULL UNIQUE,
  -- The keys of the browser, which alone can read what is sent (push only).
  p256dh TEXT,
  auth TEXT,
  -- The site it was switched on from: a copy of the database on the test site never writes to anyone.
  site TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX alert_channels_user ON alert_channels(user_id);
CREATE UNIQUE INDEX alert_channels_discord ON alert_channels(user_id) WHERE kind='discord';

-- What already left, so that nothing is said twice. Kept a day.
CREATE TABLE alert_sent (
  notification_id TEXT NOT NULL,
  channel_id TEXT NOT NULL REFERENCES alert_channels(id) ON DELETE CASCADE,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (notification_id, channel_id)
);
CREATE INDEX alert_sent_at ON alert_sent(sent_at);
CREATE INDEX alert_sent_channel ON alert_sent(channel_id);

-- The key the browsers recognise the site by, made by the site itself the first time.
CREATE TABLE alert_key (
  id INTEGER PRIMARY KEY CHECK (id=1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
