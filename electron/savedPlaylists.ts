import fs from "node:fs";

export type SavedSongItem = {
  id: string;
  number: number;
  title: string;
  slide_count: number;
  is_illustrated?: number | boolean;
};

export type SavedSongPlaylist = {
  items: SavedSongItem[];
  selectedId: string | null;
};

export type SavedBiblePlaylistItem = {
  id: string;
  bookId: string;
  bookName: string;
  chapter: number;
  verseNumbers: number[];
  lastVerseNumbers: number[];
};

export type SavedBiblePlaylist = {
  items: SavedBiblePlaylistItem[];
  selectedId: string | null;
};

export const SAVED_PLAYLIST_LIMIT = 500;

export function emptySongPlaylist(): SavedSongPlaylist {
  return { items: [], selectedId: null };
}

export function emptyBiblePlaylist(): SavedBiblePlaylist {
  return { items: [], selectedId: null };
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1000 ? value : fallback;
}

function verseList(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const verses = value.filter((verse): verse is number => typeof verse === "number" && Number.isInteger(verse) && verse >= 1 && verse <= 1000);
  return [...new Set(verses)].slice(0, 3);
}

function selectedOrNull(value: unknown, ids: string[]): string | null {
  return typeof value === "string" && ids.includes(value) ? value : null;
}

export function parseSongPlaylist(raw: unknown): SavedSongPlaylist {
  if (!raw || typeof raw !== "object") return emptySongPlaylist();
  const source = raw as { items?: unknown; selectedId?: unknown };
  if (!Array.isArray(source.items)) return emptySongPlaylist();
  const items: SavedSongItem[] = [];
  const seen = new Set<string>();
  for (const entry of source.items) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id || item.id.length > 120 || seen.has(item.id)) continue;
    if (typeof item.title !== "string") continue;
    seen.add(item.id);
    const saved: SavedSongItem = {
      id: item.id,
      number: typeof item.number === "number" && Number.isFinite(item.number) ? item.number : 0,
      title: item.title,
      slide_count: typeof item.slide_count === "number" && Number.isFinite(item.slide_count) ? item.slide_count : 0,
    };
    if (typeof item.is_illustrated === "number" || typeof item.is_illustrated === "boolean") saved.is_illustrated = item.is_illustrated;
    items.push(saved);
    if (items.length >= SAVED_PLAYLIST_LIMIT) break;
  }
  return { items, selectedId: selectedOrNull(source.selectedId, items.map((item) => item.id)) };
}

export function parseBiblePlaylist(raw: unknown): SavedBiblePlaylist {
  if (!raw || typeof raw !== "object") return emptyBiblePlaylist();
  const source = raw as { items?: unknown; selectedId?: unknown };
  if (!Array.isArray(source.items)) return emptyBiblePlaylist();
  const items: SavedBiblePlaylistItem[] = [];
  const seen = new Set<string>();
  for (const entry of source.items) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id || item.id.length > 120 || seen.has(item.id)) continue;
    if (typeof item.bookId !== "string" || !item.bookId || typeof item.bookName !== "string") continue;
    const chapter = positiveInteger(item.chapter, 0);
    const verseNumbers = verseList(item.verseNumbers);
    if (chapter < 1 || verseNumbers.length === 0) continue;
    const remembered = verseList(item.lastVerseNumbers);
    seen.add(item.id);
    items.push({
      id: item.id,
      bookId: item.bookId,
      bookName: item.bookName,
      chapter,
      verseNumbers,
      lastVerseNumbers: remembered.length > 0 ? remembered : [...verseNumbers],
    });
    if (items.length >= SAVED_PLAYLIST_LIMIT) break;
  }
  return { items, selectedId: selectedOrNull(source.selectedId, items.map((item) => item.id)) };
}

export function reconcileSongPlaylist(
  store: SavedSongPlaylist,
  lookup: (id: string) => SavedSongItem | null,
): SavedSongPlaylist {
  const items: SavedSongItem[] = [];
  for (const item of store.items) {
    const current = lookup(item.id);
    if (!current) continue;
    items.push({ ...item, ...current, id: item.id });
  }
  return { items, selectedId: selectedOrNull(store.selectedId, items.map((item) => item.id)) };
}

function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function readSongPlaylistFile(file: string): SavedSongPlaylist {
  return parseSongPlaylist(readJsonFile(file));
}

export function readBiblePlaylistFile(file: string): SavedBiblePlaylist {
  return parseBiblePlaylist(readJsonFile(file));
}

export function writeJsonFileAtomic(file: string, value: unknown) {
  const temporary = file + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2));
  fs.renameSync(temporary, file);
}
