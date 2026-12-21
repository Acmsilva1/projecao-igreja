import path from "node:path";
import { fileURLToPath } from "node:url";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function intFromEnv(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Variável ${name} inválida: use um inteiro entre ${min} e ${max}`);
  }
  return value;
}

export function loadConfig(env = process.env) {
  const adminPassword = env.ADMIN_PASSWORD ?? "";
  const sessionSecret = env.SESSION_SECRET ?? "";
  if (adminPassword.length < 12) throw new Error("Defina ADMIN_PASSWORD com pelo menos 12 caracteres");
  if (sessionSecret.length < 32) throw new Error("Defina SESSION_SECRET com pelo menos 32 caracteres");
  const cookieSecure = (env.COOKIE_SECURE ?? "auto").toLowerCase();
  if (!["auto", "true", "false"].includes(cookieSecure)) throw new Error("COOKIE_SECURE deve ser auto, true ou false");
  const dataDir = path.resolve(env.DATA_DIR || path.join(serverDir, ".data"));
  return {
    host: env.HOST || "0.0.0.0",
    port: intFromEnv(env, "PORT", 3000, 0, 65535),
    dataDir,
    dbPath: path.join(dataDir, "projecao.sqlite"),
    cacheDir: path.join(dataDir, "cache"),
    seedDbPath: path.resolve(env.SEED_DB_PATH || path.join(serverDir, "..", "data", "projecao.sqlite")),
    updatesDir: path.resolve(env.UPDATES_DIR || path.join(dataDir, "updates")),
    illustratedMediaDir: path.resolve(env.ILLUSTRATED_MEDIA_DIR || path.join(dataDir, "media", "illustrated")),
    adminPassword,
    sessionSecret,
    sessionTtlMs: intFromEnv(env, "SESSION_TTL_DAYS", 90, 1, 365) * 24 * 60 * 60 * 1000,
    sessionRenewAfterMs: 24 * 60 * 60 * 1000,
    trustProxy: ["1", "true"].includes((env.TRUST_PROXY ?? "").toLowerCase()),
    cookieSecure,
    loginMaxAttempts: intFromEnv(env, "LOGIN_MAX_ATTEMPTS", 5, 1, 100),
    loginWindowMs: intFromEnv(env, "LOGIN_WINDOW_MINUTES", 15, 1, 24 * 60) * 60 * 1000,
  };
}
