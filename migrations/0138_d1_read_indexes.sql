-- Index additifs pour éviter les scans complets sur l'agenda et les alertes (D5).
CREATE INDEX IF NOT EXISTS participants_user_id ON participants(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS alert_channels_site ON alert_channels(site, user_id, created_at);
