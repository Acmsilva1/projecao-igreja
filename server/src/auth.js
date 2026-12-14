import crypto from "node:crypto";

const COOKIE_NAME = "projecao_sessao";

function sha256(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

function parseCookies(header) {
  const cookies = new Map();
  for (const part of (header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0) cookies.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
  }
  return cookies;
}

export function createAuth(config) {
  const expectedPassword = sha256(config.adminPassword);
  const attempts = new Map();
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of attempts) if (entry.resetAt <= now) attempts.delete(key);
  }, config.loginWindowMs);
  cleanup.unref();

  function sign(payload) {
    return crypto.createHmac("sha256", config.sessionSecret).update(payload).digest("base64url");
  }

  function cookie(value, maxAgeSeconds, secure) {
    const expires = new Date(Date.now() + maxAgeSeconds * 1000).toUTCString();
    return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}; Expires=${expires}${secure ? "; Secure" : ""}`;
  }

  function issueCookie(secure) {
    const now = Date.now();
    const payload = Buffer.from(JSON.stringify({ iat: now, exp: now + config.sessionTtlMs, nonce: crypto.randomBytes(12).toString("hex") })).toString("base64url");
    return cookie(`${payload}.${sign(payload)}`, Math.floor(config.sessionTtlMs / 1000), secure);
  }

  function login(ip, password, secure) {
    const now = Date.now();
    const entry = attempts.get(ip);
    if (entry && entry.resetAt > now && entry.count >= config.loginMaxAttempts) {
      return { ok: false, status: 429, message: "Muitas tentativas. Aguarde alguns minutos.", retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
    }
    const valid = crypto.timingSafeEqual(sha256(String(password ?? "")), expectedPassword);
    if (!valid) {
      if (!entry || entry.resetAt <= now) attempts.set(ip, { count: 1, resetAt: now + config.loginWindowMs });
      else entry.count += 1;
      return { ok: false, status: 401, message: "Senha incorreta." };
    }
    attempts.delete(ip);
    return { ok: true, cookie: issueCookie(secure) };
  }

  function readSession(req) {
    const token = parseCookies(req.headers.cookie).get(COOKIE_NAME);
    if (!token) return null;
    const [payload, signature] = token.split(".");
    if (!payload || !signature) return null;
    const given = Buffer.from(signature);
    const expected = Buffer.from(sign(payload));
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      if (typeof data.exp !== "number" || data.exp <= Date.now()) return null;
      return data;
    } catch {
      return null;
    }
  }

  function isAuthenticated(req) {
    return readSession(req) !== null;
  }

  function renewedCookie(req, secure) {
    const session = readSession(req);
    if (!session) return null;
    const issuedAt = typeof session.iat === "number" ? session.iat : session.exp - config.sessionTtlMs;
    return Date.now() - issuedAt >= config.sessionRenewAfterMs ? issueCookie(secure) : null;
  }

  return { login, isAuthenticated, renewedCookie, clearCookie: (secure) => cookie("", 0, secure) };
}
