import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");
const playlist = require(path.join(root, "dist-electron", "personalPlaylist.js"));

const record = (id, filePath, format = "pdf") => ({ id, name: path.basename(filePath), format, path: filePath });

test("adicionar vários arquivos mantém a ordem e não troca o item selecionado", () => {
  let store = playlist.emptyPersonalPlaylist();
  store = playlist.addPersonalPlaylistRecords(store, [record("a", "/estudos/aula1.pdf")]).store;
  assert.equal(store.selectedId, "a");
  const outcome = playlist.addPersonalPlaylistRecords(store, [record("b", "/estudos/aula2.pptx", "pptx"), record("c", "/estudos/aula3.pdf")]);
  store = outcome.store;
  assert.deepEqual(store.items.map((item) => item.id), ["a", "b", "c"]);
  assert.equal(store.selectedId, "a");
  assert.deepEqual(store.items.map((item) => item.lastSlidePosition), [1, 1, 1]);
});

test("arquivo repetido não duplica e arquivo além do limite é ignorado", () => {
  let store = playlist.addPersonalPlaylistRecords(playlist.emptyPersonalPlaylist(), [record("a", "/e/a.pdf")]).store;
  const again = playlist.addPersonalPlaylistRecords(store, [record("novo", "/e/a.pdf")]);
  assert.equal(again.store.items.length, 1);
  assert.deepEqual(again.addedIds, ["a"]);
  const many = Array.from({ length: playlist.PERSONAL_PLAYLIST_LIMIT + 3 }, (_, i) => record("x" + i, "/e/x" + i + ".pdf"));
  const full = playlist.addPersonalPlaylistRecords(playlist.emptyPersonalPlaylist(), many);
  assert.equal(full.store.items.length, playlist.PERSONAL_PLAYLIST_LIMIT);
  assert.equal(full.skipped, 3);
});

test("reordenar sobe e desce sem sair das pontas", () => {
  let store = playlist.addPersonalPlaylistRecords(playlist.emptyPersonalPlaylist(), [record("a", "/a"), record("b", "/b"), record("c", "/c")]).store;
  store = playlist.movePersonalPlaylistRecord(store, "c", -1);
  assert.deepEqual(store.items.map((item) => item.id), ["a", "c", "b"]);
  store = playlist.movePersonalPlaylistRecord(store, "a", -1);
  assert.deepEqual(store.items.map((item) => item.id), ["a", "c", "b"]);
  store = playlist.movePersonalPlaylistRecord(store, "b", 1);
  assert.deepEqual(store.items.map((item) => item.id), ["a", "c", "b"]);
  store = playlist.movePersonalPlaylistRecord(store, "b", -1);
  assert.deepEqual(store.items.map((item) => item.id), ["a", "b", "c"]);
});

test("remover o selecionado escolhe o vizinho e remover outro mantém a seleção", () => {
  let store = playlist.addPersonalPlaylistRecords(playlist.emptyPersonalPlaylist(), [record("a", "/a"), record("b", "/b"), record("c", "/c")]).store;
  store = playlist.selectPersonalPlaylistRecord(store, "b");
  const withoutC = playlist.removePersonalPlaylistRecord(store, "c");
  assert.equal(withoutC.selectedId, "b");
  const withoutB = playlist.removePersonalPlaylistRecord(store, "b");
  assert.deepEqual(withoutB.items.map((item) => item.id), ["a", "c"]);
  assert.equal(withoutB.selectedId, "c");
  const empty = playlist.removePersonalPlaylistRecord(playlist.removePersonalPlaylistRecord(withoutB, "a"), "c");
  assert.equal(empty.selectedId, null);
});

test("lembra o último slide de cada arquivo e limita ao total", () => {
  let store = playlist.addPersonalPlaylistRecords(playlist.emptyPersonalPlaylist(), [record("a", "/a"), record("b", "/b")]).store;
  store = playlist.rememberPersonalPlaylistSlide(store, "a", 4, 10);
  store = playlist.rememberPersonalPlaylistSlide(store, "b", 2, 5);
  assert.deepEqual(store.items.map((item) => [item.lastSlidePosition, item.slideCount]), [[4, 10], [2, 5]]);
  store = playlist.rememberPersonalPlaylistSlide(store, "a", 99, 10);
  assert.equal(store.items[0].lastSlidePosition, 10);
  const invalid = playlist.rememberPersonalPlaylistSlide(store, "a", 0, 10);
  assert.equal(invalid, store);
});

test("anterior e próxima apresentação da lista", () => {
  const store = playlist.addPersonalPlaylistRecords(playlist.emptyPersonalPlaylist(), [record("a", "/a"), record("b", "/b"), record("c", "/c")]).store;
  assert.equal(playlist.stepPersonalPlaylistId(store, "a", 1), "b");
  assert.equal(playlist.stepPersonalPlaylistId(store, "b", -1), "a");
  assert.equal(playlist.stepPersonalPlaylistId(store, "a", -1), null);
  assert.equal(playlist.stepPersonalPlaylistId(store, "c", 1), null);
});

test("persistência sobrevive a recarga, ignora conteúdo corrompido e marca arquivo sumido", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-playlist-"));
  const file = path.join(dir, "personal-playlist.json");
  const existing = path.join(dir, "existe.pdf");
  fs.writeFileSync(existing, "%PDF-1.4 conteudo");
  let store = playlist.addPersonalPlaylistRecords(playlist.emptyPersonalPlaylist(), [record("a", existing), record("b", path.join(dir, "sumiu.pptx"), "pptx")]).store;
  store = playlist.rememberPersonalPlaylistSlide(store, "a", 3, 8);
  store = playlist.selectPersonalPlaylistRecord(store, "b");
  playlist.writePersonalPlaylistFile(file, store);
  const restored = playlist.readPersonalPlaylistFile(file);
  assert.deepEqual(restored, store);
  const view = playlist.toPersonalPlaylistView(restored, (item) => fs.existsSync(item.path));
  assert.deepEqual(view.items.map((item) => item.available), [true, false]);
  assert.equal("path" in view.items[0], false);
  assert.equal(view.selectedId, "b");

  fs.writeFileSync(file, "{quebrado");
  assert.deepEqual(playlist.readPersonalPlaylistFile(file), playlist.emptyPersonalPlaylist());
  fs.writeFileSync(file, JSON.stringify({ items: [{ id: "z" }, null, { id: "ok", name: "ok.pdf", format: "pdf", path: existing, lastSlidePosition: 50, slideCount: 4 }, { id: "img", name: "x.png", format: "image", path: "/x.png" }], selectedId: "nada" }));
  const cleaned = playlist.readPersonalPlaylistFile(file);
  assert.deepEqual(cleaned.items.map((item) => item.id), ["ok"]);
  assert.equal(cleaned.items[0].lastSlidePosition, 4);
  assert.equal(cleaned.selectedId, "ok");
  assert.deepEqual(playlist.readPersonalPlaylistFile(path.join(dir, "nao-existe.json")), playlist.emptyPersonalPlaylist());
});

test("troca de arquivo ao vivo em Estudos é permitida só dentro de Estudos e a leitura aceita qualquer item da lista", () => {
  const main = fs.readFileSync(path.join(root, "electron", "main.ts"), "utf8");
  const show = main.slice(main.indexOf('ipcMain.handle("projection:showPersonalSlide"'), main.indexOf('ipcMain.handle("projection:navigate"'));
  assert.match(show, /switchingStudies = projectionState\.mode === "CONTENT" && projectionState\.contentType === "personal"/);
  assert.match(show, /projectionState\.mode === "CONTENT" && !switchingStudies/);
  assert.match(show, /personalPlaylist\.items\.find\(\(item\) => item\.id === id\)/);
  const read = main.slice(main.indexOf('ipcMain.handle("personal:read"'), main.indexOf('ipcMain.handle("standby:listNotices"'));
  assert.match(read, /personalPlaylist\.items\.find\(\(item\) => item\.id === id\)/);
  assert.doesNotMatch(read, /personalPresentationId !== id/);
  const choose = main.slice(main.indexOf('ipcMain.handle("personal:choose"'), main.indexOf('ipcMain.handle("personal:playlist"'));
  assert.match(choose, /multiSelections/);
});

test("ida e volta: A no slide 3, Play em B, Play em A retoma no slide 3, inclusive após recarregar", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "personal-playlist-resume-"));
  const file = path.join(dir, "personal-playlist.json");
  let store = playlist.addPersonalPlaylistRecords(playlist.emptyPersonalPlaylist(), [record("A", "/a.pdf"), record("B", "/b.pptx", "pptx")]).store;
  store = playlist.rememberPersonalPlaylistSlide(store, "A", 3, 10);
  store = playlist.rememberPersonalPlaylistSlide(store, "A", 3, 10);
  store = playlist.selectPersonalPlaylistRecord(store, "B");
  store = playlist.rememberPersonalPlaylistSlide(store, "B", 1, 8);
  store = playlist.rememberPersonalPlaylistSlide(store, "B", 2, 8);
  const a = store.items.find((item) => item.id === "A");
  assert.equal(a.lastSlidePosition, 3);
  playlist.writePersonalPlaylistFile(file, store);
  const restored = playlist.readPersonalPlaylistFile(file);
  assert.equal(restored.items.find((item) => item.id === "A").lastSlidePosition, 3);
  assert.equal(restored.items.find((item) => item.id === "B").lastSlidePosition, 2);
  const shrunk = playlist.parsePersonalPlaylistStore({ items: [{ id: "A", name: "a.pdf", format: "pdf", path: "/a.pdf", lastSlidePosition: 7, slideCount: 4 }], selectedId: "A" });
  assert.equal(shrunk.items[0].lastSlidePosition, 4);

  const main = fs.readFileSync(path.join(root, "electron", "main.ts"), "utf8");
  const show = main.slice(main.indexOf('ipcMain.handle("projection:showPersonalSlide"'), main.indexOf('ipcMain.handle("projection:navigate"'));
  assert.match(show, /rememberLivePersonalSlide\(\)/);
  const app = fs.readFileSync(path.join(root, "src", "ui", "App.tsx"), "utf8");
  assert.match(app, /fresh\.slideCount > 0[\s\S]{0,120}projectPersonalPlaylistItem\(fresh, fresh\.slideCount, fresh\.lastSlidePosition\)/);
  const panel = fs.readFileSync(path.join(root, "src", "ui", "PersonalSlidesPanel.tsx"), "utf8");
  assert.doesNotMatch(panel, /onDoubleClick/);
  assert.match(panel, /onClick=\{\(\) => onSelectItem\(item\.id\)\}/);
});
