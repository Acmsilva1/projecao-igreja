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
    if (originalNumber === null) {
      if (exists(song.number)) throw new ValidationError([`Já existe um louvor com o número ${song.number}.`]);
    } else {
      if (!exists(originalNumber)) throw new NotFoundError("Louvor não encontrado.");
      if (song.number !== originalNumber && exists(song.number)) {
        throw new ValidationError([`Já existe um louvor com o número ${song.number}.`]);
      }
      removeSong(db, songIdFor(collection, originalNumber));
    }
    insertSong(db, collection, song);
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
