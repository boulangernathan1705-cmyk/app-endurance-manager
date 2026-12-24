-- Logo of a community's solo events, sent by its admins (Administration → Apparence). Without one, the site's « EVENT SOLO ».
-- Resized by the browser before it is sent (512 × 512, transparent, WebP or PNG).
CREATE TABLE community_event_logos (
  community_id TEXT PRIMARY KEY REFERENCES communities(id) ON DELETE CASCADE,
  image BLOB NOT NULL CHECK (length(image) BETWEEN 1 AND 600000),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg', 'image/png')),
  updated_at INTEGER NOT NULL
);
