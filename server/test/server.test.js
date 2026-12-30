import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { createApp } from "../src/app.js";
import { cleanStanzaText, classifyExtra, parseStanzaToModel, serializeStanzaModel, remapExtrasForLyricsEdit, centerStanzaModel, songColumnRows, normalizeSongText, modelToSublines, sublinesToModel, cleanStanzaLine, createSublineId } from "../src/song-format.js";
import { createAuth } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import { openDatabase } from "../src/db.js";
import { createSnapshotService } from "../src/services/snapshot.js";

const PASSWORD = "senha-de-teste-123";
let server;
let db;
let base;
let tmpDir;
let initialDataVersion;

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "projecao-server-"));
  const config = loadConfig({ ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "x".repeat(40), DATA_DIR: tmpDir, PORT: "0", LOGIN_MAX_ATTEMPTS: "3" });
  ({ db } = openDatabase(config));
  initialDataVersion = Number(db.prepare("SELECT value FROM app_metadata WHERE key='data_version'").get().value);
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

test("semeia o banco e expõe a versão inicial", async () => {
  const response = await fetch(`${base}/api/sync/version`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, initialDataVersion);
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
  assert.match(ok.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);

  const current = await (await fetch(`${base}/api/songs/1`, { headers: { cookie } })).json();
  const put = await fetch(`${base}/api/songs/1`, {
    method: "PUT",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ number: 1, title: "O SANGUE DE JESUS TEM PODER (EDITADO)", stanzas: current.song.stanzas }),
  });
  assert.equal(put.status, 200);
  assert.equal((await put.json()).version, initialDataVersion + 1);

  const form = new URLSearchParams({ number: "999", title: "Louvor de teste", stanzas: "Primeira estrofe\nlinha 2\n\nlinha 3\n---\nSegunda estrofe" });
  const created = await fetch(`${base}/admin/songs`, {
    method: "POST", redirect: "manual",
    headers: { cookie, "Content-Type": "application/x-www-form-urlencoded", Origin: base },
    body: form,
  });
  assert.equal(created.status, 303);
  const song999 = await (await fetch(`${base}/api/songs/999`, { headers: { cookie } })).json();
  assert.deepEqual(song999.song.stanzas, ["Primeira estrofe\nlinha 2\n\nlinha 3", "Segunda estrofe"]);
  assert.equal(song999.version, initialDataVersion + 2);

  const crossSite = await fetch(`${base}/admin/songs/999/delete`, {
    method: "POST", redirect: "manual", headers: { cookie, Origin: "https://malicioso.example" },
  });
  assert.equal(crossSite.status, 403);

  const snapshot = await fetch(`${base}/api/sync/snapshot`);
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.headers.get("x-data-version"), String(initialDataVersion + 2));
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
    body: JSON.stringify({ number: 10000, title: "", stanzas: [] }),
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

test("login lembrado por 90 dias, logout limpa e sessão sobrevive a reinício", async () => {
  const response = await login();
  const setCookie = response.headers.get("set-cookie");
  assert.match(setCookie, /Max-Age=7776000/);
  assert.match(setCookie, /HttpOnly; SameSite=Lax/);
  const expires = Date.parse(/Expires=([^;]+)/.exec(setCookie)[1]);
  assert.ok(Math.abs(expires - (Date.now() + 90 * 24 * 3600 * 1000)) < 60_000);
  const cookie = setCookie.split(";")[0];

  const restarted = createAuth(loadConfig({ ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "x".repeat(40) }));
  assert.equal(restarted.isAuthenticated({ headers: { cookie } }), true, "nova instância com o mesmo segredo aceita o token");
  const wrongSecret = createAuth(loadConfig({ ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "z".repeat(40) }));
  assert.equal(wrongSecret.isAuthenticated({ headers: { cookie } }), false);

  const logout = await fetch(`${base}/logout`, { method: "POST", redirect: "manual", headers: { cookie, Origin: base } });
  assert.equal(logout.status, 303);
  assert.match(logout.headers.get("set-cookie"), /projecao_sessao=; .*Max-Age=0/);
});

test("renova o cookie depois de 1 dia de uso e expira após 90 dias", () => {
  const auth = createAuth(loadConfig({ ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "x".repeat(40) }));
  const fresh = auth.login("10.0.0.9", PASSWORD, true).cookie.split(";")[0];
  assert.equal(auth.renewedCookie({ headers: { cookie: fresh } }, true), null);
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 2 * 24 * 3600 * 1000;
    const renewed = auth.renewedCookie({ headers: { cookie: fresh } }, true);
    assert.match(renewed, /Max-Age=7776000/);
    assert.match(renewed, /; Secure$/);
    Date.now = () => realNow() + 91 * 24 * 3600 * 1000;
    assert.equal(auth.isAuthenticated({ headers: { cookie: fresh } }), false);
  } finally {
    Date.now = realNow;
  }
});

test("aceita números até 9999 e cria GL acima de 999", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const created = await fetch(`${base}/api/songs`, {
    method: "POST",
    headers: { cookie, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ number: 1005, title: "LOUVOR 1005", stanzas: ["Primeira estrofe 1005"] }),
  });
  assert.equal(created.status, 201);
  const fetched = await (await fetch(`${base}/api/songs/1005`, { headers: { cookie } })).json();
  assert.equal(fetched.song.number, 1005);

  const glCreated = await fetch(`${base}/api/songs`, {
    method: "POST",
    headers: { cookie, "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ number: "", title: "GL - LOUVOR ACIMA DE MIL", stanzas: ["Estrofe GL"] }),
  });
  assert.equal(glCreated.status, 201);
  const glBody = await glCreated.json();
  assert.equal(glBody.song.number, 1006);

  assert.equal((await fetch(`${base}/api/songs/1006`, { method: "DELETE", headers: { cookie, Origin: base } })).status, 200);
  assert.equal((await fetch(`${base}/api/songs/1005`, { method: "DELETE", headers: { cookie, Origin: base } })).status, 200);
});


test("cadastra, exibe e exclui avisos de texto e imagem PNG pelo painel e inclui no snapshot", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const versionBefore = (await (await fetch(`${base}/api/sync/version`)).json()).version;

  const textForm = new FormData();
  textForm.append("kind", "text");
  textForm.append("title", "AVISO TESTE");
  textForm.append("contentText", "LINHA 1\nLINHA 2");
  const createTextRes = await fetch(`${base}/admin/notices`, {
    method: "POST",
    headers: { cookie },
    body: textForm,
    redirect: "manual",
  });
  assert.equal(createTextRes.status, 303);

  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  const imgForm = new FormData();
  imgForm.append("kind", "image");
  imgForm.append("title", "IMAGEM TESTE");
  imgForm.append("image", new Blob([pngBytes], { type: "image/png" }), "aviso.png");
  const createImgRes = await fetch(`${base}/admin/notices`, {
    method: "POST",
    headers: { cookie },
    body: imgForm,
    redirect: "manual",
  });
  assert.equal(createImgRes.status, 303);

  const listHtml = await (await fetch(`${base}/admin/notices`, { headers: { cookie } })).text();
  assert.match(listHtml, /AVISO TESTE/);
  assert.match(listHtml, /IMAGEM TESTE/);

  const versionAfter = (await (await fetch(`${base}/api/sync/version`)).json()).version;
  assert.equal(versionAfter, versionBefore + 2);

  const row = db.prepare("SELECT id FROM standby_notices WHERE title = 'IMAGEM TESTE'").get();
  assert.ok(row?.id);
  const imgResp = await fetch(`${base}/admin/notices/${encodeURIComponent(row.id)}/image`, { headers: { cookie } });
  assert.equal(imgResp.status, 200);
  assert.equal(imgResp.headers.get("content-type"), "image/png");
  const gotBytes = Buffer.from(await imgResp.arrayBuffer());
  assert.deepEqual(gotBytes, pngBytes);

  const delRes = await fetch(`${base}/admin/notices/${encodeURIComponent(row.id)}/delete`, {
    method: "POST",
    headers: { cookie },
    redirect: "manual",
  });
  assert.equal(delRes.status, 303);
  assert.equal(db.prepare("SELECT id FROM standby_notices WHERE id = ?").get(row.id), undefined);
});


test("abas Ilustrados e Avisos no novo padrão visual, script do painel e busca vazia do Editar sem listar louvores", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const panel = await fetch(`${base}/admin/assets/panel.js`, { headers: { cookie } });
  assert.equal(panel.status, 200);
  assert.match(panel.headers.get("content-type"), /javascript/);
  assert.equal((await fetch(`${base}/admin/assets/panel.js`, { redirect: "manual" })).status, 303);

  const ill = await (await fetch(`${base}/admin/illustrated`, { headers: { cookie } })).text();
  assert.doesNotMatch(ill, /<table>/);
  assert.match(ill, /id="btn-ill-upload"/);
  assert.match(ill, /id="ill-search"[^>]*autocomplete="off"/);
  assert.match(ill, /src="\/admin\/assets\/panel\.js"/);

  const manage = await (await fetch(`${base}/admin/illustrated/1`, { headers: { cookie } })).text();
  assert.match(manage, /id="btn-ill-replace"/);

  const noticesHtml = await (await fetch(`${base}/admin/notices`, { headers: { cookie } })).text();
  assert.doesNotMatch(noticesHtml, /<table>/);
  assert.match(noticesHtml, /id="btn-notice-add"/);
  assert.match(noticesHtml, /id="overlay-notice-add" hidden/);
  assert.match(noticesHtml, /data-kind-form="image"/);
  assert.match(noticesHtml, /data-kind-form="text"/);
  const noticeNew = await fetch(`${base}/admin/notices/new`, { headers: { cookie } });
  assert.equal(noticeNew.status, 200);

  const empty = await (await fetch(`${base}/admin/api/songs`, { headers: { cookie } })).json();
  assert.deepEqual(empty.songs, []);
  const blank = await (await fetch(`${base}/admin/api/songs?q=%20%20`, { headers: { cookie } })).json();
  assert.deepEqual(blank.songs, []);
  const home = await (await fetch(`${base}/admin`, { headers: { cookie } })).text();
  assert.match(home, /id="edit-search"[^>]*autocomplete="off"/);
  const songsJs = await (await fetch(`${base}/admin/assets/songs.js`, { headers: { cookie } })).text();
  assert.match(songsJs, /Digite o número ou título do louvor para buscar/);
  assert.match(songsJs, /function clearSearchResults/);
});

test("desktop e celular: cards somente leitura com modal centralizado de edição por sublinhas", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const home = await (await fetch(`${base}/admin`, { headers: { cookie } })).text();
  assert.match(home, /id="overlay-stanza" hidden/);
  assert.match(home, /id="stanza-edit-title"/);
  assert.match(home, /id="stanza-sublines"/);
  assert.match(home, /id="stanza-edit-two-cols"/);
  assert.match(home, /id="stanza-add-subline"/);
  assert.match(home, /id="stanza-add-block-toggle"/);
  assert.match(home, /id="stanza-block-picker" hidden/);
  assert.match(home, /id="stanza-edit-cancel"/);
  assert.match(home, /id="stanza-edit-done"/);
  assert.match(home, /\.stanza-edit-btn\{display:inline-flex/);
  assert.match(home, /\.stanza-readonly\{display:block/);
  assert.match(home, /width:min\(94vw,960px\)/);
  const js = await (await fetch(`${base}/admin/assets/songs.js`, { headers: { cookie } })).text();
  assert.doesNotThrow(() => new Function(js), "songs.js deve ter sintaxe JS válida");
  assert.match(js, /data-act": "edit-stanza"/);
  assert.match(js, /subline-plus-btn/);
  assert.match(js, /subline-popover/);
  assert.match(js, /Editando /);
  assert.match(js, /Estrofe vazia — clique em Editar estrofe/);
});

test("modal de confirmação estilizado em todas as páginas do /admin e nenhum diálogo nativo do navegador", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const confirmJs = await fetch(`${base}/admin/assets/confirm.js`, { headers: { cookie } });
  assert.equal(confirmJs.status, 200);
  assert.match(confirmJs.headers.get("content-type"), /javascript/);
  assert.equal((await fetch(`${base}/admin/assets/confirm.js`, { redirect: "manual" })).status, 303);
  const confirmSrc = await confirmJs.text();
  assert.match(confirmSrc, /role="alertdialog"/);
  assert.match(confirmSrc, /window\.adminConfirm = adminConfirm/);
  let checked = 0;
  for (const path of ["/admin", "/admin/lista", "/admin/illustrated", "/admin/illustrated/1", "/admin/notices", "/admin/notices/new", "/admin/songs/new"]) {
    const response = await fetch(`${base}${path}`, { headers: { cookie } });
    if (response.status !== 200) continue;
    checked += 1;
    const html = await response.text();
    assert.match(html, /<script src="\/admin\/assets\/confirm\.js" defer>/, path);
    assert.match(html, /\.confirm-overlay\{/, path);
  }
  assert.ok(checked >= 5, "páginas verificadas: " + checked);
  const native = /\b(?:window\.)?(?:confirm|alert|prompt)\s*\(|on(?:submit|click)\s*=\s*["']return\s+confirm/;
  for (const file of ["views.js", "admin-songs.js", "admin-songs-client.js", "song-format.js", "admin-panel.js", "admin-confirm.js", "app.js"]) {
    const source = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, native, file);
  }
});

test("migração 0003, upload/remoção de slides ilustrados no /admin e streaming /media/illustrated com anti-path-traversal", async () => {
  const migrationSql = fs.readFileSync(path.resolve(import.meta.dirname, "..", "..", "migrations", "0003_song_illustrated_slides.sql"), "utf8");
  db.exec(migrationSql);
  const idx = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_song_illustrated_slides_sha256'").get();
  assert.ok(idx, "índice idx_song_illustrated_slides_sha256 deve existir");

  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const versionBefore = (await (await fetch(`${base}/api/sync/version`)).json()).version;

  // Minimal valid WebP header (RIFF....WEBP)
  const webpBytes = Buffer.from([
    0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
    0x0e, 0x00, 0x00, 0x00, 0x30, 0x01, 0x00, 0x9d,
    0x01, 0x2a, 0x01, 0x00, 0x01, 0x00, 0x00, 0x34,
    0x25, 0xa4,
  ]);
  const form = new FormData();
  form.append("number", "1");
  form.append("images", new Blob([webpBytes], { type: "image/webp" }), "slide1.webp");
  const upRes = await fetch(`${base}/admin/illustrated`, {
    method: "POST",
    headers: { cookie },
    body: form,
    redirect: "manual",
  });
  assert.equal(upRes.status, 303);

  const versionAfter = (await (await fetch(`${base}/api/sync/version`)).json()).version;
  assert.equal(versionAfter, versionBefore + 1);

  const slideRow = db.prepare("SELECT sha256, size_bytes FROM song_illustrated_slides WHERE song_id = 'collection-2027:001' AND position = 1").get();
  assert.ok(slideRow?.sha256);
  assert.equal(slideRow.size_bytes, webpBytes.length);

  // GET 200 with immutable cache
  const mediaRes = await fetch(`${base}/media/illustrated/${slideRow.sha256}.webp`);
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get("content-type"), "image/webp");
  assert.equal(mediaRes.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.deepEqual(Buffer.from(await mediaRes.arrayBuffer()), webpBytes);

  // GET 404 for unknown hash
  assert.equal((await fetch(`${base}/media/illustrated/${"0".repeat(64)}.webp`)).status, 404);

  // Anti-path-traversal & strict filename validation
  for (const bad of ["../projecao.sqlite", "..%2fprojecao.sqlite", "notahash.webp", `${"A".repeat(64)}.webp`, `${"a".repeat(64)}.png`]) {
    assert.equal((await fetch(`${base}/media/illustrated/${bad}`)).status, 404, `deve rejeitar ${bad}`);
  }

  // List page shows the song
  const listHtml = await (await fetch(`${base}/admin/illustrated`, { headers: { cookie } })).text();
  assert.match(listHtml, /collection-2027:001|\/admin\/illustrated\/1/);

  // Delete removes rows and orphan webp
  const delRes = await fetch(`${base}/admin/illustrated/1/delete`, {
    method: "POST",
    headers: { cookie },
    redirect: "manual",
  });
  assert.equal(delRes.status, 303);
  assert.equal(db.prepare("SELECT count(*) AS c FROM song_illustrated_slides WHERE song_id = 'collection-2027:001'").get().c, 0);
  assert.equal((await fetch(`${base}/media/illustrated/${slideRow.sha256}.webp`)).status, 404);
});

test("nova central /admin: tela inicial sem listão, script do editor e lista antiga em /admin/lista", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const home = await fetch(`${base}/admin`, { headers: { cookie } });
  assert.equal(home.status, 200);
  assert.match(home.headers.get("content-security-policy"), /script-src 'self'/);
  assert.match(home.headers.get("content-security-policy"), /connect-src 'self'/);
  const html = await home.text();
  assert.match(html, /id="btn-add"[^>]*>.*Adicionar letra/);
  assert.match(html, /id="btn-edit"[^>]*>.*Editar letra/);
  assert.match(html, /id="overlay-preview" hidden/);
  assert.match(html, /Visualizar prévia/);
  assert.match(html, /src="\/admin\/assets\/songs\.js"/);
  assert.doesNotMatch(html, /<table>/);
  for (const blockMarker of ["CORO", "CORO (2X)", "BIS", "FINAL:", "INSTRUMENTOS"]) {
    assert.ok(html.includes('data-block-marker="' + blockMarker + '"'), "bloco " + blockMarker + " presente");
  }
  const script = await fetch(`${base}/admin/assets/songs.js`, { headers: { cookie } });
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type"), /javascript/);
  assert.match(await script.text(), /preventDefault/);
  const list = await fetch(`${base}/admin/lista`, { headers: { cookie } });
  assert.equal(list.status, 200);
  assert.match(await list.text(), /<table>/);
});

test("API JSON da central: auth 401, busca, próximo número, criar, editar, duplicado e excluir", async () => {
  for (const [method, path] of [["GET", "/admin/api/songs?q=1"], ["GET", "/admin/api/songs/next-number"], ["GET", "/admin/api/songs/1"], ["POST", "/admin/api/songs"], ["PUT", "/admin/api/songs/1"], ["DELETE", "/admin/api/songs/1"]]) {
    const response = await fetch(`${base}${path}`, { method, redirect: "manual" });
    assert.equal(response.status, 401, `${method} ${path} sem sessão`);
    assert.match(response.headers.get("content-type"), /application\/json/);
    assert.equal((await response.json()).error, "Não autenticado");
  }
  const assetAnon = await fetch(`${base}/admin/assets/songs.js`, { redirect: "manual" });
  assert.equal(assetAnon.status, 303);

  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const jsonHeaders = { cookie, "Content-Type": "application/json", Origin: base };
  const versionBefore = (await (await fetch(`${base}/api/sync/version`)).json()).version;

  const next = await (await fetch(`${base}/admin/api/songs/next-number`, { headers: { cookie } })).json();
  const maxNumber = db.prepare("SELECT max(number) AS m FROM songs").get().m;
  assert.equal(next.nextNumber, maxNumber + 1);
  assert.equal(next.total, db.prepare("SELECT count(*) AS c FROM songs").get().c);

  const byNumber = await (await fetch(`${base}/admin/api/songs?q=828`, { headers: { cookie } })).json();
  assert.equal(byNumber.songs[0].number, 828);
  const byPrefix = await (await fetch(`${base}/admin/api/songs?q=82`, { headers: { cookie } })).json();
  assert.ok(byPrefix.songs.some((song) => song.number === 828));
  assert.ok(byPrefix.songs.every((song) => String(song.number).startsWith("82") || String(song.number).padStart(2, "0").startsWith("82")));
  const byTitle = await (await fetch(`${base}/admin/api/songs?q=sangue`, { headers: { cookie } })).json();
  assert.ok(byTitle.songs.some((song) => song.number === 1));
  const xss = await (await fetch(`${base}/admin/api/songs?q=${encodeURIComponent('<script>')}`, { headers: { cookie } })).json();
  assert.ok(Array.isArray(xss.songs));

  const number = next.nextNumber;
  const created = await fetch(`${base}/admin/api/songs`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ number: String(number), title: "CIAS - TESTE DA CENTRAL", stanzas: ["Primeira (H) estrofe", "CORO\nSegunda (2X)"] }),
  });
  assert.equal(created.status, 201);
  const createdBody = await created.json();
  assert.equal(createdBody.song.number, number);
  assert.deepEqual(createdBody.song.stanzas, ["Primeira (H) estrofe", "CORO\nSegunda (2X)"]);
  assert.equal(createdBody.song.is_illustrated, false);
  assert.equal(createdBody.version, versionBefore + 1);
  assert.equal(db.prepare("SELECT count(*) AS c FROM songs_fts WHERE songs_fts MATCH 'central'").get().c, 1);

  const duplicate = await fetch(`${base}/admin/api/songs`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ number, title: "OUTRO", stanzas: ["x"] }),
  });
  assert.equal(duplicate.status, 400);
  assert.match((await duplicate.json()).details.join(" "), /Já existe um louvor com o número/);

  const invalid = await fetch(`${base}/admin/api/songs`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ number: "", title: "", stanzas: [] }),
  });
  assert.equal(invalid.status, 400);

  const crossSite = await fetch(`${base}/admin/api/songs/${number}`, {
    method: "DELETE", headers: { cookie, Origin: "https://malicioso.example" },
  });
  assert.equal(crossSite.status, 403);

  const detail = await (await fetch(`${base}/admin/api/songs/${number}`, { headers: { cookie } })).json();
  assert.equal(detail.song.title, "CIAS - TESTE DA CENTRAL");

  // Ilustrações acompanham o louvor quando o número muda
  const songId = db.prepare("SELECT id FROM songs WHERE number=?").get(number).id;
  db.prepare("INSERT INTO song_illustrated_slides(song_id,position,sha256,size_bytes) VALUES(?,1,?,10)").run(songId, "a".repeat(64));
  const updated = await fetch(`${base}/admin/api/songs/${number}`, {
    method: "PUT", headers: jsonHeaders,
    body: JSON.stringify({ number: number + 1, title: "TESTE EDITADO", stanzas: ["Única"] }),
  });
  assert.equal(updated.status, 200);
  const updatedBody = await updated.json();
  assert.equal(updatedBody.song.number, number + 1);
  assert.equal(updatedBody.song.is_illustrated, true);
  assert.equal((await fetch(`${base}/admin/api/songs/${number}`, { headers: { cookie } })).status, 404);
  const conflict = await fetch(`${base}/admin/api/songs/${number + 1}`, {
    method: "PUT", headers: jsonHeaders,
    body: JSON.stringify({ number: 1, title: "CONFLITO", stanzas: ["x"] }),
  });
  assert.equal(conflict.status, 400);

  const removed = await fetch(`${base}/admin/api/songs/${number + 1}`, { method: "DELETE", headers: { cookie, Origin: base } });
  assert.equal(removed.status, 200);
  assert.equal((await fetch(`${base}/admin/api/songs/${number + 1}`, { method: "DELETE", headers: { cookie, Origin: base } })).status, 404);
  assert.equal((await fetch(`${base}/admin/api/songs/abc`, { headers: { cookie } })).status, 404);
  assert.equal(db.prepare("SELECT count(*) AS c FROM songs_fts WHERE songs_fts MATCH 'central'").get().c, 0);
});


test("editor de estrofes: extras separados, 2x/5x, texto livre em laranja, duas colunas, Centralizar e ida-e-volta no banco", () => {
  // Classificação de extras
  assert.deepEqual(classifyExtra("2x"), { text: "(2X)", kind: "repeat" });
  assert.deepEqual(classifyExtra("5X"), { text: "(5X)", kind: "repeat" });
  assert.deepEqual(classifyExtra("(2x no final)"), { text: "(2X NO FINAL)", kind: "repeat" });
  assert.deepEqual(classifyExtra("(H)"), { text: "(H)", kind: "voice" });
  assert.deepEqual(classifyExtra("(SERVAS)"), { text: "(SERVAS)", kind: "voice" });
  assert.deepEqual(classifyExtra("CORO (2X)"), { text: "CORO (2X)", kind: "block" });
  assert.deepEqual(classifyExtra("INSTRUMENTOS"), { text: "INSTRUMENTOS", kind: "block" });
  assert.deepEqual(classifyExtra("BIS"), { text: "BIS", kind: "block" });
  assert.deepEqual(classifyExtra("TU ÉS SANTO"), { text: "(TU ÉS SANTO)", kind: "text" });
  assert.deepEqual(classifyExtra("(TU ÉS SANTO)"), { text: "(TU ÉS SANTO)", kind: "text" });

  // Louvor 1847: duas colunas e estrofe 9 com espaços sobrando no fim da linha
  const s1847TwoCol = "TU ÉS SANTO       (TU ÉS SANTO)\nPODEROSO          (PODEROSO)\nTU ÉS DIGNO       (TU ÉS DIGNO)";
  const m1847 = parseStanzaToModel(s1847TwoCol);
  assert.equal(m1847.twoColumns, true);
  assert.equal(m1847.lyrics, "TU ÉS SANTO\nPODEROSO\nTU ÉS DIGNO");
  assert.equal(m1847.extras.length, 3);
  assert.equal(m1847.extras[0].kind, "text");
  assert.equal(serializeStanzaModel(m1847), s1847TwoCol);

  const centered1847 = centerStanzaModel(m1847);
  assert.equal(centered1847.twoColumns, false);
  assert.equal(centered1847.centered, true);
  assert.equal(serializeStanzaModel(centered1847), "TU ÉS SANTO (TU ÉS SANTO)\nPODEROSO (PODEROSO)\nTU ÉS DIGNO (TU ÉS DIGNO)");

  const s1847Stanza9 = "E EU CANTO\nE LOUVO\nDIANTE DELE           \nME PROSTRO";
  assert.equal(cleanStanzaText(s1847Stanza9), "E EU CANTO\nE LOUVO\nDIANTE DELE\nME PROSTRO");

  // Louvor 49: mistura de linhas simples com linhas em duas colunas e estrofe só INSTRUMENTOS
  const s49 = "PURIFICA-NOS, SENHOR,\nPOIS COM FÉ                (POIS COM FÉ)\nNÓS CLAMAMOS           (NÓS CLAMAMOS)";
  const m49 = parseStanzaToModel(s49);
  assert.equal(m49.twoColumns, true);
  m49.dirty = true;
  assert.ok(songColumnRows(serializeStanzaModel(m49).split("\n")));

  const mInstr = parseStanzaToModel("INSTRUMENTOS");
  assert.equal(mInstr.lyrics, "");
  assert.equal(mInstr.extras.length, 1);
  mInstr.dirty = true;
  assert.equal(serializeStanzaModel(mInstr), "INSTRUMENTOS");

  // Remover extra de linha própria não deixa linha vazia sobrando
  const mCoro = parseStanzaToModel("CORO\nPURIFICA-NOS, SENHOR,");
  mCoro.extras = [];
  mCoro.dirty = true;
  assert.equal(serializeStanzaModel(mCoro), "PURIFICA-NOS, SENHOR,");

  // Inserir/remover linha na letra remapeia índices dos extras sem perdê-los
  const remappedAdd = remapExtrasForLyricsEdit([{ line: 1, text: "(2X)" }, { line: 2, text: "(H)" }], "LINHA 1\nLINHA 2", "LINHA 1\nNOVA\nLINHA 2");
  assert.deepEqual(remappedAdd.map((e) => e.line), [1, 3]);
  const remappedDel = remapExtrasForLyricsEdit([{ line: 1, text: "(2X)" }, { line: 3, text: "(H)" }], "A\nB\nC", "A\nC");
  assert.deepEqual(remappedDel.map((e) => e.line), [1, 2]);

  // Normalização de vozes igual ao Electron
  assert.equal(normalizeSongText("(H) EU TE LOUVO\nHOMENS\n(HOMENS)"), "EU TE LOUVO (H)\n(HOMENS)");

  // Ida e volta em estrofes reais do banco sem corromper nem zerar nada
  const realSlides = db.prepare("SELECT text FROM song_slides LIMIT 300").all();
  assert.ok(realSlides.length > 0);
  // Sublinhas: conversão modelo <-> sublinhas (1847, 49, INSTRUMENTOS, CORO e 300 estrofes reais)
  const sub1847 = modelToSublines(m1847);
  assert.equal(sub1847.length, 3);
  assert.equal(sub1847[0].type, "lyric");
  assert.equal(sub1847[0].text, "TU ÉS SANTO");
  assert.equal(sub1847[0].extras[0].text, "(TU ÉS SANTO)");
  const back1847 = sublinesToModel(sub1847, { twoColumns: true, dirty: true });
  assert.ok(songColumnRows(serializeStanzaModel(back1847).split("\n")));

  const subInstr = modelToSublines(parseStanzaToModel("INSTRUMENTOS"));
  assert.equal(subInstr.length, 1);
  assert.equal(subInstr[0].type, "block");
  assert.equal(serializeStanzaModel(sublinesToModel(subInstr, { dirty: true })), "INSTRUMENTOS");

  // Texto livre digitado na sublinha vira laranja com parênteses ao serializar
  const subFree = [
    { id: "r1", type: "lyric", text: "E LOUVO", extras: [{ id: "e1", text: "ELE É O MEU SENHOR", kind: "text", position: "end" }] },
    { id: "r2", type: "lyric", text: "É DIGNO", extras: [{ id: "e2", text: "5x", kind: "repeat", position: "end" }] },
  ];
  assert.equal(
    serializeStanzaModel(sublinesToModel(subFree, { dirty: true })),
    "E LOUVO (ELE É O MEU SENHOR)\nÉ DIGNO (5X)"
  );

  for (const row of realSlides) {
    const parsed = parseStanzaToModel(row.text);
    assert.equal(serializeStanzaModel(parsed), row.text);
    const forced = serializeStanzaModel(parsed, { forceSerialize: true });
    if (row.text.trim()) assert.ok(forced.trim().length > 0);
    const subRows = modelToSublines(parsed);
    const rebuilt = sublinesToModel(subRows, { twoColumns: parsed.twoColumns, dirty: true });
    const rebuiltText = serializeStanzaModel(rebuilt);
    if (row.text.trim()) assert.ok(rebuiltText.trim().length > 0);
  }
});

test("API limpa espaços avulsos ao salvar e preserva duas colunas; UI expõe extras, Centralizar e prévia com colunas", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const home = await (await fetch(`${base}/admin`, { headers: { cookie } })).text();
  assert.match(home, /grid-template-columns:minmax\(0,1fr\)/);
  assert.match(home, /\.song-text-lines\.song-columns\{/);
  assert.match(home, /data-act="center-all"/);
  assert.match(home, /id="stanza-edit-center"/);
  assert.match(home, /id="stanza-edit-undo"/);
  assert.match(home, /id="stanza-sublines"/);
  assert.match(home, /id="stanza-edit-two-cols"/);

  const js = await (await fetch(`${base}/admin/assets/songs.js`, { headers: { cookie } })).text();
  assert.match(js, /function modelToSublines/);
  assert.match(js, /function sublinesToModel/);
  assert.match(js, /\(5X\)/);
  assert.match(js, /function centerStanzaModel/);
  assert.match(js, /function songColumnRows/);
  assert.match(js, /function normalizeSongText/);

  const jsonHeaders = { cookie, Origin: base, "Content-Type": "application/json" };
  const next = (await (await fetch(`${base}/admin/api/songs/next-number`, { headers: { cookie } })).json()).nextNumber;
  const created = await fetch(`${base}/admin/api/songs`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      number: next,
      title: "TESTE LIMPEZA E COLUNAS",
      stanzas: [
        "  E EU CANTO  \nDIANTE DELE           \nME  PROSTRO\t",
        "TU ÉS SANTO       (TU ÉS SANTO)\nPODEROSO          (PODEROSO)   ",
        "INSTRUMENTOS",
      ],
    }),
  });
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.song.stanzas[0], "E EU CANTO\nDIANTE DELE\nME PROSTRO");
  assert.equal(body.song.stanzas[1], "TU ÉS SANTO       (TU ÉS SANTO)\nPODEROSO          (PODEROSO)");
  assert.equal(body.song.stanzas[2], "INSTRUMENTOS");

  const del = await fetch(`${base}/admin/api/songs/${next}`, { method: "DELETE", headers: { cookie, Origin: base } });
  assert.equal(del.status, 200);
});

test("remover sublinha renumera as linhas e preserva os extras das demais", async () => {
  const cookie = (await login()).headers.get("set-cookie").split(";")[0];
  const home = await (await fetch(base + "/admin", { headers: { cookie } })).text();
  assert.match(home, /\.subline-remove-btn\{/);
  const js = await (await fetch(base + "/admin/assets/songs.js", { headers: { cookie } })).text();
  assert.match(js, /title: "Remover sublinha"/);
  assert.match(js, /"aria-label": "Remover linha " \+ currentLyricNum/);

  class Node {
    constructor(tag) {
      this.tag = tag;
      this.attrs = {};
      this.children = [];
      this.events = {};
      this.className = "";
      this.parentElement = null;
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    append(...nodes) {
      for (const node of nodes) {
        node.parentElement = this;
        this.children.push(node);
      }
    }
    addEventListener(type, fn) { (this.events[type] ||= []).push(fn); }
    set textContent(value) { this.children = []; this.text = String(value); }
    get textContent() { return this.text || ""; }
    focus() {}
    matches(selector) {
      if (selector.startsWith(".")) return this.className.split(" ").includes(selector.slice(1));
      return this.tag === selector;
    }
    querySelectorAll(selector) {
      const found = [];
      for (const child of this.children) {
        if (child.matches(selector)) found.push(child);
        found.push(...child.querySelectorAll(selector));
      }
      return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    click() {
      const event = { type: "click", detail: 1, target: this, preventDefault() {}, stopPropagation() {} };
      for (const fn of this.events.click || []) fn(event);
    }
  }

  const extract = (start, end) => {
    const from = js.indexOf(start);
    const to = js.indexOf(end, from);
    assert.ok(from >= 0 && to > from, start);
    return js.slice(from, to);
  };
  const source = extract("  function el(", "  function cloneModel(") +
    extract("  function cloneSublines(", "  function pad(") +
    extract("    function badgeLabelFor(", "    function renderPopover(") +
    extract("    function removeLyricSubline(", "    if (addSublineBtn) {");
  const box = new Node("div");
  const undoBtn = new Node("button");
  const document = {
    createElement: (tag) => new Node(tag),
    createElementNS: (_ns, tag) => new Node(tag),
  };
  const original = ["CORO", "PRIMEIRA LINHA (2X)", "SEGUNDA LINHA (SEGUNDA VOZ)", "TERCEIRA LINHA (5X)", "QUARTA LINHA"].join("\n");
  const editor = new Function(
    "document", "sublinesBox", "undoBtn", "state", "format",
    "const { cleanStanzaLine, classifyExtra, createSublineId } = format;" +
    "const $ = (s, r = sublinesBox) => r.querySelector(s);" +
    "const $$ = (s, r = sublinesBox) => r.querySelectorAll(s);" +
    "const centerBtn = null, twoColsCheck = null;" +
    "const EXTRA_KIND_LABELS = { text: '2ª Voz', repeat: 'Repetição', voice: 'Voz' };" +
    "function syncHeaderControls() { undoBtn.hidden = !state.undoSnapshot; }" +
    "function focusInput() {} function renderPopover() { return document.createElement('div'); }" +
    source +
    "renderSublines(); return { renderSublines };"
  );
  const create = (text) => {
    box.textContent = "";
    undoBtn.events = {};
    const state = {
      rows: modelToSublines(parseStanzaToModel(text)),
      dirty: false,
      centered: false,
      twoColumns: false,
      undoSnapshot: null,
      openPopoverRowId: null,
      editingPosExtraId: null,
    };
    editor(document, box, undoBtn, state, { cleanStanzaLine, classifyExtra, createSublineId });
    return state;
  };

  const state = create(original);
  const initialRows = clonePlain(state.rows);
  const initialLines = box.querySelectorAll(".subline-row");
  assert.equal(initialLines.length, 4);
  const second = initialLines[1];
  const remove = second.querySelector(".subline-remove-btn");
  assert.equal(remove.getAttribute("type"), "button");
  assert.equal(remove.getAttribute("title"), "Remover sublinha");
  assert.equal(remove.getAttribute("aria-label"), "Remover linha 2");
  state.openPopoverRowId = state.rows.find((r) => r.text === "SEGUNDA LINHA").id;
  remove.click();

  assert.equal(state.dirty, true);
  assert.equal(state.openPopoverRowId, null);
  assert.deepEqual(box.querySelectorAll(".subline-num").map((n) => n.textContent), ["1", "2", "3"]);
  assert.deepEqual(
    box.querySelectorAll(".subline-remove-btn").map((n) => n.getAttribute("aria-label")),
    ["Remover linha 1", "Remover linha 2", "Remover linha 3"]
  );
  const model = sublinesToModel(state.rows, { dirty: state.dirty });
  assert.equal(model.lyrics, ["PRIMEIRA LINHA", "TERCEIRA LINHA", "QUARTA LINHA"].join("\n"));
  assert.deepEqual(
    model.extras.filter((ex) => ex.kind !== "block").map((ex) => [ex.line, ex.text]),
    [[1, "(2X)"], [2, "(5X)"]]
  );
  assert.equal(
    serializeStanzaModel(model),
    ["CORO", "PRIMEIRA LINHA (2X)", "TERCEIRA LINHA (5X)", "QUARTA LINHA"].join("\n")
  );

  assert.equal(undoBtn.hidden, false);
  undoBtn.click();
  assert.deepEqual(clonePlain(state.rows), initialRows);
  assert.equal(state.dirty, false);
  assert.equal(undoBtn.hidden, true);

  box.querySelectorAll(".subline-extra-del")
    .find((n) => n.getAttribute("title") === "Remover extra")
    .click();
  assert.equal(box.querySelectorAll(".subline-row").length, 4);
  assert.equal(state.rows.filter((r) => r.type === "lyric")[0].extras.length, 0);

  const single = create(["CORO", "ÚNICA LINHA (2X)"].join("\n"));
  box.querySelector(".subline-remove-btn").click();
  const remaining = single.rows.filter((r) => r.type === "lyric");
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].text, "");
  assert.deepEqual(clonePlain(remaining[0].extras), []);
  assert.equal(box.querySelectorAll(".subline-input").length, 1);
  assert.equal(box.querySelector(".subline-input").value, "");
  assert.equal(single.dirty, true);
  assert.equal(serializeStanzaModel(sublinesToModel(single.rows, { dirty: true })), "CORO");

  const last = create("LINHA ÚNICA (3X)");
  box.querySelector(".subline-remove-btn").click();
  assert.equal(last.rows.length, 1);
  assert.equal(serializeStanzaModel(sublinesToModel(last.rows, { dirty: true })), "");
});

function clonePlain(value) {
  return JSON.parse(JSON.stringify(value));
}
test("rate limit no login", async () => {
  for (let i = 0; i < 3; i += 1) assert.equal((await login("errada-errada")).status, 401);
  assert.equal((await login("errada-errada")).status, 429);
  assert.equal((await login()).status, 429);
});
