// Cabeçalho fixo na transição: em louvor (texto) e Bíblia só o bloco do texto recebe a transição;
// o cabeçalho fica fora das camadas animadas e não é remontado a cada troca de slide.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const app = fs.readFileSync(path.join(root, "src/ui/App.tsx"), "utf8");
const css = fs.readFileSync(path.join(root, "src/ui/styles.css"), "utf8");

function section(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, "não encontrou " + startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return source.slice(start, end > start ? end : undefined);
}

test("tela de projeção separa o cabeçalho fixo da área de texto animada", () => {
  const stage = section(app, "function ProjectionStage(", "const PROJECTION_TRANSITIONS");
  assert.match(stage, /layers\.every\(\(layer\) => isHeaderTextSlide\(layer\.state\)\)/);
  assert.match(stage, /<ProjectionCanvas state=\{topLayer\.state\} textLayers=/);
  assert.match(stage, /className="projection-stage-layer">/);
  assert.match(stage, /projection-text-layer/);
  const fixedBranch = stage.slice(stage.indexOf("if (fixedHeader)"), stage.indexOf("return <div className=\"projection-stage\">\n    {layers.map"));
  assert.doesNotMatch(fixedBranch, /projection-stage-layer\$\{|is-\$\{layer\.phase\}[^\n]*projection-stage-layer/);
  assert.match(fixedBranch, /<ProjectedSlideBody state=\{layer\.state\} \/>/);
});

test("cabeçalho continua no canvas fixo e o texto do slide vai para o corpo animável", () => {
  const canvas = section(app, "function ProjectionCanvas(", "function ProjectedSlideBody(");
  assert.match(canvas, /projected-title-strip bible-strip/);
  assert.match(canvas, /projected-title-strip"><span>LOUVOR/);
  assert.match(canvas, /\{textLayers \?\? <ProjectedSlideBody state=\{state\} \/>\}/);
  assert.doesNotMatch(canvas, /projected-verses/);
  const body = section(app, "function ProjectedSlideBody(", "type ProjectionTransition");
  assert.match(body, /projected-verses/);
  assert.match(body, /song-end-marker/);
  assert.doesNotMatch(body, /projected-title-strip/);
});

test("só louvor em texto e Bíblia usam o cabeçalho fixo; ilustrados, espera e avisos mantêm a transição anterior", () => {
  const fn = section(app, "function isHeaderTextSlide(", "\n}\n");
  assert.match(fn, /state\.mode !== "CONTENT"/);
  assert.match(fn, /state\.contentType === "bible"/);
  assert.match(fn, /songMode === "illustrated"/);
});

test("todas as transições animam também a camada de texto, sem regra que anime o cabeçalho", () => {
  for (const selector of [
    "transition-push.is-incoming",
    "transition-push.is-outgoing",
    "transition-push.from-previous.is-incoming",
    "transition-push.from-previous.is-outgoing",
    "transition-fade.is-incoming",
    "transition-zoom.is-incoming",
    "transition-wipe.is-incoming",
    "transition-wipe.from-previous.is-incoming",
  ]) {
    assert.ok(css.includes(".projection-text-layer." + selector + " {"), "falta animação para .projection-text-layer." + selector);
  }
  assert.match(css, /\.projection-text-stage \{[^}]*overflow: hidden;/);
  assert.doesNotMatch(css, /\.projected-title-strip[^{]*\{[^}]*animation/);
  assert.doesNotMatch(css, /\.projected-heading[^{]*\{[^}]*animation/);
});

test("nas camadas de texto transparentes, o texto anterior sai antes de o novo aparecer (fade, zoom e cortina)", () => {
  for (const selector of [
    "transition-fade.is-outgoing",
    "transition-zoom.is-outgoing",
    "transition-wipe.is-outgoing",
    "transition-wipe.from-previous.is-outgoing",
  ]) {
    assert.ok(css.includes(".projection-text-layer." + selector + " {"), "falta saída para .projection-text-layer." + selector);
  }
  assert.match(css, /\.projection-text-layer\.transition-fade\.is-incoming \{ animation-name: projection-text-fade-in; \}/);
  assert.match(css, /\.projection-text-layer\.transition-zoom\.is-incoming \{ animation-name: projection-text-zoom-in; \}/);
  assert.match(css, /@keyframes projection-wipe-out \{ from \{ clip-path: inset\(0 0 0 0\); \} to \{ clip-path: inset\(0 0 0 100%\); \} \}/);
  assert.match(css, /@keyframes projection-wipe-out-reverse \{ from \{ clip-path: inset\(0 0 0 0\); \} to \{ clip-path: inset\(0 100% 0 0\); \} \}/);
  assert.doesNotMatch(css, /\.projection-stage-layer\.transition-(fade|zoom|wipe)\.is-outgoing/);
});
