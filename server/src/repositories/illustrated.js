import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bumpVersion, transaction } from "../db.js";

const MAX_SLIDE_BYTES = 10 * 1024 * 1024;
const MAX_SLIDES_PER_SONG = 60;
const FILENAME_RE = /^[a-f0-9]{64}\.webp$/;

export class IllustratedValidationError extends Error {
  constructor(messages) {
    super(messages.join("; "));
    this.messages = messages;
  }
}

export class IllustratedNotFoundError extends Error {
  constructor(message = "Louvor não encontrado") {
    super(message);
  }
}

export function isValidIllustratedFilename(filename) {
  return typeof filename === "string" && FILENAME_RE.test(filename);
}

export function ensureIllustratedTable(db) {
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

function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
    && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) {
    return "webp";
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return "png";
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "jpeg";
  }
  return null;
}

function convertToWebpBuffer(rawBuf, ext) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "projecao-webp-"));
  const inPath = path.join(tmpDir, `input.${ext}`);
  const outPath = path.join(tmpDir, "output.webp");
  try {
    fs.writeFileSync(inPath, rawBuf);
    try {
      execFileSync("cwebp", ["-quiet", "-q", "85", inPath, "-o", outPath], { timeout: 15000 });
      return fs.readFileSync(outPath);
    } catch {
      execFileSync("python3", [
        "-c",
        "import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], 'WEBP', quality=85)",
        inPath,
        outPath,
      ], { timeout: 15000 });
      return fs.readFileSync(outPath);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function listIllustratedSongs(db, query = "") {
  ensureIllustratedTable(db);
  const q = String(query ?? "").trim();
  const baseSql = `
    SELECT s.id, s.number, s.title,
      count(sis.id) AS slide_count,
      sum(sis.size_bytes) AS total_bytes,
      (SELECT sha256 FROM song_illustrated_slides first_s WHERE first_s.song_id = s.id ORDER BY first_s.position LIMIT 1) AS first_sha256
      ,(SELECT group_concat(ordered.sha256, ',') FROM (SELECT sha256 FROM song_illustrated_slides o WHERE o.song_id = s.id ORDER BY o.position) ordered) AS slide_hashes
    FROM songs s
    JOIN song_illustrated_slides sis ON sis.song_id = s.id
  `;
  if (!q) {
    return db.prepare(`${baseSql} GROUP BY s.id ORDER BY s.number`).all();
  }
  const num = /^\d{1,4}$/.test(q) ? Number(q) : -1;
  const pattern = `%${q.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")}%`;
  return db.prepare(`
    ${baseSql}
    WHERE s.number = ? OR s.normalized_title LIKE ?
    GROUP BY s.id ORDER BY s.number
  `).all(num, pattern);
}

export function getSongWithIllustratedSlides(db, songNumber) {
  ensureIllustratedTable(db);
  const song = db.prepare("SELECT id, number, title FROM songs WHERE number = ?").get(songNumber);
  if (!song) return null;
  const slides = db.prepare(
    "SELECT id, song_id, position, sha256, size_bytes, width, height FROM song_illustrated_slides WHERE song_id = ? ORDER BY position",
  ).all(song.id);
  return { ...song, slides };
}

function cleanupOrphanMedia(db, mediaDir, candidateHashes) {
  if (!mediaDir || !candidateHashes.length) return;
  const check = db.prepare("SELECT 1 FROM song_illustrated_slides WHERE sha256 = ? LIMIT 1");
  for (const hash of candidateHashes) {
    if (!/^[a-f0-9]{64}$/.test(hash)) continue;
    if (!check.get(hash)) {
      fs.rmSync(path.join(mediaDir, `${hash}.webp`), { force: true });
    }
  }
}

export function replaceSongIllustratedSlides(db, mediaDir, songNumber, files) {
  ensureIllustratedTable(db);
  const song = db.prepare("SELECT id, number, title FROM songs WHERE number = ?").get(songNumber);
  if (!song) throw new IllustratedNotFoundError("Louvor não encontrado.");

  const list = Array.isArray(files) ? files : [];
  const errors = [];
  if (list.length === 0) errors.push("Envie pelo menos uma imagem (PNG, JPG ou WebP).");
  if (list.length > MAX_SLIDES_PER_SONG) errors.push(`Limite de ${MAX_SLIDES_PER_SONG} slides por louvor.`);

  const prepared = [];
  for (let i = 0; i < list.length; i += 1) {
    const raw = list[i];
    const bytes = raw instanceof Uint8Array ? Buffer.from(raw) : Buffer.isBuffer(raw) ? raw : null;
    if (!bytes || bytes.length < 12) {
      errors.push(`Arquivo ${i + 1} inválido ou vazio.`);
      continue;
    }
    if (bytes.length > MAX_SLIDE_BYTES) {
      errors.push(`Arquivo ${i + 1} excede o limite de 10 MB.`);
      continue;
    }
    const kind = detectImageType(bytes);
    if (!kind) {
      errors.push(`Arquivo ${i + 1} em formato inválido. Envie apenas PNG, JPG ou WebP.`);
      continue;
    }
    let webpBytes = bytes;
    if (kind !== "webp") {
      try {
        webpBytes = convertToWebpBuffer(bytes, kind);
      } catch {
        errors.push(`Não foi possível converter o arquivo ${i + 1} para WebP.`);
        continue;
      }
    }
    const sha256 = crypto.createHash("sha256").update(webpBytes).digest("hex");
    prepared.push({ position: i + 1, sha256, bytes: webpBytes, sizeBytes: webpBytes.length });
  }

  if (errors.length) throw new IllustratedValidationError(errors);

  fs.mkdirSync(mediaDir, { recursive: true });
  for (const item of prepared) {
    const target = path.join(mediaDir, `${item.sha256}.webp`);
    if (!fs.existsSync(target)) {
      const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, item.bytes);
      fs.renameSync(tmp, target);
    }
  }

  const oldHashes = db.prepare("SELECT DISTINCT sha256 FROM song_illustrated_slides WHERE song_id = ?")
    .all(song.id)
    .map((r) => r.sha256);

  const version = transaction(db, () => {
    db.prepare("DELETE FROM song_illustrated_slides WHERE song_id = ?").run(song.id);
    const insert = db.prepare(
      "INSERT INTO song_illustrated_slides(song_id, position, sha256, size_bytes, width, height) VALUES(?, ?, ?, ?, 1920, 1080)",
    );
    for (const item of prepared) {
      insert.run(song.id, item.position, item.sha256, item.sizeBytes);
    }
    return bumpVersion(db).version;
  });

  cleanupOrphanMedia(db, mediaDir, oldHashes);
  return { song: getSongWithIllustratedSlides(db, songNumber), version };
}

export function deleteSongIllustratedSlides(db, mediaDir, songNumber) {
  ensureIllustratedTable(db);
  const song = db.prepare("SELECT id, number, title FROM songs WHERE number = ?").get(songNumber);
  if (!song) throw new IllustratedNotFoundError("Louvor não encontrado.");

  const oldHashes = db.prepare("SELECT DISTINCT sha256 FROM song_illustrated_slides WHERE song_id = ?")
    .all(song.id)
    .map((r) => r.sha256);
  if (oldHashes.length === 0) throw new IllustratedNotFoundError("Este louvor não possui slides ilustrados.");

  const version = transaction(db, () => {
    db.prepare("DELETE FROM song_illustrated_slides WHERE song_id = ?").run(song.id);
    return bumpVersion(db).version;
  });

  cleanupOrphanMedia(db, mediaDir, oldHashes);
  return { deletedSongNumber: songNumber, version };
}
