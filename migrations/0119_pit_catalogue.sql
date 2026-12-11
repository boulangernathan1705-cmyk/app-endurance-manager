-- Immutable public catalogue versions; publisher identity is never included in public JSON.
CREATE TABLE pit_catalogue_versions (
  revision INTEGER PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL,
  manifest TEXT NOT NULL,
  publisher_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
