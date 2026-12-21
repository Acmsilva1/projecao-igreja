import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import zlib from "node:zlib";
import { createApp } from "../server/src/app.js";
import { loadConfig } from "../server/src/config.js";
import { openDatabase } from "../server/src/db.js";
import { createSnapshotService } from "../server/src/services/snapshot.js";

const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");
const { SyncClient, readDataVersion } = require("../dist-electron/sync.js");

const root = path.resolve(import.meta.dirname, "..");
const PASSWORD = "senha-de-teste-123";
let tmpDir;
let server;
let serverDb;
let base;
let localPath;
let mainDb;
let canApply = false;
let replaced = 0;
let client;
let remoteVersion;

const songTitle = (number) => mainDb.prepare("SELECT title FROM songs WHERE number=?").get(number).title;

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "projecao-sync-"));
  const config = loadConfig({ ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "y".repeat(40), DATA_DIR: path.join(tmpDir, "server") });
  ({ db: serverDb } = openDatabase(config));
  remoteVersion = Number(serverDb.prepare("SELECT value FROM app_metadata WHERE key='data_version'").get().value);
  server = createApp({ config, db: serverDb, snapshots: createSnapshotService(serverDb, config.cacheDir) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  fs.mkdirSync(path.join(tmpDir, "local"));
  localPath = path.join(tmpDir, "local", "projecao.sqlite");
  fs.copyFileSync(path.join(root, "data", "projecao.sqlite"), localPath);
  mainDb = new Database(localPath);
  mainDb.prepare("UPDATE app_metadata SET value='0' WHERE key='data_version'").run();
  mainDb.prepare("INSERT INTO settings(key,value_json) VALUES('projection_background',?)").run(JSON.stringify("assets/fundo.png"));

  client = new SyncClient({
    serverUrl: base,
    dbPath: localPath,
    stateFile: path.join(tmpDir, "local", "sync-state.json"),
    openDatabase: (file) => new Database(file),
    canApply: () => canApply,
    closeDatabase: () => mainDb.close(),
    reopenDatabase: () => { mainDb = new Database(localPath); },
    onDataReplaced: () => { replaced += 1; },
    timeoutMs: 3000,
  }, readDataVersion(mainDb));
});

after(() => {
  mainDb?.close();
  server?.close();
  serverDb?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("baixa o snapshot, mas só troca o banco quando a projeção está em standby", async () => {
  assert.equal(readDataVersion(mainDb), 0);
  canApply = false;
  await client.syncNow();
  assert.equal(client.getStatus().state, "pending");
  assert.equal(readDataVersion(mainDb), 0, "banco local intacto durante a projeção");
  canApply = true;
  assert.equal(client.applyPendingIfSafe(), true);
  assert.equal(readDataVersion(mainDb), remoteVersion);
  assert.equal(client.getStatus().state, "updated");
  assert.ok(client.getStatus().lastSyncAt);
  assert.equal(replaced, 1);
  assert.equal(mainDb.prepare("SELECT value_json FROM settings WHERE key='projection_background'").get().value_json, JSON.stringify("assets/fundo.png"));
  assert.equal(fs.existsSync(`${localPath}.download.tmp`), false);
});

test("edição no servidor chega ao banco local na próxima sincronização", async () => {
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: PASSWORD }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const { song } = await (await fetch(`${base}/api/songs/1`, { headers: { cookie } })).json();
  const put = await fetch(`${base}/api/songs/1`, {
    method: "PUT", headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ number: 1, title: "O SANGUE DE JESUS TEM PODER (SYNC)", stanzas: [...song.stanzas, "ESTROFE NOVA"] }),
  });
  assert.equal((await put.json()).version, remoteVersion + 1);
  const started = Date.now();
  await client.syncNow();
  console.log(`sync v${remoteVersion}→v${remoteVersion + 1} aplicado em ${Date.now() - started} ms`);
  assert.equal(client.getStatus().state, "updated");
  assert.equal(readDataVersion(mainDb), remoteVersion + 1);
  assert.equal(songTitle(1), "O SANGUE DE JESUS TEM PODER (SYNC)");
  const slides = mainDb.prepare("SELECT count(*) AS c FROM song_slides WHERE song_id='collection-2027:001'").get().c;
  assert.equal(slides, song.stanzas.length + 1);
  assert.equal(replaced, 2);

  await client.syncNow();
  assert.equal(replaced, 2, "sem nova versão não baixa de novo");
});

test("avisos cadastrados no servidor sincronizam para o banco local preservando settings", async () => {
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: PASSWORD }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const form = new FormData();
  form.append("kind", "text");
  form.append("title", "AVISO SYNC");
  form.append("contentText", "REVERÊNCIA E ORAÇÃO");
  const createRes = await fetch(`${base}/admin/notices`, {
    method: "POST", headers: { cookie }, body: form, redirect: "manual",
  });
  assert.equal(createRes.status, 303);
  await client.syncNow();
  assert.equal(client.getStatus().state, "updated");
  assert.equal(readDataVersion(mainDb), remoteVersion + 2);
  const syncedNotice = mainDb.prepare("SELECT title, kind, content_text FROM standby_notices WHERE title = 'AVISO SYNC'").get();
  assert.equal(syncedNotice?.kind, "text");
  assert.equal(syncedNotice?.content_text, "REVERÊNCIA E ORAÇÃO");
  const preservedSetting = mainDb.prepare("SELECT value_json FROM settings WHERE key = 'projection_background'").get();
  assert.equal(JSON.parse(preservedSetting.value_json), "assets/fundo.png");
});

test("snapshot corrompido é descartado e o banco local continua", async () => {
  const fake = http.createServer((req, res) => {
    if (req.url === "/api/sync/version") return res.end(JSON.stringify({ version: 99 }));
    const body = zlib.gzipSync(Buffer.from("isto não é um banco sqlite"));
    res.writeHead(200, { "X-Data-Version": "99", "X-Content-SHA256": "0".repeat(64), "Content-Length": body.length });
    res.end(body);
  });
  await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
  const lastSyncAt = client.getStatus().lastSyncAt;
  const corruptClient = new SyncClient({
    ...client.options,
    serverUrl: `http://127.0.0.1:${fake.address().port}`,
  }, readDataVersion(mainDb));
  await corruptClient.syncNow();
  fake.close();
  assert.equal(corruptClient.getStatus().state, "offline");
  assert.equal(corruptClient.getStatus().lastSyncAt, lastSyncAt);
  assert.equal(readDataVersion(mainDb), remoteVersion + 2);
  assert.equal(fs.existsSync(`${localPath}.download.tmp`), false);
});

test("com o servidor fora, segue offline com a última cópia", async () => {
  await new Promise((resolve) => server.close(resolve));
  server = null;
  const lastSyncAt = client.getStatus().lastSyncAt;
  await client.syncNow();
  assert.equal(client.getStatus().state, "offline");
  assert.equal(client.getStatus().lastSyncAt, lastSyncAt);
  assert.equal(songTitle(1), "O SANGUE DE JESUS TEM PODER (SYNC)");
  assert.equal(mainDb.pragma("integrity_check", { simple: true }), "ok");
});
