CREATE TABLE IF NOT EXISTS song_illustrated_slides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position > 0),
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER NOT NULL DEFAULT 1920,
  height INTEGER NOT NULL DEFAULT 1080,
  UNIQUE(song_id, position)
);

CREATE INDEX IF NOT EXISTS idx_song_illustrated_slides_song ON song_illustrated_slides(song_id);
CREATE INDEX IF NOT EXISTS idx_song_illustrated_slides_sha256 ON song_illustrated_slides(sha256);
