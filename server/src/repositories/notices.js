import crypto from "node:crypto";
import { bumpVersion, transaction } from "../db.js";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set(["image/png", "image/jpeg"]);

export class NoticeValidationError extends Error {
  constructor(messages) {
    super(messages.join("; "));
    this.messages = messages;
  }
}

export class NoticeNotFoundError extends Error {
  constructor(message = "Aviso não encontrado") {
    super(message);
  }
}

export function ensureNoticesTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS standby_notices (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('image', 'text')),
      content_text TEXT,
      mime_type TEXT,
      image_data BLOB,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_standby_notices_order ON standby_notices(sort_order, title);
  `);
  const hasMigration2 = db.prepare("SELECT 1 FROM schema_migrations WHERE version = 2").get();
  if (!hasMigration2) {
    db.prepare(
      "INSERT OR IGNORE INTO schema_migrations(version, applied_at, description) VALUES(2, ?, ?)",
    ).run(new Date().toISOString(), "Add standby_notices table for fixed standby notices");
  }
}

export function detectImageMime(bytes) {
  if (!bytes || bytes.length < 8) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

export function listNotices(db) {
  ensureNoticesTable(db);
  return db.prepare(`
    SELECT id, title, kind, content_text, mime_type, length(image_data) AS image_bytes, sort_order, created_at, updated_at
    FROM standby_notices
    ORDER BY sort_order ASC, title ASC
  `).all();
}

export function getNotice(db, id) {
  ensureNoticesTable(db);
  return db.prepare(`
    SELECT id, title, kind, content_text, mime_type, image_data, sort_order, created_at, updated_at
    FROM standby_notices
    WHERE id = ?
  `).get(id) ?? null;
}

export function createNotice(db, input) {
  ensureNoticesTable(db);
  const errors = [];
  const title = String(input?.title ?? "").trim().replace(/\s+/g, " ");
  const kind = String(input?.kind ?? "").trim().toLowerCase();
  if (!title) errors.push("Informe o título do aviso.");
  if (title.length > 120) errors.push("O título deve ter no máximo 120 caracteres.");
  if (kind !== "text" && kind !== "image") errors.push("Tipo de aviso inválido. Use texto ou imagem (PNG/JPG).");

  let contentText = null;
  let mimeType = null;
  let imageData = null;

  if (kind === "text") {
    contentText = String(input?.contentText ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    if (!contentText) errors.push("Informe o texto do aviso.");
    if (contentText.length > 2000) errors.push("O texto do aviso deve ter no máximo 2000 caracteres.");
  } else if (kind === "image") {
    const raw = input?.imageData;
    const bytes = raw instanceof Uint8Array ? raw : Buffer.isBuffer(raw) ? raw : null;
    if (!bytes || bytes.length < 8) {
      errors.push("Envie um arquivo de imagem PNG ou JPG.");
    } else if (bytes.length > MAX_IMAGE_BYTES) {
      errors.push("A imagem deve ter no máximo 5 MB.");
    } else {
      const detected = detectImageMime(bytes);
      if (!detected || !ALLOWED_IMAGE_MIME.has(detected)) {
        errors.push("Formato de imagem inválido. Envie apenas PNG ou JPG.");
      } else {
        mimeType = detected;
        imageData = Buffer.from(bytes);
      }
    }
  }

  if (errors.length) throw new NoticeValidationError(errors);

  const id = String(input?.id ?? "").trim() || `notice-${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  return transaction(db, () => {
    const maxOrder = db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM standby_notices").get();
    const sortOrder = Number.isInteger(input?.sortOrder) ? input.sortOrder : Number(maxOrder?.max_order ?? 0) + 10;
    db.prepare(`
      INSERT INTO standby_notices(id, title, kind, content_text, mime_type, image_data, sort_order, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, kind, contentText, mimeType, imageData, sortOrder, now, now);
    const { version } = bumpVersion(db);
    return { notice: getNotice(db, id), version };
  });
}

export function deleteNotice(db, id) {
  ensureNoticesTable(db);
  return transaction(db, () => {
    const existing = db.prepare("SELECT id FROM standby_notices WHERE id = ?").get(id);
    if (!existing) throw new NoticeNotFoundError();
    db.prepare("DELETE FROM standby_notices WHERE id = ?").run(id);
    const { version } = bumpVersion(db);
    return { deletedId: id, version };
  });
}
