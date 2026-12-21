import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { createAuth } from "./auth.js";
import { readVersion } from "./db.js";
import * as illustrated from "./repositories/illustrated.js";
import * as notices from "./repositories/notices.js";
import * as songs from "./repositories/songs.js";
import { serveStatic } from "./static.js";
import * as views from "./views.js";
import { ADMIN_SONGS_JS } from "./admin-songs.js";
import { ADMIN_PANEL_JS } from "./admin-panel.js";
import { ADMIN_CONFIRM_JS } from "./admin-confirm.js";

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const MAX_ILLUSTRATED_UPLOAD_BYTES = 25 * 1024 * 1024;
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, "Cache-Control": "no-store", ...headers });
  res.end(body);
}

const sendJson = (res, status, data, headers = {}) =>
  send(res, status, JSON.stringify(data), { "Content-Type": "application/json; charset=utf-8", ...headers });
const sendHtml = (res, status, html) => send(res, status, html, { "Content-Type": "text/html; charset=utf-8" });
const redirect = (res, location, headers = {}) => send(res, 303, "", { Location: location, ...headers });

function readRawBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, "Requisição grande demais"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readBody(req) {
  return (await readRawBody(req, MAX_BODY_BYTES)).toString("utf8");
}

async function readForm(req) {
  return new URLSearchParams(await readBody(req));
}

async function readMultipartForm(req, maxBytes = MAX_UPLOAD_BYTES) {
  const contentType = req.headers["content-type"] ?? "";
  if (contentType.toLowerCase().startsWith("multipart/form-data")) {
    const raw = await readRawBody(req, maxBytes);
    const request = new Request("http://localhost/upload", {
      method: "POST",
      headers: { "content-type": contentType },
      body: raw,
    });
    return request.formData();
  }
  const params = await readForm(req);
  const fd = new FormData();
  for (const [k, v] of params.entries()) fd.append(k, v);
  return fd;
}

async function readJson(req) {
  if (!(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "Use Content-Type: application/json");
  }
  try {
    return JSON.parse(await readBody(req));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "JSON inválido");
  }
}

function parseNumber(raw) {
  if (!/^\d{1,4}$/.test(raw)) throw new HttpError(404, "Louvor não encontrado");
  return Number(raw);
}

export function createApp({ config, db, snapshots }) {
  const auth = createAuth(config);

  const clientIp = (req) => {
    if (config.trustProxy) {
      const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
      if (forwarded) return forwarded;
    }
    return req.socket.remoteAddress ?? "desconhecido";
  };

  const isSecure = (req) => {
    if (config.cookieSecure === "true") return true;
    if (config.cookieSecure === "false") return false;
    if (req.socket.encrypted) return true;
    return config.trustProxy && String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim() === "https";
  };

  const requestHost = (req) => {
    const forwarded = config.trustProxy ? String(req.headers["x-forwarded-host"] ?? "").split(",")[0].trim() : "";
    return forwarded || req.headers.host || "";
  };

  function assertSameOrigin(req) {
    const origin = req.headers.origin;
    if (origin) {
      let host = "";
      try {
        host = new URL(origin).host;
      } catch {
        host = "";
      }
      if (host !== requestHost(req)) throw new HttpError(403, "Origem não permitida");
    } else if (req.headers["sec-fetch-site"] === "cross-site") {
      throw new HttpError(403, "Origem não permitida");
    }
  }

  function renewSession(req, res) {
    const renewed = auth.renewedCookie(req, isSecure(req));
    if (renewed) res.setHeader("Set-Cookie", renewed);
  }

  async function sendSnapshot(req, res) {
    const snapshot = await snapshots.get();
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Cache-Control": "no-store",
      "Content-Type": "application/gzip",
      "Content-Length": snapshot.size,
      "Content-Disposition": `attachment; filename="projecao-v${snapshot.version}.sqlite.gz"`,
      "X-Data-Version": String(snapshot.version),
      "X-Content-SHA256": snapshot.sha256,
      ETag: `"v${snapshot.version}"`,
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(snapshot.path).pipe(res);
  }


  function serveIllustratedMedia(req, res, rawFilename) {
    if (!illustrated.isValidIllustratedFilename(rawFilename)) {
      throw new HttpError(404, "Mídia não encontrada");
    }
    const filePath = path.join(config.illustratedMediaDir, rawFilename);
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      throw new HttpError(404, "Mídia não encontrada");
    }
    if (!stat.isFile()) throw new HttpError(404, "Mídia não encontrada");
    res.writeHead(200, {
      "Content-Type": "image/webp",
      "Content-Length": stat.size,
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: `"${rawFilename.slice(0, 64)}"`,
      "X-Content-Type-Options": "nosniff",
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(filePath).pipe(res);
  }

  async function extractUploadedImages(form) {
    const entries = form.getAll("images");
    const buffers = [];
    for (const entry of entries) {
      if (entry && typeof entry === "object" && typeof entry.arrayBuffer === "function") {
        const buf = Buffer.from(await entry.arrayBuffer());
        if (buf.length > 0) buffers.push(buf);
      }
    }
    return buffers;
  }

  async function adminIllustratedRoutes(req, res, url, method, version) {
    const p = url.pathname;
    if (p === "/admin/illustrated" && method === "GET") {
      const query = url.searchParams.get("q") ?? "";
      return sendHtml(res, 200, views.illustratedListPage({
        songs: illustrated.listIllustratedSongs(db, query),
        query,
        notice: url.searchParams.get("ok") ?? "",
        version,
      }));
    }
    if (p === "/admin/illustrated" && method === "POST") {
      const form = await readMultipartForm(req, MAX_ILLUSTRATED_UPLOAD_BYTES);
      const rawNum = String(form.get("number") ?? "").trim();
      const files = await extractUploadedImages(form);
      if (!/^\d{1,4}$/.test(rawNum)) {
        return sendHtml(res, 422, views.illustratedListPage({
          songs: illustrated.listIllustratedSongs(db, ""),
          errors: ["Informe um número de louvor válido."],
          version,
        }));
      }
      const number = Number(rawNum);
      try {
        const result = illustrated.replaceSongIllustratedSlides(db, config.illustratedMediaDir, number, files);
        return redirect(res, `/admin/illustrated/${number}?ok=${encodeURIComponent(`Slides ilustrados salvos (${result.song.slides.length} slides). Versão dos dados: ${result.version}.`)}`);
      } catch (error) {
        if (error instanceof illustrated.IllustratedValidationError || error instanceof illustrated.IllustratedNotFoundError) {
          const msgs = error instanceof illustrated.IllustratedValidationError ? error.messages : [error.message];
          return sendHtml(res, 422, views.illustratedListPage({
            songs: illustrated.listIllustratedSongs(db, ""),
            errors: msgs,
            version,
          }));
        }
        throw error;
      }
    }
    const delMatch = /^\/admin\/illustrated\/(\d{1,4})\/delete$/.exec(p);
    if (delMatch && method === "POST") {
      const number = Number(delMatch[1]);
      const result = illustrated.deleteSongIllustratedSlides(db, config.illustratedMediaDir, number);
      return redirect(res, `/admin/illustrated?ok=${encodeURIComponent(`Ilustrações do louvor ${number} removidas. Versão dos dados: ${result.version}.`)}`);
    }
    const songMatch = /^\/admin\/illustrated\/(\d{1,4})$/.exec(p);
    if (songMatch) {
      const number = Number(songMatch[1]);
      const song = illustrated.getSongWithIllustratedSlides(db, number);
      if (!song) throw new HttpError(404, "Louvor não encontrado");
      if (method === "GET") {
        return sendHtml(res, 200, views.illustratedManagePage({
          song,
          notice: url.searchParams.get("ok") ?? "",
          version,
        }));
      }
      if (method === "POST") {
        const form = await readMultipartForm(req, MAX_ILLUSTRATED_UPLOAD_BYTES);
        const files = await extractUploadedImages(form);
        try {
          const result = illustrated.replaceSongIllustratedSlides(db, config.illustratedMediaDir, number, files);
          return redirect(res, `/admin/illustrated/${number}?ok=${encodeURIComponent(`Slides ilustrados atualizados (${result.song.slides.length} slides). Versão dos dados: ${result.version}.`)}`);
        } catch (error) {
          if (error instanceof illustrated.IllustratedValidationError) {
            return sendHtml(res, 422, views.illustratedManagePage({ song, errors: error.messages, version }));
          }
          throw error;
        }
      }
    }
    throw new HttpError(404, "Página não encontrada");
  }

  function songFromForm(form) {
    return { number: form.get("number") ?? "", title: form.get("title") ?? "", stanzas: songs.parseStanzas(form.get("stanzas") ?? "") };
  }

  async function adminNoticeRoutes(req, res, url, method, version) {
    const path = url.pathname;
    if (path === "/admin/notices" && method === "GET") {
      return sendHtml(res, 200, views.noticeListPage({
        notices: notices.listNotices(db),
        notice: url.searchParams.get("ok") ?? "",
        version,
      }));
    }
    if (path === "/admin/notices/new" && method === "GET") {
      return sendHtml(res, 200, views.noticeFormPage({ version }));
    }
    if (path === "/admin/notices" && method === "POST") {
      const form = await readMultipartForm(req);
      const kind = String(form.get("kind") ?? "").trim().toLowerCase();
      const title = String(form.get("title") ?? "");
      const contentText = String(form.get("contentText") ?? "");
      let imageData = null;
      const file = form.get("image");
      if (file && typeof file === "object" && typeof file.arrayBuffer === "function") {
        imageData = Buffer.from(await file.arrayBuffer());
      }
      try {
        const result = notices.createNotice(db, { title, kind, contentText, imageData });
        return redirect(res, `/admin/notices?ok=${encodeURIComponent(`Aviso "${result.notice.title}" salvo. Versão dos dados: ${result.version}.`)}`);
      } catch (error) {
        if (!(error instanceof notices.NoticeValidationError)) throw error;
        return sendHtml(res, 422, views.noticeFormPage({ values: { kind, title, contentText }, errors: error.messages, version }));
      }
    }
    const imgMatch = /^\/admin\/notices\/([^/]+)\/image$/.exec(path);
    if (imgMatch && method === "GET") {
      const item = notices.getNotice(db, decodeURIComponent(imgMatch[1]));
      if (!item || item.kind !== "image" || !item.image_data) throw new HttpError(404, "Imagem não encontrada");
      return send(res, 200, Buffer.from(item.image_data), {
        "Content-Type": item.mime_type || "image/jpeg",
        "Cache-Control": "private, max-age=300",
      });
    }
    const delMatch = /^\/admin\/notices\/([^/]+)\/delete$/.exec(path);
    if (delMatch && method === "POST") {
      const result = notices.deleteNotice(db, decodeURIComponent(delMatch[1]));
      return redirect(res, `/admin/notices?ok=${encodeURIComponent(`Aviso excluído. Versão dos dados: ${result.version}.`)}`);
    }
    throw new HttpError(404, "Página não encontrada");
  }

  async function adminRoutes(req, res, url, method) {
    const version = readVersion(db).version;
    const path = url.pathname;
    if (path === "/admin/notices" || path.startsWith("/admin/notices/")) {
      return adminNoticeRoutes(req, res, url, method, version);
    }
    if (path === "/admin/illustrated" || path.startsWith("/admin/illustrated/")) {
      return adminIllustratedRoutes(req, res, url, method, version);
    }
    if (path === "/admin" && method === "GET") {
      return sendHtml(res, 200, views.songHomePage({
        notice: url.searchParams.get("ok") ?? "",
        version,
        total: songs.countSongs(db),
        nextNumber: songs.nextSongNumber(db),
      }));
    }
    if (path === "/admin/lista" && method === "GET") {
      const query = url.searchParams.get("q") ?? "";
      return sendHtml(res, 200, views.songListPage({ songs: songs.listSongs(db, query), query, notice: url.searchParams.get("ok") ?? "", version }));
    }
    if (path === "/admin/assets/confirm.js" && method === "GET") {
      return send(res, 200, ADMIN_CONFIRM_JS, { "Content-Type": "text/javascript; charset=utf-8" });
    }
    if (path === "/admin/assets/panel.js" && method === "GET") {
      return send(res, 200, ADMIN_PANEL_JS, { "Content-Type": "text/javascript; charset=utf-8" });
    }
    if (path === "/admin/assets/songs.js" && method === "GET") {
      return send(res, 200, ADMIN_SONGS_JS, { "Content-Type": "text/javascript; charset=utf-8" });
    }
    if (path === "/admin/api/songs" || path.startsWith("/admin/api/songs/")) {
      return adminApiSongRoutes(req, res, url, method);
    }
    if (path === "/admin/songs/new" && method === "GET") {
      return sendHtml(res, 200, views.songFormPage({ mode: "create", values: { number: "", title: "", stanzas: "" }, version }));
    }
    if (path === "/admin/songs" && method === "POST") {
      const form = await readForm(req);
      try {
        const result = songs.saveSong(db, null, songFromForm(form));
        const label = `Louvor ${result.song.number} · ${result.song.title}`;
        return redirect(res, `/admin?ok=${encodeURIComponent(`${label} criado. Versão dos dados: ${result.version}.`)}`);
      } catch (error) {
        if (!(error instanceof songs.ValidationError)) throw error;
        return sendHtml(res, 422, views.songFormPage({ mode: "create", values: Object.fromEntries(form), errors: error.messages, version }));
      }
    }
    const match = /^\/admin\/songs\/(\d{1,4})(\/delete)?$/.exec(path);
    if (!match) throw new HttpError(404, "Página não encontrada");
    const number = Number(match[1]);
    if (match[2]) {
      if (method === "GET") {
        const song = songs.getSong(db, number);
        if (!song) throw new HttpError(404, "Louvor não encontrado");
        return sendHtml(res, 200, views.deleteConfirmPage({ song, version }));
      }
      if (method === "POST") {
        const result = songs.deleteSong(db, number);
        return redirect(res, `/admin?ok=${encodeURIComponent(`Louvor ${number} excluído. Versão dos dados: ${result.version}.`)}`);
      }
    } else {
      if (method === "GET") {
        const song = songs.getSong(db, number);
        if (!song) throw new HttpError(404, "Louvor não encontrado");
        return sendHtml(res, 200, views.songFormPage({
          mode: "edit", originalNumber: number, version,
          values: { number: String(song.number), title: song.title, stanzas: views.stanzasToText(song.stanzas) },
        }));
      }
      if (method === "POST") {
        const form = await readForm(req);
        try {
          const result = songs.saveSong(db, number, songFromForm(form));
          const label = `Louvor ${result.song.number} · ${result.song.title}`;
          return redirect(res, `/admin?ok=${encodeURIComponent(`${label} salvo. Versão dos dados: ${result.version}.`)}`);
        } catch (error) {
          if (!(error instanceof songs.ValidationError)) throw error;
          return sendHtml(res, 422, views.songFormPage({ mode: "edit", originalNumber: number, values: Object.fromEntries(form), errors: error.messages, version }));
        }
      }
    }
    throw new HttpError(405, "Método não permitido");
  }

  function songFromJson(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "JSON inválido");
    const stanzas = typeof body.stanzas === "string" ? songs.parseStanzas(body.stanzas) : body.stanzas;
    return { number: body.number ?? "", title: body.title ?? "", stanzas };
  }

  async function adminApiSongRoutes(req, res, url, method) {
    const p = url.pathname;
    if (p === "/admin/api/songs") {
      if (method === "GET") {
        return sendJson(res, 200, { songs: songs.searchSongs(db, url.searchParams.get("q") ?? ""), ...readVersion(db) });
      }
      if (method === "POST") {
        const result = songs.saveSong(db, null, songFromJson(await readJson(req)));
        return sendJson(res, 201, { ...result, song: songs.getSongDetails(db, result.song.number) });
      }
      throw new HttpError(405, "Método não permitido");
    }
    if (p === "/admin/api/songs/next-number" && method === "GET") {
      return sendJson(res, 200, { nextNumber: songs.nextSongNumber(db), total: songs.countSongs(db), ...readVersion(db) });
    }
    const match = /^\/admin\/api\/songs\/(\d{1,4})$/.exec(p);
    if (!match) throw new HttpError(404, "Louvor não encontrado");
    const number = Number(match[1]);
    if (method === "GET") {
      const song = songs.getSongDetails(db, number);
      if (!song) throw new HttpError(404, "Louvor não encontrado");
      return sendJson(res, 200, { song, ...readVersion(db) });
    }
    if (method === "PUT") {
      const result = songs.saveSong(db, number, songFromJson(await readJson(req)));
      return sendJson(res, 200, { ...result, song: songs.getSongDetails(db, result.song.number) });
    }
    if (method === "DELETE") return sendJson(res, 200, songs.deleteSong(db, number));
    throw new HttpError(405, "Método não permitido");
  }

  async function apiSongRoutes(req, res, url, method) {
    if (url.pathname === "/api/songs") {
      if (method === "GET") return sendJson(res, 200, { songs: songs.listSongs(db, url.searchParams.get("q") ?? ""), ...readVersion(db) });
      if (method === "POST") {
        const result = songs.saveSong(db, null, await readJson(req));
        return sendJson(res, 201, result);
      }
      throw new HttpError(405, "Método não permitido");
    }
    const match = /^\/api\/songs\/([^/]+)$/.exec(url.pathname);
    if (!match) throw new HttpError(404, "Não encontrado");
    const number = parseNumber(match[1]);
    if (method === "GET") {
      const song = songs.getSong(db, number);
      if (!song) throw new HttpError(404, "Louvor não encontrado");
      return sendJson(res, 200, { song, ...readVersion(db) });
    }
    if (method === "PUT") return sendJson(res, 200, songs.saveSong(db, number, await readJson(req)));
    if (method === "DELETE") return sendJson(res, 200, songs.deleteSong(db, number));
    throw new HttpError(405, "Método não permitido");
  }

  async function handle(req, res) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";
    const path = url.pathname;

    if (path === "/healthz" && method === "GET") return sendJson(res, 200, { ok: true, version: readVersion(db).version });
    if (path === "/api/sync/version" && method === "GET") return sendJson(res, 200, readVersion(db));
    if (path === "/api/sync/snapshot" && (method === "GET" || method === "HEAD")) return sendSnapshot(req, res);
    if (path.startsWith("/updates/") && (method === "GET" || method === "HEAD")) {
      return serveStatic(req, res, config.updatesDir, path.slice("/updates/".length));
    }
    if (path.startsWith("/media/illustrated/") && (method === "GET" || method === "HEAD")) {
      return serveIllustratedMedia(req, res, path.slice("/media/illustrated/".length));
    }

    if (method !== "GET" && method !== "HEAD") assertSameOrigin(req);

    if (path === "/" && method === "GET") return redirect(res, "/admin");
    if (path === "/login" && method === "GET") {
      if (auth.isAuthenticated(req)) return redirect(res, "/admin");
      return sendHtml(res, 200, views.loginPage());
    }
    if (path === "/login" && method === "POST") {
      const form = await readForm(req);
      const result = auth.login(clientIp(req), form.get("password"), isSecure(req));
      if (!result.ok) {
        if (result.retryAfter) res.setHeader("Retry-After", String(result.retryAfter));
        return sendHtml(res, result.status, views.loginPage({ error: result.message }));
      }
      return redirect(res, "/admin", { "Set-Cookie": result.cookie });
    }
    if (path === "/logout" && method === "POST") return redirect(res, "/login", { "Set-Cookie": auth.clearCookie(isSecure(req)) });
    if (path === "/api/auth/login" && method === "POST") {
      const body = await readJson(req);
      const result = auth.login(clientIp(req), body?.password, isSecure(req));
      if (!result.ok) return sendJson(res, result.status, { error: result.message }, result.retryAfter ? { "Retry-After": String(result.retryAfter) } : {});
      return sendJson(res, 200, { ok: true }, { "Set-Cookie": result.cookie });
    }

    if (path === "/admin" || path.startsWith("/admin/")) {
      if (!auth.isAuthenticated(req)) {
        if (path.startsWith("/admin/api/")) return sendJson(res, 401, { error: "Não autenticado" });
        return redirect(res, "/login");
      }
      renewSession(req, res);
      return adminRoutes(req, res, url, method);
    }
    if (path === "/api/songs" || path.startsWith("/api/songs/")) {
      if (!auth.isAuthenticated(req)) throw new HttpError(401, "Não autenticado");
      renewSession(req, res);
      return apiSongRoutes(req, res, url, method);
    }
    throw new HttpError(404, "Não encontrado");
  }

  function handleError(req, res, error) {
    let status = 500;
    let message = "Erro interno";
    let details;
    if (error instanceof HttpError) ({ status, message } = error);
    else if (error instanceof songs.ValidationError || error instanceof notices.NoticeValidationError || error instanceof illustrated.IllustratedValidationError) { status = 400; message = "Dados inválidos"; details = error.messages; }
    else if (error instanceof songs.NotFoundError || error instanceof notices.NoticeNotFoundError || error instanceof illustrated.IllustratedNotFoundError) { status = 404; message = error.message; }
    else console.error("Erro ao processar", req.method, req.url, error);
    if (res.headersSent) return res.destroy();
    const errorPath = req.url ?? "";
    if (errorPath.startsWith("/api/") || errorPath.startsWith("/admin/api/")) return sendJson(res, status, details ? { error: message, details } : { error: message });
    return send(res, status, message, { "Content-Type": "text/plain; charset=utf-8" });
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((error) => handleError(req, res, error));
  });
}
