import crypto from "node:crypto";
import { bumpVersion, transaction } from "../db.js";

export const STANZA_SEPARATOR = "---";
const MAX_STANZAS = 100;
const MAX_STANZA_LENGTH = 2000;
const MAX_TITLE_LENGTH = 200;

export class ValidationError extends Error {
  constructor(messages) {
    super(messages.join(" "));
    this.messages = messages;
  }
}

export class NotFoundError extends Error {}

export function normalize(value) {
  return value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
}

function collectionId(db) {
  const row = db.prepare("SELECT id FROM song_collections ORDER BY id LIMIT 1").get();
  if (!row) throw new Error("Nenhuma coletânea cadastrada no banco");
  return row.id;
}

function songIdFor(collection, number) {
  return `${collection}:${String(number).padStart(3, "0")}`;
}

export function parseStanzas(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/^[ \t]*---[ \t]*$/m)
    .map((stanza) => stanza.replace(/^\n+|\s+$/g, ""))
    .filter((stanza) => stanza.trim().length > 0);
}

export function validateSongInput(input) {
  const errors = [];
  const numberIsBlank = typeof input.number === "string" && input.number.trim() === "";
  const number = numberIsBlank ? null : (typeof input.number === "string" ? Number(input.number) : input.number);
  if (number !== null && (typeof number !== "number" || !Number.isInteger(number) || number < 0 || number > 9999)) {
    errors.push("O número deve ser um inteiro de 0 a 9999.");
  }
  const title = typeof input.title === "string" ? input.title.trim().replace(/\s+/g, " ") : "";
  const groupSong = /^GL\s*-\s*\S/i.test(title);
  if (!title) errors.push("Informe o título.");
  else if (title.length > MAX_TITLE_LENGTH) errors.push(`O título deve ter até ${MAX_TITLE_LENGTH} caracteres.`);
  if (number === null && !groupSong) errors.push("Deixe o número vazio somente para louvores do Grupo de Louvor com título iniciado por GL -.");
  if (number !== null && groupSong) errors.push("Louvores GL não recebem número. Deixe o campo vazio.");
  const stanzas = Array.isArray(input.stanzas)
    ? input.stanzas.map((stanza) => (typeof stanza === "string" ? stanza.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "") : ""))
    : null;
  if (!stanzas || stanzas.length === 0) errors.push("Informe pelo menos uma estrofe.");
  else {
    if (stanzas.length > MAX_STANZAS) errors.push(`Máximo de ${MAX_STANZAS} estrofes.`);
    if (stanzas.some((stanza) => !stanza.trim())) errors.push("Há estrofe vazia.");
    if (stanzas.some((stanza) => stanza.length > MAX_STANZA_LENGTH)) errors.push(`Cada estrofe deve ter até ${MAX_STANZA_LENGTH} caracteres.`);
  }
  if (errors.length) throw new ValidationError(errors);
  return { number, title, stanzas };
}

export function listSongs(db, query = "") {
  const normalized = normalize(String(query).trim());
  if (!normalized) {
    return db.prepare(
      "SELECT s.number,s.title,count(sl.id) AS slide_count FROM songs s LEFT JOIN song_slides sl ON sl.song_id=s.id GROUP BY s.id ORDER BY s.number",
    ).all();
  }
  const like = `%${normalized.replace(/[\\%_]/g, "\\$&")}%`;
  const exactNumber = /^\d{1,4}$/.test(normalized) ? Number(normalized) : -1;
  return db.prepare(
    `SELECT s.number,s.title,count(sl.id) AS slide_count FROM songs s LEFT JOIN song_slides sl ON sl.song_id=s.id
     WHERE s.normalized_title LIKE ? ESCAPE '\\' OR (s.number = ? AND s.title NOT LIKE 'GL - %')
     GROUP BY s.id ORDER BY s.number LIMIT 200`,
  ).all(like, exactNumber);
}

export function getSong(db, number) {
  const song = db.prepare("SELECT id,number,title FROM songs WHERE collection_id=? AND number=?").get(collectionId(db), number);
  if (!song) return null;
  const slides = db.prepare("SELECT position,text FROM song_slides WHERE song_id=? ORDER BY position").all(song.id);
  return { number: song.number, title: song.title, stanzas: slides.map((slide) => slide.text) };
}

const ILLUSTRATED_EXISTS = "EXISTS(SELECT 1 FROM song_illustrated_slides sis WHERE sis.song_id=s.id)";

export function nextSongNumber(db) {
  const max = db.prepare("SELECT max(number) AS number FROM songs WHERE collection_id=?").get(collectionId(db)).number;
  return max === null || max === undefined ? 1 : Math.min(Number(max) + 1, 9999);
}

export function countSongs(db) {
  return db.prepare("SELECT count(*) AS c FROM songs").get().c;
}

// Mesma lógica de busca do app principal: número (exato ou prefixo), título normalizado
// sem acentos por palavras e, se nada casar, FTS na letra.
export function searchSongs(db, rawQuery = "", limit = 30) {
  const query = normalize(String(rawQuery ?? "").trim()).slice(0, 120);
  const columns = "s.id,s.number,s.title,count(sl.id) AS slide_count, " + ILLUSTRATED_EXISTS + " AS is_illustrated";
  const map = (rows) => rows.map((row) => ({
    number: row.number,
    title: row.title,
    slide_count: row.slide_count,
    is_illustrated: Boolean(row.is_illustrated),
  }));
  if (!query) {
    return map(db.prepare("SELECT " + columns + " FROM songs s LEFT JOIN song_slides sl ON sl.song_id=s.id GROUP BY s.id ORDER BY s.number LIMIT ?").all(limit));
  }
  if (/^\d+$/.test(query)) {
    const exact = query.length <= 4 ? Number(query) : -1;
    return map(db.prepare(
      "SELECT " + columns + " FROM songs s LEFT JOIN song_slides sl ON sl.song_id=s.id" +
      " WHERE CAST(s.number AS TEXT) LIKE ? OR printf('%02d', s.number) LIKE ?" +
      " GROUP BY s.id ORDER BY CASE WHEN s.number = ? THEN 0 ELSE 1 END, s.number LIMIT ?",
    ).all(query + "%", query + "%", exact, limit));
  }
  const tokens = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  const exactNumber = /^\d{1,4}$/.test(query) ? Number(query) : -1;
  if (tokens.length) {
    const conditions = tokens.map(() => "s.normalized_title LIKE ? ESCAPE '\\'").join(" AND ");
    const rows = db.prepare(
      "SELECT " + columns + " FROM songs s LEFT JOIN song_slides sl ON sl.song_id=s.id" +
      " WHERE (" + conditions + ") OR s.number = ?" +
      " GROUP BY s.id" +
      " ORDER BY CASE WHEN s.number = ? THEN 0 WHEN s.normalized_title = ? THEN 1 WHEN s.normalized_title LIKE ? ESCAPE '\\' THEN 2 ELSE 3 END," +
      " length(s.normalized_title), s.number LIMIT ?",
    ).all(...tokens.map((t) => "%" + t.replace(/[\\%_]/g, "\\$&") + "%"), exactNumber, exactNumber, query, query + "%", limit);
    if (rows.length) return map(rows);
    const ftsQuery = tokens.map((t) => '"' + t.replaceAll('"', '""') + '"*').join(" AND ");
    try {
      return map(db.prepare(
        "SELECT " + columns + " FROM songs s LEFT JOIN song_slides sl ON sl.song_id=s.id" +
        " WHERE s.id IN (SELECT song_id FROM songs_fts WHERE songs_fts MATCH ?)" +
        " GROUP BY s.id ORDER BY s.number LIMIT ?",
      ).all(ftsQuery, limit));
    } catch {
      return [];
    }
  }
  return [];
}

export function getSongDetails(db, number) {
  const song = getSong(db, number);
  if (!song) return null;
  const row = db.prepare(
    "SELECT count(*) AS c FROM song_illustrated_slides WHERE song_id=(SELECT id FROM songs WHERE collection_id=? AND number=?)",
  ).get(collectionId(db), number);
  return { ...song, is_illustrated: row.c > 0, illustrated_count: row.c };
}

function removeSong(db, songId) {
  db.prepare("DELETE FROM songs_fts WHERE song_id=?").run(songId);
  db.prepare("DELETE FROM song_slides WHERE song_id=?").run(songId);
  db.prepare("DELETE FROM songs WHERE id=?").run(songId);
}

function insertSong(db, collection, song) {
  const songId = songIdFor(collection, song.number);
  const lyrics = song.stanzas.join("\n\n");
  db.prepare(
    "INSERT INTO songs(id,collection_id,number,title,normalized_title,content_hash) VALUES(?,?,?,?,?,?)",
  ).run(songId, collection, song.number, song.title, normalize(song.title), crypto.createHash("sha256").update(lyrics, "utf8").digest("hex"));
  const insertSlide = db.prepare("INSERT INTO song_slides(id,song_id,position,text) VALUES(?,?,?,?)");
  song.stanzas.forEach((text, index) => {
    const position = index + 1;
    insertSlide.run(`${songId}:slide:${String(position).padStart(3, "0")}`, songId, position, text);
  });
  db.prepare("INSERT INTO songs_fts(song_id,title,lyrics) VALUES(?,?,?)").run(songId, song.title, lyrics);
}

export function saveSong(db, originalNumber, input) {
  const title = typeof input.title === "string" ? input.title : "";
  const validationInput = originalNumber !== null && /^GL\s*-\s*\S/i.test(title)
    ? { ...input, number: "" }
    : input;
  const song = validateSongInput(validationInput);
  return transaction(db, () => {
    const collection = collectionId(db);
    if (song.number === null) {
      song.number = originalNumber ?? (db.prepare(
        "SELECT coalesce(max(number),0)+1 AS number FROM songs WHERE collection_id=?",
      ).get(collection).number);
      if (song.number > 9999) throw new ValidationError(["Não há mais números internos disponíveis para louvores GL."]);
    }
    const exists = (number) => Boolean(db.prepare("SELECT 1 FROM songs WHERE id=?").get(songIdFor(collection, number)));
    let illustratedRows = [];
    if (originalNumber === null) {
      if (exists(song.number)) throw new ValidationError([`Já existe um louvor com o número ${song.number}.`]);
    } else {
      if (!exists(originalNumber)) throw new NotFoundError("Louvor não encontrado.");
      if (song.number !== originalNumber && exists(song.number)) {
        throw new ValidationError([`Já existe um louvor com o número ${song.number}.`]);
      }
      const oldId = songIdFor(collection, originalNumber);
      // Guarda os slides ilustrados antes de recriar o louvor (o id muda se o número mudar;
      // a FK tem ON DELETE CASCADE e apagaria as ilustrações).
      illustratedRows = db.prepare(
        "SELECT position,sha256,size_bytes,width,height FROM song_illustrated_slides WHERE song_id=? ORDER BY position",
      ).all(oldId);
      removeSong(db, oldId);
    }
    insertSong(db, collection, song);
    if (illustratedRows.length) {
      const newId = songIdFor(collection, song.number);
      const insertIllustrated = db.prepare(
        "INSERT INTO song_illustrated_slides(song_id,position,sha256,size_bytes,width,height) VALUES(?,?,?,?,?,?)",
      );
      for (const row of illustratedRows) {
        insertIllustrated.run(newId, row.position, row.sha256, row.size_bytes, row.width, row.height);
      }
    }
    return { song, ...bumpVersion(db) };
  });
}

export function deleteSong(db, number) {
  return transaction(db, () => {
    const songId = songIdFor(collectionId(db), number);
    if (!db.prepare("SELECT 1 FROM songs WHERE id=?").get(songId)) throw new NotFoundError("Louvor não encontrado.");
    removeSong(db, songId);
    return bumpVersion(db);
  });
}
