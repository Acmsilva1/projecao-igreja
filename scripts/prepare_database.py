"""Validate the supplied content and build the portable SQLite seed database.

Requires Python 3 and python-pptx. Run from the repository root:
    python scripts/prepare_database.py
"""
from __future__ import annotations

import hashlib
import argparse
import json
import re
import sqlite3
import unicodedata
from pathlib import Path

from pptx import Presentation


ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "data" / "projecao.sqlite"
MIGRATION = ROOT / "migrations" / "0001_initial.sql"
BIBLE_PATH = ROOT / "Biblia.json"
PPTX_PATH = ROOT / "Coletânea - Edição 2027 Projeção Oficial.pptx"
MARKER = re.compile(r"\s*(\d{2,3})\s*[–-]\s*(.+?)\s*")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def normalize(value: str) -> str:
    return "".join(
        char
        for char in unicodedata.normalize("NFKD", value.casefold())
        if not unicodedata.combining(char)
    )


def validate_bible() -> tuple[list[dict], int]:
    data = json.loads(BIBLE_PATH.read_text(encoding="utf-8-sig"))
    if not isinstance(data, list) or len(data) != 66:
        raise ValueError("Biblia.json must contain the 66 books as a JSON list")

    names: set[str] = set()
    abbreviations: set[str] = set()
    total = 0
    for book in data:
        if set(book) != {"abbrev", "name", "chapters"}:
            raise ValueError(f"Unexpected fields in book record: {book!r}")
        name = book["name"].strip()
        abbreviation = book["abbrev"].strip().lower()
        if not name or not abbreviation:
            raise ValueError("Empty book name or abbreviation")
        if name.casefold() in names or abbreviation in abbreviations:
            raise ValueError(f"Duplicate Bible book: {name} ({abbreviation})")
        names.add(name.casefold())
        abbreviations.add(abbreviation)
        if not book["chapters"]:
            raise ValueError(f"No chapters for {name}")
        for chapter_no, chapter in enumerate(book["chapters"], start=1):
            if not isinstance(chapter, list) or not chapter:
                raise ValueError(f"Empty/invalid chapter: {name} {chapter_no}")
            if any(not isinstance(verse, str) or not verse.strip() for verse in chapter):
                raise ValueError(f"Empty/invalid verse: {name} {chapter_no}")
            total += len(chapter)
    if total != 31_106:
        raise ValueError(f"Unexpected verse count: {total}")
    return data, total


def add_source(
    connection: sqlite3.Connection,
    key: str,
    name: str,
    file_format: str,
    path: Path,
    license_status: str,
    import_status: str,
    notes: str,
) -> int:
    connection.execute(
        """INSERT INTO import_sources
           (source_key,source_name,format,sha256,license_status,import_status,notes)
           VALUES(?,?,?,?,?,?,?)""",
        (key, name, file_format, sha256(path), license_status, import_status, notes),
    )
    return connection.execute(
        "SELECT id FROM import_sources WHERE source_key=?", (key,)
    ).fetchone()[0]


def build(force: bool = False) -> None:
    for path in (BIBLE_PATH, PPTX_PATH, MIGRATION):
        if not path.is_file():
            raise FileNotFoundError(path)

    bible, verse_count = validate_bible()
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if DB_PATH.exists() and not force:
        raise FileExistsError(
            f"{DB_PATH} already exists; pass --force to replace this seed database"
        )
    building_path = DB_PATH.with_name("projecao.building.sqlite")
    if building_path.exists():
        building_path.unlink()

    connection = sqlite3.connect(building_path)
    try:
        connection.execute("PRAGMA foreign_keys=ON")
        connection.executescript(MIGRATION.read_text(encoding="utf-8-sig"))

        bible_source = add_source(
            connection,
            "bible-json",
            BIBLE_PATH.name,
            "JSON",
            BIBLE_PATH,
            "unknown",
            "loaded",
            "Translation/edition and redistribution rights are not identified in the source file.",
        )
        pptx_source = add_source(
            connection,
            "song-collection-2027",
            PPTX_PATH.name,
            "PPTX",
            PPTX_PATH,
            "unknown",
            "loaded",
            "Official slide breaks are the stanza boundaries. Songs are grouped by their explicit number/title marker; source order and slide text are preserved.",
        )

        translation_id = f"pt-BR-unknown-{sha256(BIBLE_PATH)[:12]}"
        connection.execute(
            "INSERT INTO bible_translations(id,name,license_status,source_id) VALUES(?,?,?,?)",
            (translation_id, "Edição não identificada (Biblia.json)", "unknown", bible_source),
        )
        for order, book in enumerate(bible, start=1):
            book_id = book["abbrev"].strip().lower()
            connection.execute(
                "INSERT INTO bible_books(id,canonical_order,name,abbreviation,testament) VALUES(?,?,?,?,?)",
                (book_id, order, book["name"].strip(), book_id, "OT" if order <= 39 else "NT"),
            )
            aliases = {normalize(book["name"]): book["name"].strip(), normalize(book_id): book_id}
            connection.executemany(
                "INSERT INTO bible_book_aliases(book_id,alias,normalized_alias) VALUES(?,?,?)",
                [(book_id, alias, normalized) for normalized, alias in aliases.items()],
            )
            for chapter_no, verses in enumerate(book["chapters"], start=1):
                rows = [
                    (translation_id, book_id, chapter_no, verse_no, text)
                    for verse_no, text in enumerate(verses, start=1)
                ]
                connection.executemany("INSERT INTO bible_verses VALUES(?,?,?,?,?)", rows)
                connection.executemany(
                    "INSERT INTO bible_verses_fts(translation_id,book_id,chapter,verse,text) VALUES(?,?,?,?,?)",
                    rows,
                )

        presentation = Presentation(str(PPTX_PATH))
        song_starts: list[tuple[int, int, str]] = []
        used_numbers: set[int] = set()
        for slide_no, slide in enumerate(presentation.slides, start=1):
            blocks = []
            has_picture = False
            slide_markers: list[tuple[int, str]] = []
            for shape in slide.shapes:
                if shape.shape_type == 13:  # python-pptx PICTURE
                    has_picture = True
                text = getattr(shape, "text", "")
                if text and text.strip():
                    blocks.append({"shape_type": int(shape.shape_type), "text": text})
                    marker = MARKER.fullmatch(text)
                    if marker:
                        slide_markers.append((int(marker.group(1)), marker.group(2).strip()))
            if len(slide_markers) > 1:
                raise ValueError(f"Multiple song markers on slide {slide_no}: {slide_markers}")
            if slide_markers:
                number, title = slide_markers[0]
                if number in used_numbers:
                    raise ValueError(f"Duplicate song number in PPTX: {number:02d}")
                if not title:
                    raise ValueError(f"Song title is empty for number {number:02d}")
                used_numbers.add(number)
                song_starts.append((slide_no, number, title))
            plain_text = "\n".join(block["text"] for block in blocks)
            if not plain_text.strip():
                raise ValueError(f"No extractable text on slide {slide_no}")
            content_hash = hashlib.sha256(plain_text.encode("utf-8")).hexdigest()
            connection.execute(
                "INSERT INTO source_pptx_slides VALUES(?,?,?,?,?)",
                (slide_no, json.dumps(blocks, ensure_ascii=False), plain_text, content_hash, int(has_picture)),
            )
            connection.execute(
                "INSERT INTO source_pptx_slides_fts(slide_number,plain_text) VALUES(?,?)",
                (slide_no, plain_text),
            )
        if not song_starts:
            raise ValueError("No numbered song markers found in the PPTX")

        connection.execute(
            "INSERT INTO song_collections(id,name,source_id,source_version) VALUES(?,?,?,?)",
            ("collection-2027", "Coletânea — Edição 2027", pptx_source, "Atualização 08.12.2026"),
        )
        imported_slide_count = 0
        for start_index, (start_slide, number, title) in enumerate(song_starts):
            end_slide = (
                song_starts[start_index + 1][0] - 1
                if start_index + 1 < len(song_starts)
                else len(presentation.slides)
            )
            song_id = f"collection-2027:{number:03d}"
            slide_rows = []
            lyric_parts = []
            for slide_no in range(start_slide, end_slide + 1):
                source_slide = presentation.slides[slide_no - 1]
                body_blocks = []
                for shape in source_slide.shapes:
                    text = getattr(shape, "text", "")
                    if not text or not text.strip():
                        continue
                    if MARKER.fullmatch(text) or text.strip().casefold() == "índice":
                        continue
                    body_blocks.append(text)
                slide_body = "\n".join(body_blocks)
                if not slide_body.strip():
                    raise ValueError(f"Song {number:02d} has an empty slide body at slide {slide_no}")
                position = slide_no - start_slide + 1
                slide_id = f"{song_id}:slide:{position:03d}"
                slide_rows.append((slide_id, song_id, position, slide_body))
                lyric_parts.append(slide_body)
            lyrics = "\n\n".join(lyric_parts)
            content_hash = hashlib.sha256(lyrics.encode("utf-8")).hexdigest()
            connection.execute(
                "INSERT INTO songs(id,collection_id,number,title,normalized_title,content_hash) VALUES(?,?,?,?,?,?)",
                (song_id, "collection-2027", number, title, normalize(title), content_hash),
            )
            connection.executemany("INSERT INTO song_slides VALUES(?,?,?,?)", slide_rows)
            connection.execute(
                "INSERT INTO songs_fts(song_id,title,lyrics) VALUES(?,?,?)",
                (song_id, title, lyrics),
            )
            imported_slide_count += len(slide_rows)

        imported_at = "2026-12-14T00:00:00-03:00"
        connection.execute(
            "INSERT INTO import_history(source_id,imported_at,status,summary_json) VALUES(?,?,?,?)",
            (bible_source, imported_at, "loaded", json.dumps({"books": len(bible), "verses": verse_count, "translation_id": translation_id})),
        )
        connection.execute(
            "INSERT INTO import_history(source_id,imported_at,status,summary_json) VALUES(?,?,?,?)",
            (pptx_source, imported_at, "loaded", json.dumps({"source_slides": len(presentation.slides), "song_number_markers": len(song_starts), "catalog_songs": len(song_starts), "catalog_song_slides": imported_slide_count})),
        )
        connection.commit()
        connection.execute("PRAGMA optimize")

        integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
        foreign_key_errors = connection.execute("PRAGMA foreign_key_check").fetchall()
        counts = {
            table: connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
            for table in ("bible_books", "bible_verses", "bible_verses_fts", "source_pptx_slides", "source_pptx_slides_fts", "songs", "song_slides", "songs_fts")
        }
        if integrity != "ok" or foreign_key_errors:
            raise RuntimeError(f"SQLite integrity failed: {integrity}; FK errors: {foreign_key_errors}")
        if counts["bible_books"] != 66 or counts["bible_verses"] != verse_count:
            raise RuntimeError(f"Database count mismatch: {counts}")
        if counts["songs"] != len(song_starts) or counts["song_slides"] != imported_slide_count:
            raise RuntimeError(f"Song catalog count mismatch: {counts}")
        print(f"integrity_check={integrity}; foreign_key_check={foreign_key_errors}")
        print(f"books={counts['bible_books']}; verses={counts['bible_verses']}; source_slides={counts['source_pptx_slides']}; songs={counts['songs']}; song_slides={counts['song_slides']}; songs_fts={counts['songs_fts']}")
        print("sample João 3:16:", connection.execute(
            "SELECT b.name,v.chapter,v.verse,v.text FROM bible_verses v JOIN bible_books b ON b.id=v.book_id WHERE b.id='jo' AND v.chapter=3 AND v.verse=16"
        ).fetchone())
        print("FTS sample slides:", connection.execute(
            "SELECT slide_number FROM source_pptx_slides_fts WHERE source_pptx_slides_fts MATCH 'Maranata' LIMIT 3"
        ).fetchall())
        print("first song:", connection.execute(
            "SELECT number,title,(SELECT count(*) FROM song_slides ss WHERE ss.song_id=s.id) FROM songs s ORDER BY number LIMIT 1"
        ).fetchone())
        print("last song:", connection.execute(
            "SELECT number,title,(SELECT count(*) FROM song_slides ss WHERE ss.song_id=s.id) FROM songs s ORDER BY number DESC LIMIT 1"
        ).fetchone())
        print("song FTS sample:", connection.execute(
            "SELECT title FROM songs_fts WHERE songs_fts MATCH 'sangue' LIMIT 3"
        ).fetchall())
    finally:
        connection.close()
    building_path.replace(DB_PATH)
    print(f"SQLite: {DB_PATH} ({DB_PATH.stat().st_size:,} bytes)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--force",
        action="store_true",
        help="replace the generated seed database after a successful rebuild",
    )
    build(force=parser.parse_args().force)
