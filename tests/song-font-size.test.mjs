// Tamanho da fonte dos Louvores: independente da Bíblia, e no Padrão o louvor segue 100% o visual original.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const app = read("src/ui/App.tsx");
const css = read("src/ui/styles.css");
const main = read("electron/main.ts");
const preload = read("electron/preload.ts");
const dts = read("src/global.d.ts");

function section(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, "não encontrou " + startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return source.slice(start, end > start ? end : undefined);
}

test("IPC e preload do tamanho dos Louvores existem e são separados da Bíblia", () => {
  assert.match(main, /ipcMain\.handle\("settings:setSongFontSize"/);
  assert.match(main, /ipcMain\.handle\("settings:setBibleFontSize"/);
  assert.match(preload, /setSongFontSize:[\s\S]*?ipcRenderer\.invoke\("settings:setSongFontSize", size\)/);
  assert.match(preload, /setBibleFontSize:[\s\S]*?ipcRenderer\.invoke\("settings:setBibleFontSize", size\)/);
  assert.match(dts, /setSongFontSize: \(size: ProjectionState\["songFontSize"\]\) => Promise<ProjectionState>/);
  assert.match(dts, /songFontSize: "compact" \| "medium" \| "balanced" \| "large" \| "xlarge";/);
});

test("song_font_size e bible_font_size usam chaves diferentes e cada IPC só grava a sua", () => {
  const songBody = main.slice(main.indexOf('ipcMain.handle("settings:setSongFontSize"'));
  const songBlock = songBody.slice(0, songBody.indexOf("});") + 3);
  assert.match(songBlock, /writeSetting\("song_font_size", size\)/);
  assert.doesNotMatch(songBlock, /bible_font_size|bibleFontSize/);
  assert.match(songBlock, /assertOperator\(event\)/);
  for (const size of ["compact", "medium", "balanced", "large", "xlarge"]) assert.ok(songBlock.includes(`size !== "${size}"`), `valida ${size}`);

  const bibleBody = main.slice(main.indexOf('ipcMain.handle("settings:setBibleFontSize"'));
  const bibleBlock = bibleBody.slice(0, bibleBody.indexOf("});") + 3);
  assert.match(bibleBlock, /writeSetting\("bible_font_size", size\)/);

  assert.match(main, /function readSongFontSize\(\): SongFontSize \{\s*const size = readSetting\("song_font_size"\)/);
  assert.match(main, /function readBibleFontSize\(\): BibleFontSize \{\s*const size = readSetting\("bible_font_size"\)/);
  assert.match(main, /projectionState\.songFontSize = readSongFontSize\(\);/);
  assert.match(main, /songFontSize: "balanced"/);
});

test("Padrão não aplica classe: louvor fica com o CSS original", () => {
  const fn = section(app, "function songSizeClass(", "function SongFontSizePicker(");
  assert.match(fn, /state\.contentType !== "song" \|\| illustrated \|\| size === "balanced"\) return "";/);
  assert.match(app, /\$\{songSizeClass\(state, liveIllustratedSong\)\}/);
  assert.doesNotMatch(css, /song-size-balanced/);
  assert.doesNotMatch(css, /\.projection-canvas\.song-projection \{/);
  assert.match(css, /\.projected-text \{[^}]*font: 600 clamp\(8px, 7\.5cqh, 170px\)\/1\.2/);
  assert.match(css, /\.projection-canvas \{[^}]*padding: 5% 4% 6%;/);
});

test("níveis diferentes do Padrão usam os tetos e margens propostos, sem mexer no título da faixa", () => {
  assert.match(css, /\.projection-canvas\.song-projection\.song-size-compact \.projected-text \{ font-size: clamp\(8px, 6\.4cqh, 170px\); \}/);
  assert.match(css, /\.projection-canvas\.song-projection\.song-size-medium \.projected-text \{ font-size: clamp\(8px, 7cqh, 170px\); \}/);
  assert.match(css, /\.projection-canvas\.song-projection\.song-size-large \.projected-text \{ font-size: clamp\(8px, 9cqh, 170px\); \}/);
  assert.match(css, /\.projection-canvas\.song-projection\.song-size-xlarge \.projected-text \{ font-size: clamp\(8px, 10\.5cqh, 170px\); \}/);
  assert.match(css, /\.projection-canvas\.song-projection\.song-size-large \{ padding-left: 3%; padding-right: 3%; \}/);
  assert.match(css, /\.projection-canvas\.song-projection\.song-size-xlarge \{ padding-left: 2\.5%; padding-right: 2\.5%; \}/);
  const songRules = css.split("\n").filter((line) => line.includes("song-projection"));
  assert.ok(songRules.length >= 5);
  for (const rule of songRules) {
    assert.doesNotMatch(rule, /bible/);
    if (rule.includes("projected-title-strip")) assert.doesNotMatch(rule, /font/);
  }
});

test("Bíblia e slides ilustrados não recebem a classe dos Louvores e o ajuste automático recalcula", () => {
  const fn = section(app, "function songSizeClass(", "function SongFontSizePicker(");
  assert.match(fn, /illustrated/);
  assert.match(app, /const liveIllustratedSong = state\.mode === "CONTENT" && state\.contentType === "song" && state\.songMode === "illustrated"/);
  const bibleRules = css.split("\n").filter((line) => line.includes("bible-size-") || line.includes("bible-projection"));
  for (const rule of bibleRules) assert.doesNotMatch(rule, /song-size|song-projection/);
  assert.match(css, /\.bible-projection \.projected-text \{ max-width: 100%; font-size: clamp\(8px, var\(--bible-verse-max, 10\.6cqh\), 300px\); line-height: 1\.3; \}/);
  const deps = [...app.matchAll(/\}, \[[^\]]*state\.bibleFontSize[^\]]*\]\);/g)].map((m) => m[0]);
  assert.equal(deps.length, 2);
  for (const d of deps) assert.match(d, /state\.songFontSize/);
  // ajuste automático continua sendo o limite: a busca de tamanho parte do font-size calculado pelo CSS
  const body = section(app, "function ProjectedSlideBody(", "type ProjectionTransition");
  assert.match(body, /const high = Number\.parseFloat\(getComputedStyle\(text\)\.fontSize\);/);
});

test("controles: tamanho da fonte fica somente na área do operador, fora de Templates", () => {
  assert.match(app, /\{!showingIllustrated && <SongFontSizePicker state=\{state\}/);
  assert.match(app, /<BibleFontSizePicker state=\{state\} onSelect=\{\(size\) => \{ void selectBibleFontSize\(size\); \}\}/);
  const templates = section(app, "function TemplatesPanel(", "function StanzaPreviewCard(");
  assert.doesNotMatch(templates, /FontSizePicker|size-template-section|Tamanho da fonte d/);
  assert.match(templates, /transition-template-section/);
  assert.match(templates, /standby-template-section/);
  assert.match(app, /window\.projectionApp\.setSongFontSize\(size\)/);
  assert.match(app, /window\.projectionApp\.setBibleFontSize\(size\)/);
});

test("seletor de fonte continua clicável durante a projeção ativa", () => {
  assert.match(css, /\.workspace\.projection-locked \.library-panel \.song-size-quick[\s\S]*pointer-events:\s*auto/);
  assert.match(css, /\.workspace\.projection-locked \.library-panel \.bible-size-quick[\s\S]*pointer-events:\s*auto/);
});
