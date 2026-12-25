import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");
const { searchSongs, SONG_SEARCH_LIMIT } = require(path.join(root, "dist-electron", "songSearch.js"));

function normalize(value) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
}

function openDatabase(file) {
  try {
    const Database = require("better-sqlite3");
    return new Database(file);
  } catch {
    const { DatabaseSync } = require("node:sqlite");
    return new DatabaseSync(file);
  }
}

function createFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "song-search-"));
  const db = openDatabase(path.join(dir, "fixture.sqlite"));
  db.exec(`CREATE TABLE songs (id TEXT PRIMARY KEY, number INTEGER NOT NULL, title TEXT NOT NULL, normalized_title TEXT NOT NULL);
    CREATE TABLE song_slides (id TEXT PRIMARY KEY, song_id TEXT NOT NULL, position INTEGER NOT NULL, text TEXT NOT NULL);
    CREATE TABLE song_illustrated_slides (id INTEGER PRIMARY KEY, song_id TEXT NOT NULL);
    CREATE VIRTUAL TABLE songs_fts USING fts5(song_id UNINDEXED, title, lyrics, tokenize='unicode61 remove_diacritics 2');`);
  const songs = [];
  for (let i = 1; i <= 12; i++) songs.push([i, `AMOR SEM MEDIDA ${i}`, [`ESTROFE ${i}\nCANTO DE LOUVOR`]]);
  for (let i = 13; i <= 32; i++) songs.push([i, `LOUVOR NÚMERO ${i}`, [`PRIMEIRA LINHA ${i}\nO AMOR DE DEUS ME ALCANÇOU AQUI`, "CORO\nELE ME AMA"]]);
  songs.push([40, "O SANGUE DE JESUS TEM PODER", ["DERRAMA DO TEU SANGUE REMIDOR.", "CORO\nDERRAMA DO TEU SANGUE SOBRE MIM"]]);
  songs.push([41, "SENHOR, OUVE A MINHA ORAÇÃO", ["LIBERTA DO MEU VIL PECADO;\nFAZE EM MIM TEU QUERER,\nDERRAMA DO SANGUE DE CRISTO;"]]);
  songs.push([42, "CANÇÃO DA GRAÇA", ["SUA GRAÇA ME SUSTÉM\nE ME FAZ VIVER"]]);
  songs.push([828, "CIAS - MEU DEUS, MEU PAI", ["MEU DEUS, MEU PAI"]]);
  for (const [number, title, slides] of songs) {
    const id = "collection-2027:" + String(number).padStart(3, "0");
    db.prepare("INSERT INTO songs VALUES(?,?,?,?)").run(id, number, title, normalize(title));
    slides.forEach((text, index) => db.prepare("INSERT INTO song_slides VALUES(?,?,?,?)").run(id + ":s" + index, id, index + 1, text));
    db.prepare("INSERT INTO songs_fts(song_id, title, lyrics) VALUES(?,?,?)").run(id, title, slides.join("\n\n"));
  }
  return { db, dir };
}

const fixture = createFixture();
const db = fixture.db;

test("limite da busca é 25 resultados", () => {
  assert.equal(SONG_SEARCH_LIMIT, 25);
});

test("busca que casa no título e na letra retorna título primeiro, letra depois e sem duplicatas", () => {
  const results = searchSongs(db, "amor");
  assert.ok(results.length > 8, "deve passar do antigo limite de 8");
  assert.ok(results.length <= 25);
  const ids = results.map((song) => song.id);
  assert.equal(new Set(ids).size, ids.length, "não deve duplicar louvores");
  const sources = results.map((song) => song.matchSource);
  const firstLyrics = sources.indexOf("lyrics");
  assert.ok(firstLyrics > 0, "deve haver resultados de título e de letra");
  assert.ok(sources.slice(0, firstLyrics).every((source) => source === "title"));
  assert.ok(sources.slice(firstLyrics).every((source) => source === "lyrics"));
  const titleHits = results.filter((song) => song.matchSource === "title");
  const lyricHits = results.filter((song) => song.matchSource === "lyrics");
  assert.ok(titleHits.every((song) => normalize(song.title).includes("amor")));
  assert.ok(lyricHits.every((song) => !normalize(song.title).includes("amor")), "resultado de letra não deve ter o termo no título");
  assert.ok(lyricHits.length >= 8, "deve reservar espaço para resultados da letra");
  assert.ok(lyricHits.every((song) => typeof song.matchedExcerpt === "string" && normalize(song.matchedExcerpt).includes("amor")));
  assert.ok(titleHits.every((song) => song.matchedExcerpt === null));
});

test("quando há poucos títulos, completa com a letra até 25 resultados", () => {
  const results = searchSongs(db, "alcançou");
  assert.equal(results.length, 20);
  assert.ok(results.every((song) => song.matchSource === "lyrics"));
  const many = searchSongs(db, "louvor");
  assert.ok(many.length > 8 && many.length <= 25);
});

test("busca por trecho da letra retorna o louvor com matchedExcerpt preenchido", () => {
  const results = searchSongs(db, "derrama do teu sangue");
  assert.ok(results.length >= 1);
  const song = results.find((item) => item.number === 40);
  assert.ok(song, "deve achar o louvor pelo trecho da letra");
  assert.equal(song.matchSource, "lyrics");
  assert.equal(results[0].number, 40, "trecho exato da letra deve vir primeiro");
  assert.match(song.matchedExcerpt, /DERRAMA DO TEU SANGUE/);
  assert.ok(song.matchedExcerpt.length <= 110);
  const partial = results.find((item) => item.number === 41);
  assert.ok(partial);
  assert.match(partial.matchedExcerpt, /DERRAMA/);
});

test("busca ignora acentos e mantém a busca numérica", () => {
  const accented = searchSongs(db, "graça");
  assert.ok(accented.some((song) => song.number === 42 && song.matchSource === "title"));
  const numeric = searchSongs(db, "828");
  assert.equal(numeric[0].number, 828);
  const prefix = searchSongs(db, "4");
  assert.ok(prefix.length > 0 && prefix.length <= 25);
  assert.equal(prefix[0].number, 4);
  assert.ok(prefix.every((song) => String(song.number).startsWith("4") || String(song.number).padStart(2, "0").startsWith("4")));
});

test("interface mostra o trecho da letra e a lista de resultados rola", () => {
  const app = fs.readFileSync(path.join(root, "src", "ui", "App.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "src", "ui", "styles.css"), "utf8");
  const types = fs.readFileSync(path.join(root, "src", "global.d.ts"), "utf8");
  assert.match(app, /song\.matchSource === "lyrics" && song\.matchedExcerpt/);
  assert.match(css, /\.song-result-excerpt \{[^}]*-webkit-line-clamp: 2/);
  assert.match(css, /\.song-results \{[^}]*overflow-y: auto/);
  assert.match(types, /matchSource\?: "title" \| "lyrics"; matchedExcerpt\?: string \| null/);
});
