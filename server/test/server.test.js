import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { openDatabase } from "../src/db.js";
import { createSnapshotService } from "../src/services/snapshot.js";

const PASSWORD = "senha-de-teste-123";
let server;
let db;
let base;
let tmpDir;

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "projecao-server-"));
  const config = loadConfig({ ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "x".repeat(40), DATA_DIR: tmpDir, PORT: "0", LOGIN_MAX_ATTEMPTS: "3" });
  ({ db } = openDatabase(config));
  server = createApp({ config, db, snapshots: createSnapshotService(db, config.cacheDir) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function login(password = PASSWORD, ip) {
  return fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
}

test("semeia o banco e expõe a versão 1", async () => {
  const response = await fetch(`${base}/api/sync/version`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, 1);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
});

test("bloqueia rotas protegidas sem sessão", async () => {
  assert.equal((await fetch(`${base}/api/songs/1`)).status, 401);
  const admin = await fetch(`${base}/admin`, { redirect: "manual" });
  assert.equal(admin.status, 303);
  assert.equal(admin.headers.get("location"), "/login");
});

test("edição pelo painel e pela API incrementa a versão e entra no snapshot", async () => {
  const ok = await login();
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get("set-cookie").split(";")[0];
  assert.match(ok.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);

  const current = await (await fetch(`${base}/api/songs/1`, { headers: { cookie } })).json();
  const put = await fetch(`${base}/api/songs/1`, {
    method: "PUT",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ number: 1, title: "O SANGUE DE JESUS TEM PODER (EDITADO)", stanzas: current.song.stanzas }),
  });
  assert.equal(put.status, 200);
  assert.equal((await put.json()).version, 2);

  const form = new URLSearchParams({ number: "999", title: "Louvor de teste", stanzas: "Primeira estrofe\nlinha 2\n\nlinha 3\n---\nSegunda estrofe" });
  const created = await fetch(`${base}/admin/songs`, {
    method: "POST", redirect: "manual",
    headers: { cookie, "Content-Type": "application/x-www-form-urlencoded", Origin: base },
    body: form,
  });
  assert.equal(created.status, 303);
  const song999 = await (await fetch(`${base}/api/songs/999`, { headers: { cookie } })).json();
  assert.deepEqual(song999.song.stanzas, ["Primeira estrofe\nlinha 2\n\nlinha 3", "Segunda estrofe"]);
  assert.equal(song999.version, 3);

  const crossSite = await fetch(`${base}/admin/songs/999/delete`, {
    method: "POST", redirect: "manual", headers: { cookie, Origin: "https://malicioso.example" },
  });
  assert.equal(crossSite.status, 403);

  const snapshot = await fetch(`${base}/api/sync/snapshot`);
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.headers.get("x-data-version"), "3");
  const file = path.join(tmpDir, "snap.sqlite");
  fs.writeFileSync(file, zlib.gunzipSync(Buffer.from(await snapshot.arrayBuffer())));
  const copy = new DatabaseSync(file, { readOnly: true });
  assert.equal(copy.prepare("SELECT title FROM songs WHERE number=1").get().title, "O SANGUE DE JESUS TEM PODER (EDITADO)");
  assert.equal(copy.prepare("SELECT count(*) AS c FROM song_slides WHERE song_id='collection-2027:999'").get().c, 2);
  assert.equal(copy.prepare("SELECT count(*) AS c FROM songs_fts WHERE songs_fts MATCH 'editado'").get().c, 1);
  assert.equal(copy.prepare("PRAGMA journal_mode").get().journal_mode, "delete");
  copy.close();
});

test("valida entrada da API", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const bad = await fetch(`${base}/api/songs`, {
    method: "POST", headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ number: 1000, title: "", stanzas: [] }),
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).details.length, 3);
});

test("serve arquivos de atualização com proteção de caminho", async () => {
  const updates = path.join(tmpDir, "updates");
  fs.mkdirSync(updates, { recursive: true });
  fs.writeFileSync(path.join(updates, "latest.yml"), "version: 0.2.0\n");
  const yml = await fetch(`${base}/updates/latest.yml`);
  assert.equal(yml.status, 200);
  assert.equal(await yml.text(), "version: 0.2.0\n");
  const partial = await fetch(`${base}/updates/latest.yml`, { headers: { Range: "bytes=0-6" } });
  assert.equal(partial.status, 206);
  assert.equal(await partial.text(), "version");
  assert.equal((await fetch(`${base}/updates/..%2Fprojecao.sqlite`)).status, 404);
});

test("rate limit no login", async () => {
  for (let i = 0; i < 3; i += 1) assert.equal((await login("errada-errada")).status, 401);
  assert.equal((await login("errada-errada")).status, 429);
  assert.equal((await login()).status, 429);
});
