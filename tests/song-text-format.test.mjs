// Correções de louvores: marcadores de voz (H/M), INSTRUMENTOS/INSTRUMENTAL, colunas do "Tu és Santo" e modo texto das CIAs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { isInstrumentalLine, isVoiceMarkerSegment, normalizeSongLine, normalizeSongText, songColumnRows } from "../src/ui/songTextFormat.ts";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("1453: (M)/(H) colados no início da linha vão para o fim, como no resto do catálogo", () => {
  const slide = "(M)EU NÃO POSSO FUGIR DO TEU ESPÍRITO\n(H)NEM FICAR DISTANTE DO TEU AMOR\nSE EU SUBIR ATÉ OS CÉUS,\nSE AO ABISMO EU DESCER,\nSEI QUE ALI (M)\n(SEI QUE ALI) (H)\nTU ESTÁS.";
  assert.equal(normalizeSongText(slide), "EU NÃO POSSO FUGIR DO TEU ESPÍRITO (M)\nNEM FICAR DISTANTE DO TEU AMOR (H)\nSE EU SUBIR ATÉ OS CÉUS,\nSE AO ABISMO EU DESCER,\nSEI QUE ALI (M)\n(SEI QUE ALI) (H)\nTU ESTÁS.");
});

test("1398 e 1545: outros marcadores no início também vão para o fim", () => {
  assert.equal(normalizeSongLine("(M)EM TODA A MINHA VIDA"), "EM TODA A MINHA VIDA (M)");
  assert.equal(normalizeSongLine("(M)VEM, VEM NOS BUSCAR"), "VEM, VEM NOS BUSCAR (M)");
});

test("marcadores que já estão no fim ou sozinhos na linha não mudam", () => {
  for (const line of ["NESTA HORA DE CLAMOR (M)", "PELO SANGUE DE JESUS (H)", "(SERVAS)", "(VARÕES)", "(TODOS)", "(TODOS) (2X)", "VEM COMIGO, (H)", "HONRA E PODER AO REI DOS REIS POIS (T)"]) {
    assert.equal(normalizeSongLine(line), line);
  }
  assert.equal(normalizeSongText(normalizeSongText("(M)EU NÃO POSSO")), "EU NÃO POSSO (M)", "normalização é idempotente");
});

test("rótulos de voz sem parênteses, duplicados ou com '<' são padronizados", () => {
  assert.equal(normalizeSongText("SENHORAS\n(SENHORAS)\nGRANDE AMOR, Ó GRANDE AMOR,"), "(SENHORAS)\nGRANDE AMOR, Ó GRANDE AMOR,");
  assert.equal(normalizeSongLine("SERVAS"), "(SERVAS)");
  assert.equal(normalizeSongLine("VARÕES"), "(VARÕES)");
  assert.equal(normalizeSongLine("FAZEI ISTO EM MEMÓRIA DE MIM <TODOS"), "FAZEI ISTO EM MEMÓRIA DE MIM (TODOS)");
  assert.equal(normalizeSongLine("TODOS OS DIAS,"), "TODOS OS DIAS,", "palavra comum não vira marcador");
});

test("rótulos de voz por extenso recebem o destaque de voz", () => {
  for (const seg of ["(H)", "(M)", "(T)", "[H]", "(SERVAS)", "(VARÕES)", "(TODOS)", "(SENHORAS)", "(SOLO)"]) assert.ok(isVoiceMarkerSegment(seg), seg);
  for (const seg of ["(2X)", "(SHEKINAH)", "(SEI QUE ALI)", "TEXTO"]) assert.ok(!isVoiceMarkerSegment(seg), seg);
});

test("132 e 1813: INSTRUMENTAL é reconhecido como parte instrumental (ganha o desenho)", () => {
  for (const line of ["INSTRUMENTOS", "INSTRUMENTAL", " instrumental ", "INSTRUMENTOS:"]) assert.ok(isInstrumentalLine(line), line);
  for (const line of ["INSTRUMENTO EM TUAS MÃOS", "UM INSTRUMENTO TEU,", "SÊ, ENTÃO, UM INSTRUMENTO"]) assert.ok(!isInstrumentalLine(line), line);
  const app = read("src/ui/App.tsx");
  assert.match(app, /<InstrumentIcon className=\{noteClass\} \/>/, "o desenho é SVG, não depende da fonte ter ♪");
  assert.doesNotMatch(app, /aria-hidden="true">♪</);
});

test("Tu és Santo (1847): slides com colunas alinhadas por espaços viram duas colunas", () => {
  const slide = "TU ÉS SANTO       (TU ÉS SANTO)\nPODEROSO          (PODEROSO)\nTU ÉS DIGNO       (TU ÉS DIGNO)\nDE ADORAÇÃO    (DE ADORAÇÃO)";
  const rows = songColumnRows(slide.split("\n"));
  assert.ok(rows);
  assert.deepEqual(rows[0], { left: "TU ÉS SANTO", right: "(TU ÉS SANTO)" });
  assert.deepEqual(rows[3], { left: "DE ADORAÇÃO", right: "(DE ADORAÇÃO)" });
  const slide10 = "E EU CANTO                    ELE VIVO ESTÁ\nE LOUVO                         ELE RESSURGIU\n(TODOS)";
  const rows10 = songColumnRows(slide10.split("\n"));
  assert.deepEqual(rows10[0], { left: "E EU CANTO", right: "ELE VIVO ESTÁ" });
  assert.deepEqual(rows10[2], { left: "(TODOS)", right: null });
});

test("slides comuns, inclusive com espaço duplo de digitação, continuam centralizados como antes", () => {
  assert.equal(songColumnRows(["AMO AO SENHOR", "DE TODO O MEU CORAÇÃO;"]), null);
  assert.equal(songColumnRows(["POIS COM FÉ  (POIS COM FÉ)", "NÓS CLAMAMOS"]), null);
  assert.equal(songColumnRows(["ORA VEM  (VEM)", "VEM   (VEM)", "JESUS!"]), null, "uma única linha com vão não vira coluna");
  assert.match(read("src/ui/styles.css"), /\.song-text-lines\.song-columns \{[^}]*display: inline-grid/);
});

test("CIAs: o play da lista respeita o Modo texto escolhido pelo operador", () => {
  const app = read("src/ui/App.tsx");
  const start = app.indexOf("async function startSongProjection");
  const body = app.slice(start, app.indexOf("function moveStanza", start));
  assert.match(body, /songViewMode === "text"/);
  assert.match(body, /mode = "text"/);
  assert.match(app, /onProject=\{\(\) => void projectSlide\(slide\.position, "text"\)\}/);
});
