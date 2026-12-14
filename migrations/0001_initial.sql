PRAGMA foreign_keys = ON;

CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL,
  description TEXT NOT NULL
);
CREATE TABLE app_metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE import_sources (
  id INTEGER PRIMARY KEY,
  source_key TEXT NOT NULL UNIQUE,
  source_name TEXT NOT NULL,
  format TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  license_status TEXT NOT NULL,
  import_status TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE bible_translations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  language_code TEXT NOT NULL DEFAULT 'pt-BR',
  license_status TEXT NOT NULL,
  source_id INTEGER NOT NULL REFERENCES import_sources(id)
);
CREATE TABLE bible_books (
  id TEXT PRIMARY KEY,
  canonical_order INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  abbreviation TEXT NOT NULL UNIQUE,
  testament TEXT NOT NULL CHECK(testament IN ('OT','NT'))
);
CREATE TABLE bible_book_aliases (
  book_id TEXT NOT NULL REFERENCES bible_books(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  normalized_alias TEXT NOT NULL,
  PRIMARY KEY(book_id, normalized_alias)
);
CREATE INDEX idx_bible_aliases_normalized ON bible_book_aliases(normalized_alias);
CREATE TABLE bible_verses (
  translation_id TEXT NOT NULL REFERENCES bible_translations(id),
  book_id TEXT NOT NULL REFERENCES bible_books(id),
  chapter INTEGER NOT NULL CHECK(chapter > 0),
  verse INTEGER NOT NULL CHECK(verse > 0),
  text TEXT NOT NULL CHECK(length(trim(text)) > 0),
  PRIMARY KEY(translation_id, book_id, chapter, verse)
) WITHOUT ROWID;
CREATE INDEX idx_bible_verses_reference ON bible_verses(book_id, chapter, verse);
CREATE VIRTUAL TABLE bible_verses_fts USING fts5(
  translation_id UNINDEXED, book_id UNINDEXED, chapter UNINDEXED, verse UNINDEXED, text,
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TABLE song_collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_id INTEGER NOT NULL REFERENCES import_sources(id),
  source_version TEXT NOT NULL DEFAULT ''
);
CREATE TABLE songs (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES song_collections(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  normalized_title TEXT NOT NULL,
  content_hash TEXT NOT NULL DEFAULT '',
  UNIQUE(collection_id, number)
);
CREATE TABLE song_slides (
  id TEXT PRIMARY KEY,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position > 0),
  text TEXT NOT NULL,
  UNIQUE(song_id, position)
);
CREATE VIRTUAL TABLE songs_fts USING fts5(
  song_id UNINDEXED, title, lyrics, tokenize='unicode61 remove_diacritics 2'
);
CREATE TABLE source_pptx_slides (
  slide_number INTEGER PRIMARY KEY CHECK(slide_number > 0),
  blocks_json TEXT NOT NULL,
  plain_text TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  has_picture_shape INTEGER NOT NULL CHECK(has_picture_shape IN (0,1))
);
CREATE VIRTUAL TABLE source_pptx_slides_fts USING fts5(
  slide_number UNINDEXED, plain_text, tokenize='unicode61 remove_diacritics 2'
);
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);
CREATE TABLE import_history (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES import_sources(id),
  imported_at TEXT NOT NULL,
  status TEXT NOT NULL,
  summary_json TEXT NOT NULL
);

INSERT INTO app_metadata(key,value) VALUES
  ('database_role','portable_seed'),
  ('runtime_write_policy','copy_to_user_data_before_writing'),
  ('app_data_path_policy','Never write to the installed application directory; copy this database to the OS user data directory before mutations.'),
  ('content_license_gate','Bible and song collection redistribution rights are not yet confirmed.');
INSERT INTO schema_migrations(version,applied_at,description)
VALUES(1,'2026-12-14T00:00:00-03:00','Initial local schema for Bible, song catalog, imports, settings, and source slide staging.');
PRAGMA user_version = 1;
