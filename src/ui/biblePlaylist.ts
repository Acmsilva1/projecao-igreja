export type BiblePlaylistItem = {
  id: string;
  bookId: string;
  bookName: string;
  chapter: number;
  verseNumbers: number[];
  lastVerseNumbers: number[];
};

export type LiveProjection = {
  mode: "STANDBY" | "CONTENT";
  contentType: "song" | "bible" | "personal" | null;
  bibleBookId: string | null;
  bibleChapter: number | null;
};

let sequence = 0;

export function createBiblePlaylistItem(
  bookId: string,
  bookName: string,
  chapter: number,
  verses: number[],
): BiblePlaylistItem {
  const verseNumbers = [...new Set(verses)].sort((a, b) => a - b).slice(0, 3);
  sequence += 1;
  return {
    id: `bible-${Date.now().toString(36)}-${sequence}`,
    bookId,
    bookName,
    chapter,
    verseNumbers,
    lastVerseNumbers: verseNumbers,
  };
}

export function addBiblePlaylistItem(list: BiblePlaylistItem[], item: BiblePlaylistItem): BiblePlaylistItem[] {
  return [...list, item];
}

export function removeBiblePlaylistItem(list: BiblePlaylistItem[], id: string): BiblePlaylistItem[] {
  return list.filter((item) => item.id !== id);
}

export function rememberBiblePosition(
  list: BiblePlaylistItem[],
  itemId: string | null,
  liveVerses: number[],
): BiblePlaylistItem[] {
  if (!itemId || liveVerses.length === 0) return list;
  const index = list.findIndex((item) => item.id === itemId);
  if (index < 0) return list;
  const current = list[index].lastVerseNumbers;
  if (current.length === liveVerses.length && current.every((verse, i) => verse === liveVerses[i])) return list;
  const next = [...list];
  next[index] = { ...list[index], lastVerseNumbers: [...liveVerses] };
  return next;
}

export function versesToProject(item: BiblePlaylistItem): number[] {
  return item.lastVerseNumbers.length > 0 ? [...item.lastVerseNumbers] : [...item.verseNumbers];
}

export function canProjectBibleFromPlaylist(live: LiveProjection): boolean {
  return live.mode !== "CONTENT" || live.contentType === "bible";
}

export function isLiveBibleChapter(live: LiveProjection, bookId: string | undefined, chapter: number | undefined): boolean {
  return live.mode === "CONTENT"
    && live.contentType === "bible"
    && Boolean(bookId)
    && live.bibleBookId === bookId
    && live.bibleChapter === chapter;
}

export function stepWithinChapter(verses: number[], direction: -1 | 1, chapterVerseCount: number): number[] {
  if (verses.length === 0 || chapterVerseCount < 1) return [...verses];
  const offset = Math.min(
    Math.max(direction, 1 - Math.min(...verses)),
    chapterVerseCount - Math.max(...verses),
  );
  return verses.map((verse) => verse + offset);
}

export function formatVerseNumbers(verses: number[]): string {
  if (verses.length === 0) return "";
  const sorted = [...verses].sort((a, b) => a - b);
  const contiguous = sorted.length > 1 && sorted.every((verse, index) => index === 0 || verse === sorted[index - 1] + 1);
  if (sorted.length === 1) return String(sorted[0]);
  return contiguous ? `${sorted[0]}-${sorted[sorted.length - 1]}` : sorted.join(",");
}

export function formatBibleReference(bookName: string, chapter: number, verses: number[]): string {
  const numbers = formatVerseNumbers(verses);
  return numbers ? `${bookName} ${chapter}:${numbers}` : `${bookName} ${chapter}`;
}

