import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { ensureNoticesTable } from "./repositories/notices.js";
import { ensureIllustratedTable } from "./repositories/illustrated.js";

export function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function seedDatabase(seedDbPath, dbPath) {
  if (!fs.existsSync(seedDbPath)) throw new Error(`Banco-semente não encontrado em ${seedDbPath}`);
  const tmpPath = `${dbPath}.seed-${process.pid}.tmp`;
  fs.rmSync(tmpPath, { force: true });
  fs.copyFileSync(seedDbPath, tmpPath);
  const seed = new DatabaseSync(tmpPath);
  try {
    const { integrity_check: integrity } = seed.prepare("PRAGMA integrity_check").get();
    if (integrity !== "ok") throw new Error(`Banco-semente corrompido: ${integrity}`);
    const now = new Date().toISOString();
    seed.prepare("INSERT OR IGNORE INTO app_metadata(key,value) VALUES('data_version','1')").run();
    seed.prepare("INSERT OR IGNORE INTO app_metadata(key,value) VALUES('data_updated_at',?)").run(now);
    ensureNoticesTable(seed);
    ensureIllustratedTable(seed);
  } finally {
    seed.close();
  }
  fs.renameSync(tmpPath, dbPath);
}

export function openDatabase(config) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const seeded = !fs.existsSync(config.dbPath);
  if (seeded) seedDatabase(config.seedDbPath, config.dbPath);
  const db = new DatabaseSync(config.dbPath);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.prepare("INSERT OR IGNORE INTO app_metadata(key,value) VALUES('data_version','1')").run();
  db.prepare("INSERT OR IGNORE INTO app_metadata(key,value) VALUES('data_updated_at',?)").run(new Date().toISOString());
  ensureNoticesTable(db);
  ensureIllustratedTable(db);
  return { db, seeded };
}

export function readVersion(db) {
  const rows = db.prepare(
    "SELECT key,value FROM app_metadata WHERE key IN ('data_version','data_updated_at')",
  ).all();
  const map = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  return { version: Number(map.data_version ?? 0), updatedAt: map.data_updated_at ?? null };
}

export function bumpVersion(db) {
  db.prepare("UPDATE app_metadata SET value = CAST(value AS INTEGER) + 1 WHERE key='data_version'").run();
  db.prepare("UPDATE app_metadata SET value = ? WHERE key='data_updated_at'").run(new Date().toISOString());
  return readVersion(db);
}
