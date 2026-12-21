// Regressão da tela preta da v1.0.13: a interface chamava métodos de window.projectionApp
// (getIllustratedCacheStatus, onIllustratedStatus, ...) que o preload.ts não expunha.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

function rendererFiles(dir = path.join(root, "src")) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return rendererFiles(full);
    return /\.(tsx?|jsx?)$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [full] : [];
  });
}

function preloadApiKeys() {
  const source = read("electron/preload.ts");
  const start = source.indexOf("const api = {");
  assert.ok(start >= 0, "preload.ts deve declarar `const api = {`");
  const end = source.indexOf("contextBridge.exposeInMainWorld", start);
  const body = source.slice(start, end);
  return new Set([...body.matchAll(/^  ([A-Za-z_]\w*):/gm)].map((m) => m[1]));
}

function declaredApiKeys() {
  const source = read("src/global.d.ts");
  const start = source.indexOf("projectionApp: {");
  const body = source.slice(start);
  return new Set([...body.matchAll(/^    ([A-Za-z_]\w*)[?]?:/gm)].map((m) => m[1]));
}

test("preload expõe todos os métodos de window.projectionApp usados pela interface", () => {
  const exposed = preloadApiKeys();
  const used = new Map();
  for (const file of rendererFiles()) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/window\.projectionApp\.([A-Za-z_]\w*)/g)) {
      if (!used.has(match[1])) used.set(match[1], path.relative(root, file));
    }
  }
  assert.ok(used.size > 10, "esperava encontrar chamadas a window.projectionApp na interface");
  const missing = [...used].filter(([name]) => !exposed.has(name));
  assert.deepEqual(missing, [], `Métodos usados pela interface mas não expostos no preload: ${JSON.stringify(missing)}`);
});

test("preload expõe todos os métodos declarados em src/global.d.ts", () => {
  const exposed = preloadApiKeys();
  const declared = [...declaredApiKeys()];
  assert.ok(declared.includes("getIllustratedCacheStatus"));
  const missing = declared.filter((name) => !exposed.has(name));
  assert.deepEqual(missing, []);
});

test("preload encaminha os canais IPC dos slides ilustrados e o modo de projeção", () => {
  const source = read("electron/preload.ts");
  for (const channel of ["illustrated:getStatus", "illustrated:sync", "songs:ensureIllustrated", "illustrated:status"]) {
    assert.ok(source.includes(`"${channel}"`), `preload.ts deve usar o canal ${channel}`);
  }
  assert.match(source, /ipcRenderer\.invoke\("projection:showSongSlide", songId, slidePosition, mode\)/);
  const main = read("electron/main.ts");
  for (const channel of ["illustrated:getStatus", "illustrated:sync", "songs:ensureIllustrated"]) {
    assert.ok(main.includes(`ipcMain.handle("${channel}"`), `main.ts deve registrar ${channel}`);
  }
});

test("abertura do banco local garante a tabela song_illustrated_slides (banco antigo da v1.0.12)", () => {
  const main = read("electron/main.ts");
  const fn = main.slice(main.indexOf("function openDatabaseConnection"), main.indexOf("function openUserDatabase"));
  assert.match(fn, /ensureIllustratedTableLocal\(database\)/);
});
