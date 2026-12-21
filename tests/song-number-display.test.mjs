// Regra da v1.0.15: na projeção o número fica oculto só para louvores "CIAS - ...";
// na busca, na lista e na playlist o número aparece para todos os louvores.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const BT = String.fromCharCode(96);
const BS = String.fromCharCode(92);

function projectionNumberExpressions() {
  const main = read("electron/main.ts");
  const start = main.indexOf("function projectSongSlide(");
  assert.ok(start >= 0, "main.ts deve declarar projectSongSlide");
  const end = main.indexOf("\nfunction ", start + 10);
  const body = main.slice(start, end > start ? end : undefined);
  return [...body.matchAll(/songNumber:\s*(.+\?\s*null\s*:\s*\w+\.number),/g)].map((m) => m[1]);
}

test("projeção oculta o número apenas para títulos CIAS - (modo ilustrado e modo texto)", () => {
  const exprs = projectionNumberExpressions();
  assert.equal(exprs.length, 2, "esperava a regra de songNumber no modo ilustrado e no modo texto");
  const samples = [
    ["CIAS - MEU DEUS, MEU PAI", 828, null],
    ["cias - sou uma criança feliz", 856, null],
    ["CIAS- UMA OVELHINHA", 852, null],
    ["TEU POVO CLAMA", 847, 847],
    ["O SANGUE DE JESUS TEM PODER", 1, 1],
    ["GL - TITULO ANTIGO", 900, 900],
    ["CIANO", 12, 12],
  ];
  for (const expr of exprs) {
    const fn = new Function("slide", "illSlide", "return " + expr + ";");
    for (const [title, number, expected] of samples) {
      const slide = { title, number };
      assert.equal(fn(slide, slide), expected, expr + " com título " + title);
    }
  }
});

function sqlAfter(source, marker) {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, "marcador não encontrado: " + marker);
  const open = source.indexOf(BT, at);
  const close = source.indexOf(BT, open + 1);
  return source.slice(open + 1, close);
}

test("busca por número no app encontra qualquer louvor, inclusive CIAS e antigos GL", () => {
  const main = read("electron/main.ts");
  const handlerStart = main.indexOf('ipcMain.handle("songs:search"');
  assert.ok(handlerStart >= 0);
  const handler = main.slice(handlerStart, main.indexOf('ipcMain.handle("songs:get"', handlerStart));
  assert.doesNotMatch(handler, /NOT LIKE 'GL - %'/, "a busca não deve excluir louvores pelo prefixo GL");

  const unescapeSql = (sql) => sql.replaceAll(BS + BS, BS);
  const numericSql = unescapeSql(sqlAfter(handler, "const numericPrefixMatches"));
  const titleTemplate = unescapeSql(sqlAfter(handler, "const titleMatches"));

  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE songs (id TEXT PRIMARY KEY, number INTEGER NOT NULL, title TEXT NOT NULL, normalized_title TEXT NOT NULL);"
    + "CREATE TABLE song_slides (id TEXT PRIMARY KEY, song_id TEXT NOT NULL);"
    + "CREATE TABLE song_illustrated_slides (id INTEGER PRIMARY KEY, song_id TEXT NOT NULL);");
  const songs = [
    [1, "O SANGUE DE JESUS TEM PODER"],
    [828, "CIAS - MEU DEUS, MEU PAI"],
    [847, "TEU POVO CLAMA"],
  ];
  for (const [number, title] of songs) {
    const id = "collection-2027:" + String(number).padStart(3, "0");
    db.prepare("INSERT INTO songs VALUES(?,?,?,?)").run(id, number, title, title.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, ""));
    db.prepare("INSERT INTO song_slides VALUES(?,?)").run(id + ":s1", id);
  }

  const numeric = (query) => db.prepare(numericSql).all(query + "%", query + "%", Number(query)).map((r) => r.number);
  assert.ok(numeric("828").includes(828), "busca 828 deve achar o louvor CIAS");
  assert.ok(numeric("847").includes(847), "busca 847 deve achar o antigo GL");
  assert.deepEqual(numeric("82"), [828]);

  const titleSql = titleTemplate.replace("${titleConditions}", "s.normalized_title LIKE ? ESCAPE '\\'");
  const byTitle = (query, token) => db.prepare(titleSql).all("%" + token + "%", Number(query), Number(query), query, query + "%").map((r) => r.number);
  assert.deepEqual(byTitle("828", "828"), [828], "consulta textual com número deve achar o CIAS 828");
  assert.ok(byTitle("meu deus", "meu").includes(828));
  assert.ok(byTitle("teu povo", "teu").includes(847));
});

test("lista, detalhe e playlist mostram o número de todos os louvores", () => {
  const app = read("src/ui/App.tsx");
  assert.doesNotMatch(app, /isGroupSong|Grupo de Louvor|GRUPO DE LOUVOR/);
  assert.match(app, /<span className="song-number">\{String\(song\.number\)\.padStart\(2, "0"\)\}<\/span>/);
  const playlistNumber = "<small>{" + BT + "Louvor ${String(song.number).padStart(2, \"0\")}" + BT + "}</small>";
  assert.ok(app.includes(playlistNumber), "playlist deve mostrar Louvor <número> para todos");
});
