import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";

const HASH_RE = /^[a-f0-9]{64}$/;

export type IllustratedCacheStatus = {
  running: boolean;
  totalFiles: number;
  cachedFiles: number;
  missingFiles: number;
  totalBytes: number;
  missingBytes: number;
  downloadedInRun: number;
  failedInRun: number;
};

export function ensureIllustratedTableLocal(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS song_illustrated_slides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      position INTEGER NOT NULL CHECK(position > 0),
      sha256 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      width INTEGER NOT NULL DEFAULT 1920,
      height INTEGER NOT NULL DEFAULT 1080,
      UNIQUE(song_id, position)
    );
    CREATE INDEX IF NOT EXISTS idx_song_illustrated_slides_song ON song_illustrated_slides(song_id);
    CREATE INDEX IF NOT EXISTS idx_song_illustrated_slides_sha256 ON song_illustrated_slides(sha256);
  `);
}

export function isCachedHash(cacheDir: string, sha256: string): boolean {
  if (!HASH_RE.test(sha256)) return false;
  try {
    const stat = fs.statSync(path.join(cacheDir, `${sha256}.webp`));
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

export function getIllustratedCacheStats(db: Database.Database, cacheDir: string): IllustratedCacheStatus {
  const tableExists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='song_illustrated_slides'",
  ).get();
  if (!tableExists) {
    return {
      running: false,
      totalFiles: 0,
      cachedFiles: 0,
      missingFiles: 0,
      totalBytes: 0,
      missingBytes: 0,
      downloadedInRun: 0,
      failedInRun: 0,
    };
  }
  const rows = db.prepare(
    "SELECT sha256, MAX(size_bytes) AS size_bytes FROM song_illustrated_slides GROUP BY sha256",
  ).all() as Array<{ sha256: string; size_bytes: number }>;

  let cachedFiles = 0;
  let totalBytes = 0;
  let missingBytes = 0;
  for (const row of rows) {
    const size = Number(row.size_bytes) || 0;
    totalBytes += size;
    if (isCachedHash(cacheDir, row.sha256)) {
      cachedFiles += 1;
    } else {
      missingBytes += size;
    }
  }
  return {
    running: false,
    totalFiles: rows.length,
    cachedFiles,
    missingFiles: rows.length - cachedFiles,
    totalBytes,
    missingBytes,
    downloadedInRun: 0,
    failedInRun: 0,
  };
}

async function downloadOneHash(
  serverUrl: string,
  cacheDir: string,
  sha256: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<boolean> {
  if (!HASH_RE.test(sha256)) return false;
  if (isCachedHash(cacheDir, sha256)) return true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const target = path.join(cacheDir, `${sha256}.webp`);
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    const res = await fetchImpl(`${serverUrl.replace(/\/+$/, "")}/media/illustrated/${sha256}.webp`, {
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    const actual = createHash("sha256").update(buf).digest("hex");
    if (actual !== sha256) return false;
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, target);
    return true;
  } catch {
    fs.rmSync(tmp, { force: true });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function cleanupOrphanCachedFiles(db: Database.Database, cacheDir: string): number {
  const tableExists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='song_illustrated_slides'",
  ).get();
  if (!tableExists || !fs.existsSync(cacheDir)) return 0;
  const rows = db.prepare("SELECT DISTINCT sha256 FROM song_illustrated_slides").all() as Array<{ sha256: string }>;
  const valid = new Set(rows.map((r) => `${r.sha256}.webp`));
  let removed = 0;
  for (const name of fs.readdirSync(cacheDir)) {
    if (name.endsWith(".tmp")) {
      fs.rmSync(path.join(cacheDir, name), { force: true });
      continue;
    }
    if (/^[a-f0-9]{64}\.webp$/.test(name) && !valid.has(name)) {
      fs.rmSync(path.join(cacheDir, name), { force: true });
      removed += 1;
    }
  }
  return removed;
}

export async function syncIllustratedCache(options: {
  getDb: () => Database.Database | null;
  cacheDir: string;
  serverUrl: string;
  concurrency?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  onProgress?: (status: IllustratedCacheStatus) => void;
}): Promise<IllustratedCacheStatus> {
  const { getDb, cacheDir, serverUrl, concurrency = 4, timeoutMs = 20000, fetchImpl = fetch, onProgress } = options;
  const db = getDb();
  if (!db) {
    return {
      running: false, totalFiles: 0, cachedFiles: 0, missingFiles: 0,
      totalBytes: 0, missingBytes: 0, downloadedInRun: 0, failedInRun: 0,
    };
  }
  fs.mkdirSync(cacheDir, { recursive: true });
  cleanupOrphanCachedFiles(db, cacheDir);

  const tableExists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='song_illustrated_slides'",
  ).get();
  if (!tableExists) {
    const empty = getIllustratedCacheStats(db, cacheDir);
    onProgress?.(empty);
    return empty;
  }

  const rows = db.prepare(
    "SELECT sha256, MAX(size_bytes) AS size_bytes FROM song_illustrated_slides GROUP BY sha256",
  ).all() as Array<{ sha256: string; size_bytes: number }>;

  const missing: Array<{ sha256: string; size_bytes: number }> = [];
  let cachedFiles = 0;
  let totalBytes = 0;
  let missingBytes = 0;
  for (const row of rows) {
    const size = Number(row.size_bytes) || 0;
    totalBytes += size;
    if (isCachedHash(cacheDir, row.sha256)) {
      cachedFiles += 1;
    } else {
      missing.push({ sha256: row.sha256, size_bytes: size });
      missingBytes += size;
    }
  }

  let downloadedInRun = 0;
  let failedInRun = 0;
  const emit = (running: boolean) => {
    onProgress?.({
      running,
      totalFiles: rows.length,
      cachedFiles,
      missingFiles: rows.length - cachedFiles,
      totalBytes,
      missingBytes,
      downloadedInRun,
      failedInRun,
    });
  };

  if (missing.length === 0) {
    emit(false);
    return {
      running: false, totalFiles: rows.length, cachedFiles, missingFiles: 0,
      totalBytes, missingBytes: 0, downloadedInRun: 0, failedInRun: 0,
    };
  }

  emit(true);
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), missing.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < missing.length) {
      const idx = cursor;
      cursor += 1;
      const item = missing[idx];
      const ok = await downloadOneHash(serverUrl, cacheDir, item.sha256, fetchImpl, timeoutMs);
      if (ok) {
        cachedFiles += 1;
        downloadedInRun += 1;
        missingBytes = Math.max(0, missingBytes - item.size_bytes);
      } else {
        failedInRun += 1;
      }
      emit(true);
    }
  });
  await Promise.all(workers);

  const finalStatus: IllustratedCacheStatus = {
    running: false,
    totalFiles: rows.length,
    cachedFiles,
    missingFiles: rows.length - cachedFiles,
    totalBytes,
    missingBytes,
    downloadedInRun,
    failedInRun,
  };
  onProgress?.(finalStatus);
  return finalStatus;
}

export async function ensureSongIllustratedCached(options: {
  db: Database.Database;
  cacheDir: string;
  serverUrl: string;
  songId: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ ready: boolean; cachedCount: number; totalCount: number }> {
  const { db, cacheDir, serverUrl, songId, timeoutMs = 15000, fetchImpl = fetch } = options;
  const tableExists = db.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='song_illustrated_slides'",
  ).get();
  if (!tableExists) return { ready: false, cachedCount: 0, totalCount: 0 };

  const slides = db.prepare(
    "SELECT DISTINCT sha256 FROM song_illustrated_slides WHERE song_id = ? ORDER BY position",
  ).all(songId) as Array<{ sha256: string }>;
  if (slides.length === 0) return { ready: false, cachedCount: 0, totalCount: 0 };

  const missing = slides.filter((s) => !isCachedHash(cacheDir, s.sha256));
  if (missing.length > 0) {
    fs.mkdirSync(cacheDir, { recursive: true });
    await Promise.all(
      missing.map((s) => downloadOneHash(serverUrl, cacheDir, s.sha256, fetchImpl, timeoutMs)),
    );
  }
  const cachedCount = slides.filter((s) => isCachedHash(cacheDir, s.sha256)).length;
  return { ready: cachedCount === slides.length, cachedCount, totalCount: slides.length };
}
