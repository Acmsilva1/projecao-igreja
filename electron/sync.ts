import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import zlib from "node:zlib";
import type Database from "better-sqlite3";

export type SyncState = "offline" | "syncing" | "updated" | "pending";

export type SyncStatus = {
  state: SyncState;
  lastSyncAt: string | null;
  dataVersion: number;
  availableVersion: number | null;
  serverUrl: string;
  phase: "connecting" | "downloading" | "validating" | "applying" | null;
  progressPercent: number | null;
};

type DatabaseFactory = (file: string) => Database.Database;

export type SyncClientOptions = {
  serverUrl: string;
  seedDbPath: string;
  dbPath: string;
  stateFile: string;
  openDatabase: DatabaseFactory;
  canApply: () => boolean;
  closeDatabase: () => void;
  reopenDatabase: () => void;
  onStatus?: (status: SyncStatus) => void;
  onDataReplaced?: () => void;
  timeoutMs?: number;
  downloadTimeoutMs?: number;
  maxDownloadBytes?: number;
  fetchImpl?: typeof fetch;
};

const MIN_COUNTS: Record<string, number> = {
  bible_books: 66,
  bible_verses: 31000,
  songs: 1,
  song_slides: 1,
};

export function readDataVersion(db: Database.Database) {
  const row = db.prepare("SELECT value FROM app_metadata WHERE key='data_version'").get() as { value: string } | undefined;
  const version = Number(row?.value ?? 0);
  return Number.isInteger(version) && version > 0 ? version : 0;
}

export function validateSnapshot(db: Database.Database, expectedVersion: number) {
  const integrity = db.pragma("integrity_check", { simple: true });
  if (integrity !== "ok") throw new Error(`integrity_check falhou: ${String(integrity)}`);
  for (const [table, min] of Object.entries(MIN_COUNTS)) {
    const { count } = db.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number };
    if (count < min) throw new Error(`Tabela ${table} com ${count} linhas (mínimo ${min})`);
  }
  const orphan = db.prepare("SELECT count(*) AS count FROM songs s WHERE NOT EXISTS (SELECT 1 FROM song_slides sl WHERE sl.song_id=s.id)").get() as { count: number };
  if (orphan.count > 0) throw new Error(`${orphan.count} louvores sem estrofes`);
  const version = readDataVersion(db);
  if (version !== expectedVersion) throw new Error(`Versão do snapshot ${version} difere da anunciada ${expectedVersion}`);
}

export class SyncClient {
  private status: SyncStatus;
  private running: Promise<void> | null = null;
  private checking: Promise<void> | null = null;
  private pending: { path: string; version: number } | null = null;
  private timer: NodeJS.Timeout | null = null;
  private intervalMs = 10 * 60 * 1000;
  private readonly fetchImpl: typeof fetch;
  private readonly tmpPath: string;

  constructor(private readonly options: SyncClientOptions, localVersion: number) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.tmpPath = `${options.dbPath}.download.tmp`;
    this.status = { state: "offline", lastSyncAt: this.readLastSync(), dataVersion: localVersion, availableVersion: null, serverUrl: options.serverUrl, phase: null, progressPercent: null };
    fs.rmSync(this.tmpPath, { force: true });
  }

  getStatus(): SyncStatus {
    return { ...this.status };
  }

  start(intervalMs: number) {
    this.intervalMs = intervalMs;
    if (this.status.lastSyncAt) void this.checkForUpdates();
    else void this.syncNow();
    this.scheduleNext();
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  syncNow(): Promise<void> {
    if (!this.running) {
      this.running = (async () => {
        if (this.checking) await this.checking;
        await this.runOnce();
      })().finally(() => { this.running = null; });
    }
    return this.running;
  }

  checkForUpdates(): Promise<void> {
    if (this.running) return this.running;
    if (!this.checking) {
      this.checking = this.refreshAvailableVersion().finally(() => { this.checking = null; });
    }
    return this.checking;
  }

  applyPendingIfSafe() {
    if (!this.pending || !this.options.canApply()) return false;
    const pending = this.pending;
    this.setStatus({ state: "syncing", phase: "applying", progressPercent: 95 });
    const localSettings = this.readLocalSettings();
    try {
      const next = this.options.openDatabase(pending.path);
      try {
        next.transaction(() => {
          next.prepare("DELETE FROM settings").run();
          const insert = next.prepare("INSERT INTO settings(key,value_json) VALUES(?,?)");
          for (const row of localSettings) insert.run(row.key, row.value_json);
        })();
        next.pragma("journal_mode = DELETE");
      } finally {
        next.close();
      }
    } catch (error) {
      this.discardPending(`Snapshot baixado inutilizável: ${errorMessage(error)}`);
      return false;
    }
    this.options.closeDatabase();
    try {
      fs.renameSync(pending.path, this.options.dbPath);
    } catch (error) {
      this.options.reopenDatabase();
      console.warn("Não foi possível trocar o banco local agora:", errorMessage(error));
      return false;
    }
    this.options.reopenDatabase();
    this.pending = null;
    this.markUpdated(pending.version);
    this.options.onDataReplaced?.();
    return true;
  }

  private async runOnce() {
    if (this.pending) {
      if (!this.applyPendingIfSafe()) this.setStatus({ state: "pending" });
      if (this.pending) return;
    }
    this.setStatus({ state: "syncing", phase: "connecting", progressPercent: null, availableVersion: null });
    try {
      let remoteVersion: number | null = null;
      let remoteError: unknown;
      try {
        remoteVersion = await this.fetchVersion();
      } catch (error) {
        remoteError = error;
      }
      const seedVersion = this.readSeedVersion();
      const localVersion = this.status.dataVersion;
      if (seedVersion > localVersion && (remoteVersion === null || seedVersion >= remoteVersion)) {
        const version = this.prepareSeedSnapshot(seedVersion);
        this.pending = { path: this.tmpPath, version };
        if (!this.applyPendingIfSafe()) this.setStatus({ state: "pending", availableVersion: null });
        return;
      }
      if (remoteVersion !== null && remoteVersion > localVersion) {
        const version = await this.downloadSnapshot(remoteVersion);
        this.pending = { path: this.tmpPath, version };
        if (!this.applyPendingIfSafe()) this.setStatus({ state: "pending", availableVersion: null });
        return;
      }
      if (remoteVersion === null && seedVersion <= localVersion) throw remoteError;
      if (remoteVersion !== null && remoteVersion <= localVersion) {
        if (!this.status.lastSyncAt && this.status.dataVersion > 0) {
          const local = this.options.openDatabase(this.options.dbPath);
          try { validateSnapshot(local, this.status.dataVersion); } finally { local.close(); }
        } else if (!this.status.lastSyncAt) {
          throw new Error("A biblioteca ainda não está disponível no servidor");
        }
        this.markUpdated(this.status.dataVersion);
      }
    } catch (error) {
      fs.rmSync(this.tmpPath, { force: true });
      console.warn("Sincronização indisponível, usando a última cópia local:", errorMessage(error));
      this.setStatus({ state: "offline", phase: null, progressPercent: null });
    }
  }

  private async refreshAvailableVersion() {
    const seedVersion = this.readSeedVersion();
    let remoteVersion = 0;
    try { remoteVersion = await this.fetchVersion(); } catch { /* Pacotes locais ainda podem conter dados mais novos. */ }
    const availableVersion = Math.max(seedVersion, remoteVersion);
    this.setStatus({ availableVersion: availableVersion > this.status.dataVersion ? availableVersion : null });
  }

  private readSeedVersion() {
    if (!this.options.seedDbPath || !fs.existsSync(this.options.seedDbPath)) return 0;
    const seed = this.options.openDatabase(this.options.seedDbPath);
    try { return readDataVersion(seed); } finally { seed.close(); }
  }

  private prepareSeedSnapshot(version: number) {
    this.setStatus({ state: "syncing", phase: "downloading", progressPercent: 0, availableVersion: null });
    fs.rmSync(this.tmpPath, { force: true });
    fs.copyFileSync(this.options.seedDbPath, this.tmpPath);
    this.setStatus({ state: "syncing", phase: "validating", progressPercent: 90 });
    const candidate = this.options.openDatabase(this.tmpPath);
    try { validateSnapshot(candidate, version); } finally { candidate.close(); }
    return version;
  }

  private async fetchVersion() {
    const response = await this.fetchImpl(`${this.options.serverUrl}/api/sync/version`, {
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 8000),
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Servidor respondeu ${response.status}`);
    const body = await response.json() as { version?: unknown };
    if (typeof body.version !== "number" || !Number.isInteger(body.version) || body.version < 0) {
      throw new Error("Resposta de versão inválida");
    }
    return body.version;
  }

  private async downloadSnapshot(announcedVersion: number) {
    this.setStatus({ state: "syncing", phase: "downloading", progressPercent: 0 });
    const response = await this.fetchImpl(`${this.options.serverUrl}/api/sync/snapshot`, {
      signal: AbortSignal.timeout(this.options.downloadTimeoutMs ?? 5 * 60 * 1000),
    });
    if (!response.ok || !response.body) throw new Error(`Download do snapshot falhou: ${response.status}`);
    const version = Number(response.headers.get("x-data-version"));
    const expectedHash = response.headers.get("x-content-sha256");
    if (!Number.isInteger(version) || version < announcedVersion) throw new Error("Snapshot com versão inesperada");
    if (!expectedHash || !/^[a-f0-9]{64}$/.test(expectedHash)) throw new Error("Snapshot sem hash");

    const maxBytes = this.options.maxDownloadBytes ?? 300 * 1024 * 1024;
    const hash = createHash("sha256");
    let written = 0;
    const contentLength = Number(response.headers.get("content-length")) || 0;
    let downloaded = 0;
    let lastProgressAt = 0;
    const transferMeter = new Transform({
      transform: (chunk: Buffer, _encoding, callback) => {
        downloaded += chunk.length;
        if (contentLength > 0) {
          const percent = Math.min(85, Math.floor(downloaded / contentLength * 85));
          const now = Date.now();
          if (now - lastProgressAt > 150 || percent >= 85) {
            lastProgressAt = now;
            this.setStatus({ state: "syncing", phase: "downloading", progressPercent: percent });
          }
        }
        callback(null, chunk);
      },
    });
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        written += chunk.length;
        if (written > maxBytes) return callback(new Error("Snapshot maior que o limite"));
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    fs.rmSync(this.tmpPath, { force: true });
    await pipeline(
      Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>),
      transferMeter,
      zlib.createGunzip(),
      meter,
      fs.createWriteStream(this.tmpPath),
    );
    if (hash.digest("hex") !== expectedHash) throw new Error("Hash do snapshot não confere");

    this.setStatus({ state: "syncing", phase: "validating", progressPercent: 90 });
    const candidate = this.options.openDatabase(this.tmpPath);
    try {
      validateSnapshot(candidate, version);
    } finally {
      candidate.close();
    }
    return version;
  }

  private readLocalSettings() {
    const current = this.options.openDatabase(this.options.dbPath);
    try {
      return current.prepare("SELECT key,value_json FROM settings").all() as Array<{ key: string; value_json: string }>;
    } finally {
      current.close();
    }
  }

  private discardPending(reason: string) {
    console.warn(reason);
    if (this.pending) fs.rmSync(this.pending.path, { force: true });
    this.pending = null;
    this.setStatus({ state: "offline" });
  }

  private markUpdated(version: number) {
    const lastSyncAt = new Date().toISOString();
    try {
      fs.writeFileSync(this.options.stateFile, JSON.stringify({ lastSyncAt, dataVersion: version }));
    } catch (error) {
      console.warn("Não foi possível gravar o estado da sincronização:", errorMessage(error));
    }
    this.setStatus({ state: "updated", lastSyncAt, dataVersion: version, availableVersion: null, phase: null, progressPercent: 100 });
    this.scheduleNext();
  }

  private readLastSync() {
    try {
      const data = JSON.parse(fs.readFileSync(this.options.stateFile, "utf8")) as { lastSyncAt?: unknown };
      return typeof data.lastSyncAt === "string" ? data.lastSyncAt : null;
    } catch {
      return null;
    }
  }

  private setStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    this.options.onStatus?.(this.getStatus());
  }

  private scheduleNext() {
    if (this.timer) clearTimeout(this.timer);
    const delay = this.status.lastSyncAt ? this.intervalMs : Math.min(this.intervalMs, 15_000);
    this.timer = setTimeout(() => {
      const refresh = this.status.lastSyncAt ? this.checkForUpdates() : this.syncNow();
      void refresh.finally(() => this.scheduleNext());
    }, delay);
    this.timer.unref?.();
  }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function syncStateFile(userDataPath: string) {
  return path.join(userDataPath, "sync-state.json");
}
