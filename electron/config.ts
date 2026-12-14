import fs from "node:fs";
import path from "node:path";

export const DEFAULT_SERVER_URL = "https://projecao-igreja.duckdns.org";
export const SYNC_INTERVAL_MS = 10 * 60 * 1000;
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

function normalizeServerUrl(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function resolveServerUrl(userDataPath: string) {
  const fromEnv = normalizeServerUrl(process.env.PROJECAO_SERVER_URL);
  if (fromEnv) return fromEnv;
  try {
    const file = JSON.parse(fs.readFileSync(path.join(userDataPath, "config.json"), "utf8")) as { serverUrl?: unknown };
    const fromFile = normalizeServerUrl(file.serverUrl);
    if (fromFile) return fromFile;
  } catch {
    // Sem config.json local: usa o padrão embutido.
  }
  return DEFAULT_SERVER_URL;
}
