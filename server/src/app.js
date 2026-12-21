import fs from "node:fs";
import http from "node:http";
import { createAuth } from "./auth.js";
import { readVersion } from "./db.js";
import * as notices from "./repositories/notices.js";
import * as songs from "./repositories/songs.js";
import { serveStatic } from "./static.js";
import * as views from "./views.js";

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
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

async function readMultipartForm(req) {
  const contentType = req.headers["content-type"] ?? "";
  if (contentType.toLowerCase().startsWith("multipart/form-data")) {
    const raw = await readRawBody(req, MAX_UPLOAD_BYTES);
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
    if (path === "/admin" && method === "GET") {
      const query = url.searchParams.get("q") ?? "";
      return sendHtml(res, 200, views.songListPage({ songs: songs.listSongs(db, query), query, notice: url.searchParams.get("ok") ?? "", version }));
    }
    if (path === "/admin/songs/new" && method === "GET") {
      return sendHtml(res, 200, views.songFormPage({ mode: "create", values: { number: "", title: "", stanzas: "" }, version }));
    }
    if (path === "/admin/songs" && method === "POST") {
      const form = await readForm(req);
      try {
        const result = songs.saveSong(db, null, songFromForm(form));
        const label = /^GL\s*-\s*/i.test(result.song.title) ? result.song.title : `Louvor ${result.song.number}`;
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
          const label = /^GL\s*-\s*/i.test(result.song.title) ? result.song.title : `Louvor ${result.song.number}`;
          return redirect(res, `/admin?ok=${encodeURIComponent(`${label} salvo. Versão dos dados: ${result.version}.`)}`);
        } catch (error) {
          if (!(error instanceof songs.ValidationError)) throw error;
          return sendHtml(res, 422, views.songFormPage({ mode: "edit", originalNumber: number, values: Object.fromEntries(form), errors: error.messages, version }));
        }
      }
    }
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
      if (!auth.isAuthenticated(req)) return redirect(res, "/login");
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
    else if (error instanceof songs.ValidationError || error instanceof notices.NoticeValidationError) { status = 400; message = "Dados inválidos"; details = error.messages; }
    else if (error instanceof songs.NotFoundError || error instanceof notices.NoticeNotFoundError) { status = 404; message = error.message; }
    else console.error("Erro ao processar", req.method, req.url, error);
    if (res.headersSent) return res.destroy();
    if ((req.url ?? "").startsWith("/api/")) return sendJson(res, status, details ? { error: message, details } : { error: message });
    return send(res, status, message, { "Content-Type": "text/plain; charset=utf-8" });
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((error) => handleError(req, res, error));
  });
}
