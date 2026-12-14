import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { readVersion } from "../db.js";

export function createSnapshotService(db, cacheDir) {
  fs.mkdirSync(cacheDir, { recursive: true });
  let current = null;
  let building = null;

  async function build() {
    const stamp = `${Date.now()}-${process.pid}`;
    const rawPath = path.join(cacheDir, `build-${stamp}.sqlite`);
    const gzTmpPath = path.join(cacheDir, `build-${stamp}.sqlite.gz.tmp`);
    try {
      db.exec(`VACUUM INTO '${rawPath.replaceAll("'", "''")}'`);
      const copy = new DatabaseSync(rawPath);
      let version;
      try {
        copy.exec("PRAGMA journal_mode = DELETE");
        version = readVersion(copy).version;
      } finally {
        copy.close();
      }
      const hash = crypto.createHash("sha256");
      const hasher = new Transform({
        transform(chunk, _encoding, callback) {
          hash.update(chunk);
          callback(null, chunk);
        },
      });
      await pipeline(fs.createReadStream(rawPath), hasher, zlib.createGzip({ level: 6 }), fs.createWriteStream(gzTmpPath));
      const finalPath = path.join(cacheDir, `snapshot-v${version}.sqlite.gz`);
      fs.renameSync(gzTmpPath, finalPath);
      const snapshot = { version, path: finalPath, size: fs.statSync(finalPath).size, sha256: hash.digest("hex") };
      for (const name of fs.readdirSync(cacheDir)) {
        if (name !== path.basename(finalPath)) fs.rmSync(path.join(cacheDir, name), { force: true });
      }
      return snapshot;
    } finally {
      fs.rmSync(rawPath, { force: true });
      fs.rmSync(gzTmpPath, { force: true });
    }
  }

  async function get() {
    const { version } = readVersion(db);
    if (current && current.version >= version && fs.existsSync(current.path)) return current;
    if (!building) {
      building = build()
        .then((snapshot) => { current = snapshot; return snapshot; })
        .finally(() => { building = null; });
    }
    const snapshot = await building;
    return snapshot.version >= version ? snapshot : get();
  }

  return { get };
}
