import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  addBiblePlaylistItem,
  canProjectBibleFromPlaylist,
  createBiblePlaylistItem,
  formatBibleReference,
  isLiveBibleChapter,
  rememberBiblePosition,
  removeBiblePlaylistItem,
  stepWithinChapter,
  versesToProject,
} from "../src/ui/biblePlaylist.ts";

const root = path.resolve(import.meta.dirname, "..");
const app = fs.readFileSync(path.join(root, "src/ui/App.tsx"), "utf8");

const standby = { mode: "STANDBY", contentType: null, bibleBookId: null, bibleChapter: null };
const liveMateus = { mode: "CONTENT", contentType: "bible", bibleBookId: "mt", bibleChapter: 3 };

test("adicionar várias referências na lista não altera o item no ar", () => {
  let list = [];
  const mateus = createBiblePlaylistItem("mt", "Mateus", 3, [1]);
  list = addBiblePlaylistItem(list, mateus);
  const apocalipse = createBiblePlaylistItem("ap", "Apocalipse", 5, [3]);
  list = addBiblePlaylistItem(list, apocalipse);
  list = addBiblePlaylistItem(list, createBiblePlaylistItem("jo", "João", 1, [1, 2, 3]));
  assert.equal(list.length, 3);
  assert.deepEqual(list.map((item) => formatBibleReference(item.bookName, item.chapter, item.verseNumbers)), [
    "Mateus 3:1",
    "Apocalipse 5:3",
    "João 1:1-3",
  ]);
  assert.deepEqual(liveMateus, { mode: "CONTENT", contentType: "bible", bibleBookId: "mt", bibleChapter: 3 });

  const addFn = app.slice(app.indexOf("function addBibleReferenceToPlaylist("), app.indexOf("function previewBiblePlaylistItem("));
  assert.doesNotMatch(addFn, /showBibleVerses|standby/);
  const previewFn = app.slice(app.indexOf("function previewBiblePlaylistItem("), app.indexOf("async function projectBiblePlaylistItem("));
  assert.doesNotMatch(previewFn, /showBibleVerses|standby/);
  assert.match(app, /onClick=\{\(\) => previewBiblePlaylistItem\(item\)\} onDoubleClick=\{\(\) => \{[^]*?void projectBiblePlaylistItem\(item\); \}\}/);
});

test("troca direta ao vivo entre itens da lista sem encerrar a projeção", () => {
  assert.equal(canProjectBibleFromPlaylist(standby), true);
  assert.equal(canProjectBibleFromPlaylist(liveMateus), true);
  assert.equal(canProjectBibleFromPlaylist({ mode: "CONTENT", contentType: "song", bibleBookId: null, bibleChapter: null }), false);
  assert.equal(canProjectBibleFromPlaylist({ mode: "CONTENT", contentType: "personal", bibleBookId: null, bibleChapter: null }), false);
  const projectFn = app.slice(app.indexOf("async function projectBiblePlaylistItem("), app.indexOf("function removeBiblePlaylistEntry("));
  assert.match(projectFn, /showBibleVerses\(item\.bookId, item\.chapter, verses\)/);
  assert.doesNotMatch(projectFn, /standby/);
  const verseClick = app.slice(app.indexOf('className="bible-verse-list"'), app.indexOf("<PersonalSlidesPanel"));
  assert.doesNotMatch(verseClick, /projectBibleVerse/);
  assert.doesNotMatch(verseClick, /<button/);
  assert.doesNotMatch(verseClick, /bible-verse-add/);
  assert.match(verseClick, /biblePanelShowsLiveChapter && !multiSelectionEnabled \? void goToLiveBibleVerse\(verse\.verse\) : chooseBibleVerse\(verse\.verse\)/);
  assert.match(app, /className="bible-add-to-playlist"[^>]*onClick=\{\(\) => addBibleReferenceToPlaylist\(selectedVerse\)\}/);
});

test("cada item lembra o último versículo ao alternar Mateus, Apocalipse e Mateus", () => {
  const mateus = createBiblePlaylistItem("mt", "Mateus", 3, [1]);
  const apocalipse = createBiblePlaylistItem("ap", "Apocalipse", 5, [3]);
  let list = addBiblePlaylistItem(addBiblePlaylistItem([], mateus), apocalipse);
  let liveId = mateus.id;
  list = rememberBiblePosition(list, liveId, [2]);
  list = rememberBiblePosition(list, liveId, [3]);
  list = rememberBiblePosition(list, liveId, [4]);
  list = rememberBiblePosition(list, liveId, [5]);
  liveId = apocalipse.id;
  assert.deepEqual(versesToProject(list.find((item) => item.id === liveId)), [3]);
  liveId = mateus.id;
  assert.deepEqual(versesToProject(list.find((item) => item.id === liveId)), [5]);
  assert.deepEqual(list.find((item) => item.id === mateus.id).verseNumbers, [1]);
  const removed = removeBiblePlaylistItem(list, apocalipse.id);
  assert.equal(removed.length, 1);
  assert.deepEqual(versesToProject(removed[0]), [5]);
});

test("setas e clique manual ficam no capítulo atual", () => {
  assert.deepEqual(stepWithinChapter([5], 1, 17), [6]);
  assert.deepEqual(stepWithinChapter([17], 1, 17), [17]);
  assert.deepEqual(stepWithinChapter([1], -1, 17), [1]);
  assert.deepEqual(stepWithinChapter([2, 3, 4], 1, 5), [3, 4, 5]);
  assert.deepEqual(stepWithinChapter([3, 4, 5], 1, 5), [3, 4, 5]);
  assert.equal(isLiveBibleChapter(liveMateus, "mt", 3), true);
  assert.equal(isLiveBibleChapter(liveMateus, "mt", 4), false);
  assert.equal(isLiveBibleChapter(liveMateus, "ap", 5), false);
  assert.equal(isLiveBibleChapter(standby, "mt", 3), false);
  const main = fs.readFileSync(path.join(root, "electron/main.ts"), "utf8");
  const nav = main.slice(main.indexOf("function navigateLiveSlide("), main.indexOf("function projectBibleVerses("));
  assert.match(nav, /count\.count - Math\.max\(\.\.\.current\)/);
  assert.doesNotMatch(nav, /bibleChapter \+ 1|bibleChapter - 1/);
  assert.match(app, /biblePanelShowsLiveChapter && !multiSelectionEnabled \? void goToLiveBibleVerse/);
});

test("lista de louvores continua intacta", () => {
  assert.match(app, /function addSongToPlaylist\(song: SongSummary\)/);
  assert.match(app, /onDoubleClick=\{\(\) => \{ if \(songScreenLocked\) showToast\("Não é possível trocar a lista durante a projeção de um louvor/);
  assert.match(app, /if \(state\.mode === "CONTENT"\) \{\s*showToast\("Já existe uma projeção ativa\. Pressione Esc para voltar ao lobby\."\);/);
  assert.match(app, /disabled=\{projectionLocked\} aria-label=\{songProjectionBlockedByBible/);
  assert.match(app, /const songScreenLocked = songProjectionActive && libraryMode === "songs";/);
});


test("botao de play do item no ar recebe o anel de destaque pelo estado, nao pelo foco", () => {
  assert.match(app, /bible-queue-project\$\{isLiveItem \? " is-live" : ""\}/);
  assert.match(app, /const isLiveItem = bibleLiveActive && liveBibleItemId === item\.id;/);
  const css = fs.readFileSync(path.join(root, "src/ui/styles.css"), "utf8");
  assert.match(css, /\.bible-queue-project\.is-live \{ outline: 2px solid #aaa5ff; outline-offset: 2px; \}/);
  assert.match(css, /button:focus-visible,input:focus-visible \{ outline: 2px solid #aaa5ff; outline-offset: 2px; \}/);
});
