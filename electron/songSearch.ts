export const SONG_SEARCH_LIMIT = 25;
const LYRICS_RESERVED_SLOTS = 8;

export type SongMatchSource = "title" | "lyrics";

export type SongSearchResult = {
  id: string;
  number: number;
  title: string;
  slide_count: number;
  is_illustrated: number | boolean;
  matchSource?: SongMatchSource;
  matchedExcerpt?: string | null;
};

type StatementLike = {
  all(...params: unknown[]): unknown[];
};

export type SongSearchDatabase = {
  prepare(sql: string): StatementLike;
};

type SlideRow = { song_id: string; position: number; text: string };

type LyricsCandidate = SongSearchResult & { lyrics: string | null };

export function normalizeSearch(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function wordsOf(value: string) {
  return normalizeSearch(value).match(/[\p{L}\p{N}]+/gu) ?? [];
}

function searchByNumber(database: SongSearchDatabase, query: string, exactNumber: number) {
  const numericPrefixMatches = database.prepare(
    `SELECT s.id,s.number,s.title,count(sl.id) AS slide_count,
       EXISTS(SELECT 1 FROM song_illustrated_slides sis WHERE sis.song_id=s.id) AS is_illustrated
     FROM songs s JOIN song_slides sl ON sl.song_id=s.id
     WHERE s.number IS NOT NULL
       AND (CAST(s.number AS TEXT) LIKE ? ESCAPE '\\' OR printf('%02d',s.number) LIKE ? ESCAPE '\\')
     GROUP BY s.id
     ORDER BY CASE WHEN s.number = ? THEN 0 ELSE 1 END, s.number
     LIMIT 25`,
  ).all(`${query}%`, `${query}%`, exactNumber) as SongSearchResult[];
  return numericPrefixMatches;
}

function searchByTitle(database: SongSearchDatabase, query: string, tokens: string[], exactNumber: number) {
  const titleConditions = tokens.map(() => "s.normalized_title LIKE ? ESCAPE '\\'").join(" AND ");
  const titleMatches = database.prepare(
    `SELECT s.id,s.number,s.title,count(sl.id) AS slide_count,
       EXISTS(SELECT 1 FROM song_illustrated_slides sis WHERE sis.song_id=s.id) AS is_illustrated
     FROM songs s JOIN song_slides sl ON sl.song_id=s.id
     WHERE (${titleConditions}) OR s.number = ?
     GROUP BY s.id
     ORDER BY CASE
       WHEN s.number = ? THEN 0
       WHEN s.normalized_title = ? THEN 1
       WHEN s.normalized_title LIKE ? ESCAPE '\\' THEN 2
       ELSE 3 END,
       length(s.normalized_title), s.number`,
  ).all(
    ...tokens.map((token) => `%${escapeLike(token)}%`),
    exactNumber,
    exactNumber,
    query,
    `${query}%`,
  ) as SongSearchResult[];
  return titleMatches;
}

function lyricsCandidates(database: SongSearchDatabase, ftsQuery: string, excludedIds: Set<string>) {
  const ranked = database.prepare(
    "SELECT song_id, lyrics FROM songs_fts WHERE songs_fts MATCH ? ORDER BY rank",
  ).all(ftsQuery) as Array<{ song_id: string; lyrics: string | null }>;
  const lyricsById = new Map<string, string | null>();
  for (const row of ranked) {
    if (!excludedIds.has(row.song_id) && !lyricsById.has(row.song_id)) lyricsById.set(row.song_id, row.lyrics);
  }
  const ids = [...lyricsById.keys()];
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const summaries = database.prepare(
    `SELECT s.id,s.number,s.title,count(sl.id) AS slide_count,
       EXISTS(SELECT 1 FROM song_illustrated_slides sis WHERE sis.song_id=s.id) AS is_illustrated
     FROM songs s JOIN song_slides sl ON sl.song_id=s.id
     WHERE s.id IN (${placeholders})
     GROUP BY s.id`,
  ).all(...ids) as SongSearchResult[];
  const summaryById = new Map(summaries.map((song) => [song.id, song]));
  const candidates: LyricsCandidate[] = [];
  for (const id of ids) {
    const summary = summaryById.get(id);
    if (summary) candidates.push({ ...summary, lyrics: lyricsById.get(id) ?? null });
  }
  return candidates;
}

function phraseRank(lyrics: string | null, tokens: string[], phrase: string) {
  if (!lyrics) return 3;
  const flat = normalizeSearch(lyrics).replace(/\s+/g, " ");
  if (tokens.length > 1 && flat.includes(phrase)) return 0;
  const lines = lyrics.split(/\r?\n/);
  if (lines.some((line) => matchedTokenCount(line, tokens) === tokens.length)) return tokens.length > 1 ? 1 : 0;
  if (lyrics.split(/\r?\n\s*\r?\n/).some((stanza) => matchedTokenCount(stanza, tokens) === tokens.length)) return 2;
  return 3;
}

function matchedTokenCount(text: string, tokens: string[]) {
  const words = wordsOf(text);
  const normalized = normalizeSearch(text);
  return tokens.filter((token) => words.some((word) => word.startsWith(token)) || normalized.includes(token)).length;
}

function loadSlides(database: SongSearchDatabase, songIds: string[]) {
  const slidesBySong = new Map<string, SlideRow[]>();
  if (!songIds.length) return slidesBySong;
  const placeholders = songIds.map(() => "?").join(",");
  const rows = database.prepare(
    `SELECT song_id, position, text FROM song_slides WHERE song_id IN (${placeholders}) ORDER BY song_id, position`,
  ).all(...songIds) as SlideRow[];
  for (const row of rows) {
    const list = slidesBySong.get(row.song_id) ?? [];
    list.push(row);
    slidesBySong.set(row.song_id, list);
  }
  return slidesBySong;
}

function clipExcerpt(text: string, tokens: string[], maxLength = 104) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  const normalized = normalizeSearch(clean);
  const significant = tokens.filter((token) => token.length > 2);
  const anchors = significant.length ? significant : tokens;
  let index = -1;
  for (const token of anchors) {
    const at = normalized.indexOf(token);
    if (at >= 0 && (index < 0 || at < index)) index = at;
  }
  if (index < 0) index = 0;
  let start = Math.max(0, index - 28);
  if (start > 0) {
    const space = clean.indexOf(" ", start);
    if (space >= 0 && space < index) start = space + 1;
  }
  let end = Math.min(clean.length, start + maxLength);
  if (end < clean.length) {
    const space = clean.lastIndexOf(" ", end);
    if (space > start + 40) end = space;
  }
  let excerpt = clean.slice(start, end).trim().replace(/[,;:]$/, "");
  if (start > 0) excerpt = `…${excerpt}`;
  if (end < clean.length) excerpt = `${excerpt}…`;
  return excerpt;
}

export function buildLyricsExcerpt(slides: SlideRow[], tokens: string[], phrase: string) {
  const lines: string[] = [];
  const stanzas: string[] = [];
  for (const slide of slides) {
    for (const line of slide.text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) lines.push(trimmed);
    }
    stanzas.push(slide.text);
  }
  if (!lines.length) return null;
  if (tokens.length > 1) {
    const phraseLine = lines.find((line) => normalizeSearch(line).replace(/\s+/g, " ").includes(phrase));
    if (phraseLine) return clipExcerpt(phraseLine, tokens);
    const phraseStanza = stanzas.find((stanza) => normalizeSearch(stanza).replace(/\s+/g, " ").includes(phrase));
    if (phraseStanza) return clipExcerpt(phraseStanza, tokens);
  }
  const significant = tokens.filter((token) => token.length > 2);
  const scored = significant.length ? significant : tokens;
  let best = lines[0];
  let bestScore = -1;
  for (const line of lines) {
    const score = matchedTokenCount(line, scored) * 2 + matchedTokenCount(line, tokens);
    if (score > bestScore) {
      best = line;
      bestScore = score;
    }
  }
  if (bestScore <= 0) {
    const stanza = stanzas.find((text) => matchedTokenCount(text, scored) > 0);
    if (stanza) return clipExcerpt(stanza, tokens);
  }
  return clipExcerpt(best, tokens);
}

export function searchSongs(database: SongSearchDatabase, searchValue: string): SongSearchResult[] {
  const query = normalizeSearch(searchValue.trim());
  if (!query) {
    return database.prepare(
      "SELECT s.id,s.number,s.title,count(sl.id) AS slide_count, EXISTS(SELECT 1 FROM song_illustrated_slides sis WHERE sis.song_id=s.id) AS is_illustrated FROM songs s JOIN song_slides sl ON sl.song_id=s.id GROUP BY s.id ORDER BY s.number LIMIT 1000",
    ).all() as SongSearchResult[];
  }
  const exactNumber = /^\d{1,3}$/.test(query) ? Number(query) : -1;
  if (/^\d+$/.test(query)) {
    return searchByNumber(database, query, exactNumber);
  }
  const tokens = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!tokens.length) return [];
  const phrase = tokens.join(" ");
  const titleMatches = searchByTitle(database, query, tokens, exactNumber)
    .map((song) => ({ ...song, matchSource: "title" as const, matchedExcerpt: null }));
  const excludedIds = new Set(titleMatches.map((song) => song.id));
  const candidates = lyricsCandidates(database, tokens.map((token) => `"${token.replaceAll('"', '""')}"*`).join(" AND "), excludedIds)
    .map((song, index) => ({ song, index, rank: phraseRank(song.lyrics, tokens, phrase) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.song);
  if (!candidates.length) return titleMatches.slice(0, SONG_SEARCH_LIMIT);
  const reserved = Math.min(LYRICS_RESERVED_SLOTS, candidates.length);
  const titleSlots = Math.min(titleMatches.length, SONG_SEARCH_LIMIT - reserved);
  const titles = titleMatches.slice(0, titleSlots);
  const lyricsMatches = candidates.slice(0, SONG_SEARCH_LIMIT - titles.length);
  const slidesBySong = loadSlides(database, lyricsMatches.map((song) => song.id));
  return [
    ...titles,
    ...lyricsMatches.map(({ lyrics: _lyrics, ...song }) => ({
      ...song,
      matchSource: "lyrics" as const,
      matchedExcerpt: buildLyricsExcerpt(slidesBySong.get(song.id) ?? [], tokens, phrase),
    })),
  ];
}
