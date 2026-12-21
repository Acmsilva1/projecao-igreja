CREATE TABLE IF NOT EXISTS standby_notices (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('image', 'text')),
  content_text TEXT,
  mime_type TEXT,
  image_data BLOB,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_standby_notices_order ON standby_notices(sort_order, title);
