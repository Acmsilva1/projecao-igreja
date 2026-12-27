import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");
const saved = require(path.join(root, "dist-electron", "savedPlaylists.js"));

const song = (id, number, title) => ({ id, number, title, slide_count: 3 });
const bible = (id, bookId, bookName, chapter, verses, last = verses) => ({
  id, bookId, bookName, chapter, verseNumbers: verses, lastVerseNumbers: last,
});

test("lista de louvores salva e recarrega na mesma ordem e com o selecionado", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "song-playlist-"));
  const file = path.join(dir, "song-playlist.json");
  const store = { items: [song("collection-2027:12", 12, "B"), song("collection-2027:3", 3, "A")], selectedId: "collection-2027:3" };
  saved.writeJsonFileAtomic(file, store);
  assert.equal(fs.existsSync(file + ".tmp"), false);
  const loaded = saved.readSongPlaylistFile(file);
  assert.deepEqual(loaded.items.map((item) => item.id), ["collection-2027:12", "collection-2027:3"]);
  assert.equal(loaded.selectedId, "collection-2027:3");
});

test("lista de louvores ignora IDs que sumiram do banco depois do sync", () => {
  const store = saved.parseSongPlaylist({
    items: [song("collection-2027:1", 1, "Um"), song("collection-2027:2", 2, "Dois"), song("collection-2027:3", 3, "Tres")],
    selectedId: "collection-2027:2",
  });
  const database = new Map([
    ["collection-2027:1", song("collection-2027:1", 1, "Um atualizado")],
    ["collection-2027:3", song("collection-2027:3", 3, "Tres")],
  ]);
  const reconciled = saved.reconcileSongPlaylist(store, (id) => database.get(id) ?? null);
  assert.deepEqual(reconciled.items.map((item) => item.id), ["collection-2027:1", "collection-2027:3"]);
  assert.equal(reconciled.items[0].title, "Um atualizado");
  assert.equal(reconciled.selectedId, null);
});

test("arquivo de louvores vazio ou corrompido volta lista vazia sem quebrar", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "song-playlist-bad-"));
  const file = path.join(dir, "song-playlist.json");
  assert.deepEqual(saved.readSongPlaylistFile(file), { items: [], selectedId: null });
  fs.writeFileSync(file, "{nao json");
  assert.deepEqual(saved.readSongPlaylistFile(file), { items: [], selectedId: null });
  fs.writeFileSync(file, JSON.stringify({ items: "x" }));
  assert.deepEqual(saved.readSongPlaylistFile(file), { items: [], selectedId: null });
  const parsed = saved.parseSongPlaylist({ items: [null, { id: 1 }, song("collection-2027:4", 4, "Ok"), song("collection-2027:4", 4, "Dup")], selectedId: "missing" });
  assert.deepEqual(parsed.items.map((item) => item.id), ["collection-2027:4"]);
  assert.equal(parsed.selectedId, null);
});

test("lista da Biblia salva e recarrega ordem, selecionado e ultimo versiculo lembrado", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bible-playlist-"));
  const file = path.join(dir, "bible-playlist.json");
  const store = {
    items: [
      bible("b1", "mt", "Mateus", 3, [1], [4, 5]),
      bible("b2", "sl", "Salmos", 116, [13]),
    ],
    selectedId: "b2",
  };
  saved.writeJsonFileAtomic(file, store);
  const loaded = saved.readBiblePlaylistFile(file);
  assert.deepEqual(loaded.items.map((item) => item.id), ["b1", "b2"]);
  assert.deepEqual(loaded.items[0].lastVerseNumbers, [4, 5]);
  assert.deepEqual(loaded.items[1].lastVerseNumbers, [13]);
  assert.equal(loaded.selectedId, "b2");
});

test("arquivo da Biblia vazio ou corrompido volta lista vazia sem quebrar", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bible-playlist-bad-"));
  const file = path.join(dir, "bible-playlist.json");
  assert.deepEqual(saved.readBiblePlaylistFile(file), { items: [], selectedId: null });
  fs.writeFileSync(file, "");
  assert.deepEqual(saved.readBiblePlaylistFile(file), { items: [], selectedId: null });
  fs.writeFileSync(file, "[]");
  assert.deepEqual(saved.readBiblePlaylistFile(file), { items: [], selectedId: null });
  const parsed = saved.parseBiblePlaylist({
    items: [
      bible("ok", "jo", "Joao", 1, [1, 2]),
      { id: "bad", bookId: "jo", bookName: "Joao", chapter: 0, verseNumbers: [1] },
      { id: "empty", bookId: "jo", bookName: "Joao", chapter: 1, verseNumbers: [] },
    ],
    selectedId: "ok",
  });
  assert.deepEqual(parsed.items.map((item) => item.id), ["ok"]);
  assert.equal(parsed.selectedId, "ok");
});
