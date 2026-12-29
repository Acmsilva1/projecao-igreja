import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, screen, session } from "electron";
import Database from "better-sqlite3";
import path from "node:path";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { resolveServerUrl, SYNC_INTERVAL_MS, UPDATE_CHECK_INTERVAL_MS } from "./config";
import { readDataVersion, SyncClient, syncStateFile, type SyncStatus } from "./sync";
import { downloadAppUpdate, installDownloadedAppUpdate, startAutoUpdate, type AppUpdateState } from "./updater";
import { searchSongs } from "./songSearch";
import {
  addPersonalPlaylistRecords,
  emptyPersonalPlaylist,
  movePersonalPlaylistRecord,
  readPersonalPlaylistFile,
  rememberPersonalPlaylistSlide,
  removePersonalPlaylistRecord,
  selectPersonalPlaylistRecord,
  toPersonalPlaylistView,
  writePersonalPlaylistFile,
  type PersonalPlaylistRecord,
  type PersonalPlaylistStore,
} from "./personalPlaylist";
import {
  parseBiblePlaylist,
  parseSongPlaylist,
  readBiblePlaylistFile,
  readSongPlaylistFile,
  reconcileSongPlaylist,
  writeJsonFileAtomic,
  type SavedSongItem,
} from "./savedPlaylists";
import {
  ensureIllustratedTableLocal,
  ensureSongIllustratedCached,
  getIllustratedCacheStats,
  isCachedHash,
  syncIllustratedCache,
  type IllustratedCacheStatus,
} from "./illustratedCache";

protocol.registerSchemesAsPrivileged([
  {
    scheme: "projecao-media",
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

type SlideBackgroundSource = "blue-night" | "blue-ocean";
type StandbyMode = "wallpaper" | "notice";
type ProjectionFont = "Segoe UI" | "Arial" | "Verdana" | "Trebuchet MS" | "Georgia";
type ProjectionTransition = "push" | "fade" | "zoom" | "wipe" | "none";
type BibleFontSize = "compact" | "medium" | "balanced" | "large" | "xlarge";
type SongFontSize = "compact" | "medium" | "balanced" | "large" | "xlarge";
type PersonalPresentationFormat = "pdf" | "pptx";
type StandbyNoticeFormat = "pdf" | "pptx" | "image" | "text";
type StandbyNoticeSource = "db" | "local";
type StandbyNoticeItem = {
  id: string;
  title: string;
  kind: "image" | "text";
  contentText: string | null;
  imageDataUrl: string | null;
  sortOrder: number;
};
type SelectedPersonalPresentation = { id: string; name: string; format: PersonalPresentationFormat; path: string };

type ProjectionState = {
  mode: "STANDBY" | "CONTENT";
  contentType: "song" | "bible" | "personal" | null;
  text: string;
  songId: string | null;
  songNumber: number | null;
  songTitle: string | null;
  songMode: "text" | "illustrated";
  illustratedImageUrl: string | null;
  slidePosition: number | null;
  slideCount: number | null;
  bibleBookId: string | null;
  bibleChapter: number | null;
  bibleStartVerse: number | null;
  bibleEndVerse: number | null;
  bibleVerseNumbers: number[];
  personalPresentationId: string | null;
  personalPresentationName: string | null;
  personalPresentationFormat: PersonalPresentationFormat | null;
  backgroundDataUrl: string | null;
  backgroundSource: "windows" | "custom" | null;
  slideBackgroundDataUrl: string | null;
  slideBackgroundSource: SlideBackgroundSource;
  projectionTemplate: "classic" | "red-title-strip";
  bibleTheme: "blue" | "icm-red";
  standbyMode: StandbyMode;
  standbyNoticeId: string | null;
  standbyNoticeName: string | null;
  standbyNoticeFormat: StandbyNoticeFormat | null;
  standbyNoticeSource: StandbyNoticeSource | null;
  standbyNoticeImageDataUrl: string | null;
  standbyNoticeText: string | null;
  standbyNoticePosition: number;
  standbyNoticeSlideCount: number;
  projectionFont: ProjectionFont;
  projectionTransition: ProjectionTransition;
  bibleFontSize: BibleFontSize;
  songFontSize: SongFontSize;
  songBackgroundDataUrl: string | null;
  brandWatermarkDataUrl: string | null;
};

let operatorWindow: BrowserWindow | null = null;
let projectionWindow: BrowserWindow | null = null;
let closeConfirmationOpen = false;
let allowOperatorClose = false;
let database: Database.Database | null = null;
let syncClient: SyncClient | null = null;
let appUpdateState: AppUpdateState = "idle";
let appUpdateProgress: number | null = null;
let selectedPersonalPresentation: SelectedPersonalPresentation | null = null;
let personalPlaylist: PersonalPlaylistStore = emptyPersonalPlaylist();
let personalPlaylistLoaded = false;
let illustratedSyncRunning: Promise<IllustratedCacheStatus> | null = null;
let lastIllustratedStatus: IllustratedCacheStatus | null = null;
let projectionState: ProjectionState = {
  mode: "STANDBY", contentType: null, text: "", songId: null, songNumber: null,
  songTitle: null, songMode: "text", illustratedImageUrl: null, slidePosition: null, slideCount: null,
  bibleBookId: null, bibleChapter: null, bibleStartVerse: null, bibleEndVerse: null, bibleVerseNumbers: [],
  personalPresentationId: null, personalPresentationName: null, personalPresentationFormat: null,
  backgroundDataUrl: null, backgroundSource: null, slideBackgroundDataUrl: null, slideBackgroundSource: "blue-night", projectionTemplate: "red-title-strip", bibleTheme: "icm-red", standbyMode: "wallpaper", standbyNoticeId: null, standbyNoticeName: null, standbyNoticeFormat: null, standbyNoticeSource: null, standbyNoticeImageDataUrl: null, standbyNoticeText: null, standbyNoticePosition: 1, standbyNoticeSlideCount: 1, projectionFont: "Segoe UI", projectionTransition: "push", bibleFontSize: "balanced", songFontSize: "balanced",
  songBackgroundDataUrl: null, brandWatermarkDataUrl: null,
};
const devServerUrl = process.env.VITE_DEV_SERVER_URL;

function seedDatabasePath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "data", "projecao.sqlite")
    : path.join(app.getAppPath(), "data", "projecao.sqlite");
}

function applicationIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "app-icon.png")
    : path.join(app.getAppPath(), "build", "icon.png");
}

function readSongBackgroundDataUrl() {
  const backgroundPath = app.isPackaged
    ? path.join(process.resourcesPath, "data", "projection-background.png")
    : path.join(app.getAppPath(), "data", "projection-background.png");
  return readImageDataUrl(backgroundPath);
}

function readBrandWatermarkDataUrl() {
  const logoPath = app.isPackaged
    ? path.join(process.resourcesPath, "data", "icm-logo-white.svg")
    : path.join(app.getAppPath(), "data", "icm-logo-white.svg");
  return readImageDataUrl(logoPath);
}

function personalPlaylistFile() {
  return path.join(app.getPath("userData"), "personal-playlist.json");
}

function loadPersonalPlaylist() {
  if (personalPlaylistLoaded) return;
  personalPlaylistLoaded = true;
  personalPlaylist = readPersonalPlaylistFile(personalPlaylistFile());
  syncSelectedPersonalPresentation();
}

function savePersonalPlaylist() {
  try {
    fs.mkdirSync(app.getPath("userData"), { recursive: true });
    writePersonalPlaylistFile(personalPlaylistFile(), personalPlaylist);
  } catch {
    // A lista continua valendo nesta sessão mesmo se o disco recusar a gravação.
  }
}

function syncSelectedPersonalPresentation() {
  const selected = personalPlaylist.items.find((item) => item.id === personalPlaylist.selectedId) ?? null;
  selectedPersonalPresentation = selected
    ? { id: selected.id, name: selected.name, format: selected.format, path: selected.path }
    : null;
}

function personalPlaylistFileAvailable(record: PersonalPlaylistRecord) {
  try {
    const details = fs.statSync(record.path);
    return details.isFile() && details.size >= 8 && details.size <= 120 * 1024 * 1024;
  } catch {
    return false;
  }
}

function personalPlaylistView() {
  loadPersonalPlaylist();
  return toPersonalPlaylistView(personalPlaylist, personalPlaylistFileAvailable);
}

function rememberLivePersonalSlide() {
  if (projectionState.contentType !== "personal" || !projectionState.personalPresentationId) return;
  if (!projectionState.slidePosition || !projectionState.slideCount) return;
  loadPersonalPlaylist();
  const next = rememberPersonalPlaylistSlide(
    personalPlaylist,
    projectionState.personalPresentationId,
    projectionState.slidePosition,
    projectionState.slideCount,
  );
  if (next === personalPlaylist) return;
  personalPlaylist = next;
  savePersonalPlaylist();
}

async function inspectPersonalPresentationFile(filePath: string): Promise<{ name: string; format: PersonalPresentationFormat; path: string } | null> {
  const resolved = path.resolve(filePath);
  const extension = path.extname(resolved).toLocaleLowerCase("en-US");
  if (extension !== ".pdf" && extension !== ".pptx") return null;
  try {
    const details = await fs.promises.stat(resolved);
    if (!details.isFile() || details.size < 8 || details.size > 120 * 1024 * 1024) return null;
    const fileHandle = await fs.promises.open(resolved, "r");
    const signature = Buffer.alloc(1024);
    let signatureLength: number;
    try {
      ({ bytesRead: signatureLength } = await fileHandle.read(signature, 0, signature.length, 0));
    } finally {
      await fileHandle.close();
    }
    const header = signature.subarray(0, signatureLength);
    const isPdf = extension === ".pdf" && header.includes(Buffer.from("%PDF-"));
    const isPptx = extension === ".pptx" && header[0] === 0x50 && header[1] === 0x4b;
    if (!isPdf && !isPptx) return null;
    return { name: path.basename(resolved), format: extension === ".pdf" ? "pdf" : "pptx", path: resolved };
  } catch {
    return null;
  }
}

function userDatabasePath() {
  return path.join(app.getPath("userData"), "projecao.sqlite");
}

function illustratedCacheDir() {
  return path.join(app.getPath("userData"), "illustrated-cache");
}

function illustratedMediaUrl(sha256: string) {
  return `projecao-media://illustrated/${sha256}.webp`;
}

function currentIllustratedStatus(): IllustratedCacheStatus {
  if (lastIllustratedStatus && lastIllustratedStatus.running) return lastIllustratedStatus;
  if (!database) {
    return lastIllustratedStatus ?? {
      running: false, totalFiles: 0, cachedFiles: 0, missingFiles: 0,
      totalBytes: 0, missingBytes: 0, downloadedInRun: 0, failedInRun: 0,
    };
  }
  const stats = getIllustratedCacheStats(database, illustratedCacheDir());
  lastIllustratedStatus = stats;
  return stats;
}

function startIllustratedCacheSync(): Promise<IllustratedCacheStatus> {
  if (illustratedSyncRunning) return illustratedSyncRunning;
  const serverUrl = resolveServerUrl(app.getPath("userData"));
  illustratedSyncRunning = syncIllustratedCache({
    getDb: () => database,
    cacheDir: illustratedCacheDir(),
    serverUrl,
    concurrency: 4,
    onProgress: (status) => {
      lastIllustratedStatus = status;
      sendToOperator("illustrated:status", status);
    },
  }).finally(() => {
    illustratedSyncRunning = null;
  });
  return illustratedSyncRunning;
}

function openDatabaseConnection() {
  database = new Database(userDatabasePath());
  database.pragma("foreign_keys = ON");
  ensureIllustratedTableLocal(database);
  return database;
}

function openUserDatabase() {
  const userDataPath = app.getPath("userData");
  fs.mkdirSync(userDataPath, { recursive: true });
  const userDbPath = userDatabasePath();
  if (!fs.existsSync(userDbPath)) {
    fs.rmSync(syncStateFile(userDataPath), { force: true });
    fs.copyFileSync(seedDatabasePath(), userDbPath);
  }
  openDatabaseConnection();
  return database;
}

function isOperator(sender: Electron.WebContents) {
  return operatorWindow !== null && sender === operatorWindow.webContents;
}

function assertOperator(event: Electron.IpcMainInvokeEvent) {
  if (!isOperator(event.sender)) throw new Error("Origem IPC não autorizada");
}

function isProjection(sender: Electron.WebContents) {
  return projectionWindow !== null && sender === projectionWindow.webContents;
}

function assertOperatorOrProjection(event: Electron.IpcMainInvokeEvent) {
  if (!isOperator(event.sender) && !isProjection(event.sender)) {
    throw new Error("Origem IPC não autorizada");
  }
}

function readSlideBackgroundSource(): SlideBackgroundSource {
  if (!database) return "blue-night";
  const setting = database.prepare(
    "SELECT value_json FROM settings WHERE key='projection_background_source'",
  ).get() as { value_json: string } | undefined;
  if (setting) {
    let source: unknown = null;
    try { source = JSON.parse(setting.value_json) as unknown; } catch {}
    if (source === "blue-night" || source === "blue-ocean") return source;
  }
  writeSetting("projection_background_source", "blue-night");
  return "blue-night";
}

function readSetting(key: string): unknown {
  if (!database) return null;
  const setting = database.prepare("SELECT value_json FROM settings WHERE key=?").get(key) as { value_json: string } | undefined;
  if (!setting) return null;
  try { return JSON.parse(setting.value_json) as unknown; } catch { return null; }
}

function writeSetting(key: string, value: unknown) {
  if (!database) throw new Error("Banco local indisponível");
  database.prepare(`INSERT INTO settings(key,value_json) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json`).run(key, JSON.stringify(value));
}

function readBibleTheme(): ProjectionState["bibleTheme"] {
  return readSetting("bible_theme") === "blue" ? "blue" : "icm-red";
}

function readProjectionTemplate(): ProjectionState["projectionTemplate"] {
  return "red-title-strip";
}

function readStandbyMode(): StandbyMode {
  return readSetting("standby_mode") === "notice" ? "notice" : "wallpaper";
}

function hasStandbyNoticesTable() {
  if (!database) return false;
  const row = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='standby_notices'").get();
  return Boolean(row);
}

function listStandbyNotices(): StandbyNoticeItem[] {
  if (!database || !hasStandbyNoticesTable()) return [];
  const rows = database.prepare(`
    SELECT id, title, kind, content_text, mime_type, image_data, sort_order
    FROM standby_notices
    ORDER BY sort_order ASC, title ASC
  `).all() as Array<{
    id: string;
    title: string;
    kind: string;
    content_text: string | null;
    mime_type: string | null;
    image_data: Buffer | Uint8Array | null;
    sort_order: number;
  }>;
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    kind: row.kind === "image" ? "image" : "text",
    contentText: row.content_text ?? null,
    imageDataUrl: row.kind === "image" && row.image_data
      ? `data:${row.mime_type || "image/jpeg"};base64,${Buffer.from(row.image_data).toString("base64")}`
      : null,
    sortOrder: Number(row.sort_order ?? 0),
  }));
}

function readDbStandbyNotice(id: string): StandbyNoticeItem | null {
  if (!database || !hasStandbyNoticesTable()) return null;
  const row = database.prepare(`
    SELECT id, title, kind, content_text, mime_type, image_data, sort_order
    FROM standby_notices
    WHERE id = ?
  `).get(id) as {
    id: string;
    title: string;
    kind: string;
    content_text: string | null;
    mime_type: string | null;
    image_data: Buffer | Uint8Array | null;
    sort_order: number;
  } | undefined;
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    kind: row.kind === "image" ? "image" : "text",
    contentText: row.content_text ?? null,
    imageDataUrl: row.kind === "image" && row.image_data
      ? `data:${row.mime_type || "image/jpeg"};base64,${Buffer.from(row.image_data).toString("base64")}`
      : null,
    sortOrder: Number(row.sort_order ?? 0),
  };
}

function readStandbyNotice(): {
  source: StandbyNoticeSource;
  id: string;
  name: string;
  format: StandbyNoticeFormat;
  path?: string;
  imageDataUrl?: string | null;
  text?: string | null;
  slidePosition: number;
  slideCount: number;
} | null {
  const saved = readSetting("standby_notice") as {
    source?: unknown;
    id?: unknown;
    name?: unknown;
    format?: unknown;
    filename?: unknown;
    mimeType?: unknown;
    slidePosition?: unknown;
    slideCount?: unknown;
  } | null;
  if (!saved || typeof saved.id !== "string") return null;

  if (saved.source === "db") {
    const dbNotice = readDbStandbyNotice(saved.id);
    if (!dbNotice) return null;
    return {
      source: "db",
      id: dbNotice.id,
      name: dbNotice.title,
      format: dbNotice.kind,
      imageDataUrl: dbNotice.imageDataUrl,
      text: dbNotice.contentText,
      slidePosition: 1,
      slideCount: 1,
    };
  }

  if (typeof saved.filename !== "string" || typeof saved.name !== "string") return null;
  if (saved.format !== "pdf" && saved.format !== "pptx" && saved.format !== "image") return null;
  const standbyDir = path.resolve(app.getPath("userData"), "standby");
  const storedPath = path.resolve(standbyDir, path.basename(saved.filename));
  if (!storedPath.startsWith(`${standbyDir}${path.sep}`) || !fs.existsSync(storedPath)) return null;

  if (saved.format === "image") {
    const ext = path.extname(storedPath).toLowerCase();
    const mimeType = typeof saved.mimeType === "string" ? saved.mimeType : (ext === ".png" ? "image/png" : "image/jpeg");
    const imageDataUrl = `data:${mimeType};base64,${fs.readFileSync(storedPath).toString("base64")}`;
    return {
      source: "local",
      id: saved.id,
      name: saved.name,
      format: "image",
      path: storedPath,
      imageDataUrl,
      text: null,
      slidePosition: 1,
      slideCount: 1,
    };
  }

  return {
    source: "local",
    id: saved.id,
    name: saved.name,
    format: saved.format as PersonalPresentationFormat,
    path: storedPath,
    imageDataUrl: null,
    text: null,
    slidePosition: typeof saved.slidePosition === "number" ? Math.max(1, saved.slidePosition) : 1,
    slideCount: typeof saved.slideCount === "number" ? Math.max(1, saved.slideCount) : 1,
  };
}

function applyStandbyNoticeToState(mode?: StandbyMode) {
  const notice = readStandbyNotice();
  const effectiveMode: StandbyMode = (mode ?? readStandbyMode()) === "notice" && notice ? "notice" : "wallpaper";
  projectionState = {
    ...projectionState,
    standbyMode: effectiveMode,
    standbyNoticeId: notice?.id ?? null,
    standbyNoticeName: notice?.name ?? null,
    standbyNoticeFormat: notice?.format ?? null,
    standbyNoticeSource: notice?.source ?? null,
    standbyNoticeImageDataUrl: notice?.imageDataUrl ?? null,
    standbyNoticeText: notice?.text ?? null,
    standbyNoticePosition: notice?.slidePosition ?? 1,
    standbyNoticeSlideCount: notice?.slideCount ?? 1,
  };
}

function readProjectionFont(): ProjectionFont {
  if (!database) return "Segoe UI";
  const setting = database.prepare(
    "SELECT value_json FROM settings WHERE key='projection_font'",
  ).get() as { value_json: string } | undefined;
  if (!setting) return "Segoe UI";
  try {
    const font = JSON.parse(setting.value_json) as unknown;
    if (font === "Segoe UI" || font === "Arial" || font === "Verdana" || font === "Trebuchet MS" || font === "Georgia") return font;
  } catch {
    return "Segoe UI";
  }
  return "Segoe UI";
}

function readProjectionTransition(): ProjectionTransition {
  const transition = readSetting("projection_transition");
  if (transition === "push" || transition === "fade" || transition === "zoom" || transition === "wipe" || transition === "none") return transition;
  return "push";
}

function readBibleFontSize(): BibleFontSize {
  const size = readSetting("bible_font_size");
  if (size === "compact" || size === "medium" || size === "balanced" || size === "large" || size === "xlarge") return size;
  return "balanced";
}

function readSongFontSize(): SongFontSize {
  const size = readSetting("song_font_size");
  if (size === "compact" || size === "medium" || size === "balanced" || size === "large" || size === "xlarge") return size;
  return "balanced";
}

function resolveSlideBackground(source: SlideBackgroundSource) {
  return null;
}

function readImageDataUrl(imagePath: string) {
  try {
    if (!fs.existsSync(imagePath)) return null;
    const stat = fs.statSync(imagePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 40 * 1024 * 1024) return null;
    const image = fs.readFileSync(imagePath);
    const extension = path.extname(imagePath).toLowerCase();
    const mimeByExtension: Record<string, string> = {
      ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
      ".webp": "image/webp", ".bmp": "image/bmp", ".gif": "image/gif",
      ".svg": "image/svg+xml",
    };
    const mime = image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      ? "image/png"
      : image[0] === 0xff && image[1] === 0xd8
        ? "image/jpeg"
        : image.toString("ascii", 0, 4) === "RIFF" && image.toString("ascii", 8, 12) === "WEBP"
          ? "image/webp"
          : image.toString("ascii", 0, 2) === "BM"
            ? "image/bmp"
            : mimeByExtension[extension];
    if (!mime) return null;
    return `data:${mime};base64,${image.toString("base64")}`;
  } catch {
    return null;
  }
}

function readWindowsWallpaperDataUrl(): Promise<string | null> {
  if (process.platform !== "win32") return Promise.resolve(null);
  const cachedWallpaperPath = path.join(
    app.getPath("appData"), "Microsoft", "Windows", "Themes", "TranscodedWallpaper",
  );
  const cachedWallpaper = readImageDataUrl(cachedWallpaperPath);
  if (cachedWallpaper) return Promise.resolve(cachedWallpaper);

  const powershellScript = "$ErrorActionPreference='SilentlyContinue'; $p=(Get-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name WallPaper).WallPaper; if ($p) { [Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p))) }";
  return new Promise((resolve) => {
    const fallback = () => resolve(
      readImageDataUrl(cachedWallpaperPath)
      ?? readImageDataUrl(path.join(process.env.WINDIR ?? "C:\\Windows", "Web", "Wallpaper", "Windows", "img0.jpg")),
    );
    try {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", powershellScript],
        { encoding: "utf8", windowsHide: true, timeout: 4000, maxBuffer: 1024 * 1024 },
        (error, stdout) => {
          let candidate = "";
          if (!error && stdout.trim()) {
            try {
              candidate = Buffer.from(stdout.trim(), "base64").toString("utf8");
            } catch {
              candidate = "";
            }
          }
          candidate = candidate.replace(/%([^%]+)%/g, (match, name: string) => process.env[name] ?? match);
          const wallpaper = candidate ? readImageDataUrl(candidate) : null;
          if (wallpaper) resolve(wallpaper);
          else fallback();
        },
      );
    } catch {
      fallback();
    }
  });
}

function returnToStandby() {
  rememberLivePersonalSlide();
  projectionState = {
    ...projectionState,
    mode: "STANDBY",
    contentType: null,
    text: "",
    songId: null,
    songNumber: null,
    songTitle: null,
    songMode: "text",
    illustratedImageUrl: null,
    slidePosition: null,
    slideCount: null,
    bibleBookId: null,
    bibleChapter: null,
    bibleStartVerse: null,
    bibleEndVerse: null,
    bibleVerseNumbers: [],
    personalPresentationId: null,
    personalPresentationName: null,
    personalPresentationFormat: null,
  };
  broadcastProjection();
  syncClient?.applyPendingIfSafe();
}

function projectSongSlide(songId: string, slidePosition: number, requestedMode?: "text" | "illustrated") {
  if (!database) throw new Error("Banco local indisponível");
  if (requestedMode === "illustrated") {
    const illSlide = database.prepare(
      `SELECT s.id AS song_id, s.number, s.title, sis.position, sis.sha256,
         (SELECT count(*) FROM song_illustrated_slides all_s WHERE all_s.song_id=s.id) AS slide_count
       FROM songs s JOIN song_illustrated_slides sis ON sis.song_id=s.id
       WHERE s.id=? AND sis.position=?`,
    ).get(songId, slidePosition) as {
      song_id: string; number: number; title: string; position: number; sha256: string; slide_count: number;
    } | undefined;
    if (illSlide && isCachedHash(illustratedCacheDir(), illSlide.sha256)) {
      projectionState = {
        ...projectionState,
        mode: "CONTENT",
        contentType: "song",
        text: "",
        songId: illSlide.song_id,
        songNumber: /^CIAS\s*-\s*/i.test(illSlide.title) ? null : illSlide.number,
        songTitle: illSlide.title,
        songMode: "illustrated",
        illustratedImageUrl: illustratedMediaUrl(illSlide.sha256),
        slidePosition: illSlide.position,
        slideCount: illSlide.slide_count,
        bibleBookId: null,
        bibleChapter: null,
        bibleStartVerse: null,
        bibleEndVerse: null,
        bibleVerseNumbers: [],
        personalPresentationId: null,
        personalPresentationName: null,
        personalPresentationFormat: null,
      };
      broadcastProjection();
      return projectionState;
    }
  }
  const slide = database.prepare(
    `SELECT s.id AS song_id,s.number,s.title,ss.position,ss.text,
       (SELECT count(*) FROM song_slides all_slides WHERE all_slides.song_id=s.id) AS slide_count
     FROM songs s JOIN song_slides ss ON ss.song_id=s.id
     WHERE s.id=? AND ss.position=?`,
  ).get(songId, slidePosition) as {
    song_id: string; number: number; title: string; position: number; text: string; slide_count: number;
  } | undefined;
  if (!slide) throw new Error("Estrofe não encontrada na base local");
  projectionState = {
    ...projectionState,
    mode: "CONTENT",
    contentType: "song",
    text: slide.text,
    songId: slide.song_id,
    songNumber: /^CIAS\s*-\s*/i.test(slide.title) ? null : slide.number,
    songTitle: slide.title,
    songMode: "text",
    illustratedImageUrl: null,
    slidePosition: slide.position,
    slideCount: slide.slide_count,
    bibleBookId: null,
    bibleChapter: null,
    bibleStartVerse: null,
    bibleEndVerse: null,
    bibleVerseNumbers: [],
    personalPresentationId: null,
    personalPresentationName: null,
    personalPresentationFormat: null,
  };
  broadcastProjection();
  return projectionState;
}

function navigateLiveSlide(direction: -1 | 1) {
  if (projectionState.contentType === "personal" && projectionState.slidePosition && projectionState.slideCount) {
    const nextPosition = Math.max(1, Math.min(projectionState.slideCount, projectionState.slidePosition + direction));
    if (nextPosition === projectionState.slidePosition) return projectionState;
    projectionState = { ...projectionState, slidePosition: nextPosition };
    broadcastProjection();
    return projectionState;
  }
  if (projectionState.contentType === "bible" && projectionState.bibleBookId && projectionState.bibleChapter && projectionState.bibleVerseNumbers.length) {
    const count = database?.prepare(
      "SELECT count(*) AS count FROM bible_verses WHERE book_id=? AND chapter=?",
    ).get(projectionState.bibleBookId, projectionState.bibleChapter) as { count: number } | undefined;
    if (!count?.count) return projectionState;
    const current = projectionState.bibleVerseNumbers;
    const offset = Math.min(
      Math.max(direction, 1 - Math.min(...current)),
      count.count - Math.max(...current),
    );
    if (offset === 0) return projectionState;
    return projectBibleVerses(projectionState.bibleBookId, projectionState.bibleChapter, current.map((verse) => verse + offset));
  }
  if (!projectionState.songId || !projectionState.slidePosition || !projectionState.slideCount) {
    return projectionState;
  }
  const nextPosition = Math.max(1, Math.min(
    projectionState.slideCount,
    projectionState.slidePosition + direction,
  ));
  if (nextPosition === projectionState.slidePosition) return projectionState;
  return projectSongSlide(projectionState.songId, nextPosition, projectionState.songMode);
}

function projectBibleVerses(bookId: string, chapter: number, requestedVerses: number[]) {
  if (!database) throw new Error("Banco local indisponível");
  const book = database.prepare("SELECT id,name FROM bible_books WHERE id=?").get(bookId) as { id: string; name: string } | undefined;
  if (!book) throw new Error("Livro bíblico não encontrado");
  const verseNumbers = [...new Set(requestedVerses)].sort((left, right) => left - right);
  if (!verseNumbers.length || verseNumbers.length > 3 || verseNumbers.some((verse) => !Number.isInteger(verse) || verse < 1)) {
    throw new Error("Selecione de 1 a 3 versículos válidos");
  }
  const placeholders = verseNumbers.map(() => "?").join(",");
  const verses = database.prepare(
    `SELECT verse,text FROM bible_verses WHERE book_id=? AND chapter=? AND verse IN (${placeholders}) ORDER BY verse`,
  ).all(bookId, chapter, ...verseNumbers) as Array<{ verse: number; text: string }>;
  if (verses.length !== verseNumbers.length) throw new Error("Versículo não encontrado na base local");
  const startVerse = verseNumbers[0];
  const endVerse = verseNumbers[verseNumbers.length - 1];
  const contiguous = verseNumbers.length > 1 && verseNumbers.every((verse, index) => index === 0 || verse === verseNumbers[index - 1] + 1);
  const verseReference = verseNumbers.length === 1
    ? String(startVerse)
    : contiguous ? `${startVerse}-${endVerse}` : verseNumbers.join(",");
  projectionState = {
    ...projectionState,
    mode: "CONTENT",
    contentType: "bible",
    text: verses.map((verse) => `${verse.verse}. ${verse.text}`).join("\n"),
    songId: null,
    songNumber: null,
    songTitle: `${book.name} ${chapter}:${verseReference}`,
    songMode: "text",
    illustratedImageUrl: null,
    slidePosition: startVerse,
    slideCount: verses.length,
    bibleBookId: bookId,
    bibleChapter: chapter,
    bibleStartVerse: startVerse,
    bibleEndVerse: endVerse,
    bibleVerseNumbers: verseNumbers,
    personalPresentationId: null,
    personalPresentationName: null,
    personalPresentationFormat: null,
  };
  broadcastProjection();
  return projectionState;
}

function registerEscapeShortcut(window: BrowserWindow) {
  window.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.key === "Escape") {
      event.preventDefault();
      returnToStandby();
    }
  });
}


function broadcastProjection() {
  sendToWindow(projectionWindow, "projection:state", projectionState);
  sendToWindow(operatorWindow, "projection:state", projectionState);
}

function sendToWindow(window: BrowserWindow | null, channel: string, payload?: unknown) {
  if (!window || window.isDestroyed()) return;
  const contents = window.webContents;
  if (contents.isDestroyed() || contents.isCrashed() || contents.isLoadingMainFrame()) return;
  try {
    contents.send(channel, payload);
  } catch (error) {
    if (!window.isDestroyed() && !contents.isDestroyed() && !contents.isCrashed() && !contents.isLoadingMainFrame()) {
      console.error(`Não foi possível enviar o evento ${channel} para a janela.`, error);
    }
  }
}

function sendToOperator(channel: string, payload?: unknown) {
  sendToWindow(operatorWindow, channel, payload);
}

function currentSyncStatus(): SyncStatus & { appUpdate: AppUpdateState; appUpdateProgress: number | null } {
  const status = syncClient?.getStatus() ?? { state: "offline" as const, lastSyncAt: null, dataVersion: 0, availableVersion: null, serverUrl: "", phase: null, progressPercent: null };
  return { ...status, appUpdate: appUpdateState, appUpdateProgress };
}

function startSync() {
  if (!database) return;
  const userDataPath = app.getPath("userData");
  const serverUrl = resolveServerUrl(userDataPath);
  syncClient = new SyncClient({
    serverUrl,
    seedDbPath: seedDatabasePath(),
    dbPath: userDatabasePath(),
    stateFile: syncStateFile(userDataPath),
    openDatabase: (file) => new Database(file),
    canApply: () => projectionState.mode === "STANDBY",
    closeDatabase: () => {
      database?.close();
      database = null;
    },
    reopenDatabase: () => {
      openDatabaseConnection();
    },
    onStatus: () => sendToOperator("sync:status", currentSyncStatus()),
    onDataReplaced: () => {
      applyStandbyNoticeToState();
      broadcastProjection();
      sendToOperator("sync:dataChanged");
      sendToOperator("illustrated:status", currentIllustratedStatus());
      void startIllustratedCacheSync();
    },
  }, readDataVersion(database));
  syncClient.start(SYNC_INTERVAL_MS);
  startAutoUpdate(serverUrl, UPDATE_CHECK_INTERVAL_MS, (state, progress) => {
    appUpdateState = state;
    appUpdateProgress = progress;
    sendToOperator("sync:status", currentSyncStatus());
  });
}

async function loadWindow(window: BrowserWindow, route: string) {
  if (devServerUrl) {
    await window.loadURL(`${devServerUrl}/?view=${route}`);
    return;
  }
  await window.loadFile(path.join(app.getAppPath(), "dist", "index.html"), {
    query: { view: route },
  });
}

function reportWindowLoadError(error: unknown) {
  const detail = error instanceof Error ? error.message : String(error);
  console.error("Falha ao carregar a interface do app:", detail);
}

function createOperatorWindow() {
  allowOperatorClose = false;
  operatorWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1120,
    minHeight: 640,
    title: "Projeção Igreja",
    icon: applicationIconPath(),
    backgroundColor: "#10131b",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  operatorWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  registerEscapeShortcut(operatorWindow);
  operatorWindow.webContents.on("will-navigate", (event, url) => {
    const allowed = devServerUrl ? url.startsWith(devServerUrl) : url.startsWith("file://");
    if (!allowed) event.preventDefault();
  });
  operatorWindow.on("close", (event) => {
    if (allowOperatorClose) return;
    event.preventDefault();
    if (closeConfirmationOpen || !operatorWindow) return;
    closeConfirmationOpen = true;
    sendToWindow(operatorWindow, "app:requestCloseConfirmation");
  });
  void loadWindow(operatorWindow, "operator").catch((error: unknown) => {
    reportWindowLoadError(error);
  });
  operatorWindow.on("closed", () => {
    operatorWindow = null;
    if (projectionWindow && !projectionWindow.isDestroyed()) projectionWindow.close();
  });
}

function createProjectionWindow() {
  const primaryDisplayId = screen.getPrimaryDisplay().id;
  const display = screen.getAllDisplays().find((item) => item.id !== primaryDisplayId);
  if (!display) return;
  projectionWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    fullscreen: true,
    show: false,
    skipTaskbar: true,
    icon: applicationIconPath(),
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  projectionWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  registerEscapeShortcut(projectionWindow);
  projectionWindow.webContents.on("will-navigate", (event, url) => {
    const allowed = devServerUrl ? url.startsWith(devServerUrl) : url.startsWith("file://");
    if (!allowed) event.preventDefault();
  });
  void loadWindow(projectionWindow, "projection").catch((error: unknown) => {
    reportWindowLoadError(error);
  });
  projectionWindow.once("ready-to-show", () => projectionWindow?.showInactive());
  projectionWindow.on("closed", () => { projectionWindow = null; });
}

function registerIpc() {
  ipcMain.handle("app:confirmClose", (event, shouldClose: unknown) => {
    assertOperator(event);
    if (typeof shouldClose !== "boolean") throw new Error("Confirmação de fechamento inválida");
    closeConfirmationOpen = false;
    if (!shouldClose || !operatorWindow || operatorWindow.isDestroyed()) return;
    allowOperatorClose = true;
    operatorWindow.close();
  });

  ipcMain.handle("app:bootstrap", (event) => {
    assertOperator(event);
    if (!database) throw new Error("Banco local indisponível");
    const books = database.prepare(
      "SELECT id, name, abbreviation, canonical_order FROM bible_books ORDER BY canonical_order",
    ).all();
    const verseCount = database.prepare("SELECT count(*) AS count FROM bible_verses").get() as { count: number };
    const slideCount = database.prepare("SELECT count(*) AS count FROM source_pptx_slides").get() as { count: number };
    const songCount = database.prepare("SELECT count(*) AS count FROM songs").get() as { count: number };
    const songSlideCount = database.prepare("SELECT count(*) AS count FROM song_slides").get() as { count: number };
    return {
      books,
      verseCount: verseCount.count,
      sourceSlides: slideCount.count,
      songCount: songCount.count,
      songSlides: songSlideCount.count,
    };
  });

  ipcMain.handle("songs:search", (event, searchValue: unknown) => {
    assertOperator(event);
    if (!database) throw new Error("Banco local indisponível");
    if (typeof searchValue !== "string" || searchValue.length > 120) {
      throw new Error("Busca de louvores inválida");
    }
    return searchSongs(database, searchValue);
  });

  ipcMain.handle("songs:get", (event, id: unknown) => {
    assertOperator(event);
    if (!database) throw new Error("Banco local indisponível");
    if (typeof id !== "string" || !/^collection-2027:\d{3,4}$/.test(id)) {
      throw new Error("Identificador de louvor inválido");
    }
    const song = database.prepare(
      "SELECT id,number,title FROM songs WHERE id=?",
    ).get(id);
    if (!song) return null;
    const slides = database.prepare(
      "SELECT position,text FROM song_slides WHERE song_id=? ORDER BY position",
    ).all(id);
    const cacheDir = illustratedCacheDir();
    const rawIllustrated = database.prepare(
      "SELECT position,sha256,size_bytes,width,height FROM song_illustrated_slides WHERE song_id=? ORDER BY position",
    ).all(id) as Array<{ position: number; sha256: string; size_bytes: number; width: number; height: number }>;
    const illustratedSlides = rawIllustrated.map((row) => ({
      ...row,
      cached: isCachedHash(cacheDir, row.sha256),
      url: illustratedMediaUrl(row.sha256),
    }));
    return { ...song, slides, isIllustrated: illustratedSlides.length > 0, illustratedSlides };
  });

  ipcMain.handle("bible:getChapter", (event, bookId: unknown, chapter: unknown) => {
    assertOperator(event);
    if (!database) throw new Error("Banco local indisponível");
    if (typeof bookId !== "string" || !/^[\p{L}0-9-]{1,24}$/iu.test(bookId)
      || typeof chapter !== "number" || !Number.isInteger(chapter) || chapter < 1 || chapter > 200) {
      throw new Error("Referência bíblica inválida");
    }
    const book = database.prepare("SELECT id,name FROM bible_books WHERE id=?").get(bookId) as { id: string; name: string } | undefined;
    if (!book) throw new Error("Livro bíblico não encontrado");
    const chapterCount = database.prepare("SELECT count(DISTINCT chapter) AS count FROM bible_verses WHERE book_id=?").get(bookId) as { count: number };
    if (chapter > chapterCount.count) throw new Error("Capítulo não encontrado na base local");
    const verses = database.prepare(
      "SELECT verse,text FROM bible_verses WHERE book_id=? AND chapter=? ORDER BY verse",
    ).all(bookId, chapter) as Array<{ verse: number; text: string }>;
    return { book, chapter, chapterCount: chapterCount.count, verses };
  });

  ipcMain.handle("app:displays", (event) => {
    assertOperator(event);
    return screen.getAllDisplays().map((display, index) => ({
      id: String(display.id),
      label: index === 0 ? "Monitor principal" : `Monitor ${index + 1}`,
      bounds: display.bounds,
      primary: display.id === screen.getPrimaryDisplay().id,
    }));
  });

  ipcMain.handle("sync:getStatus", (event) => {
    assertOperator(event);
    return currentSyncStatus();
  });

  ipcMain.handle("sync:retry", async (event) => {
    assertOperator(event);
    await syncClient?.syncNow();
    void startIllustratedCacheSync();
    return currentSyncStatus();
  });

  ipcMain.handle("illustrated:getStatus", (event) => {
    assertOperator(event);
    return currentIllustratedStatus();
  });

  ipcMain.handle("illustrated:sync", async (event) => {
    assertOperator(event);
    return startIllustratedCacheSync();
  });

  ipcMain.handle("songs:ensureIllustrated", async (event, id: unknown) => {
    assertOperator(event);
    if (!database) throw new Error("Banco local indisponível");
    if (typeof id !== "string" || !/^collection-2027:\d{3,4}$/.test(id)) {
      throw new Error("Identificador de louvor inválido");
    }
    const cacheDir = illustratedCacheDir();
    const serverUrl = resolveServerUrl(app.getPath("userData"));
    const result = await ensureSongIllustratedCached({
      db: database,
      cacheDir,
      serverUrl,
      songId: id,
    });
    const rawIllustrated = database.prepare(
      "SELECT position,sha256,size_bytes,width,height FROM song_illustrated_slides WHERE song_id=? ORDER BY position",
    ).all(id) as Array<{ position: number; sha256: string; size_bytes: number; width: number; height: number }>;
    const illustratedSlides = rawIllustrated.map((row) => ({
      ...row,
      cached: isCachedHash(cacheDir, row.sha256),
      url: illustratedMediaUrl(row.sha256),
    }));
    sendToOperator("illustrated:status", currentIllustratedStatus());
    return { ...result, illustratedSlides };
  });

  ipcMain.handle("app:updateDownload", async (event) => {
    assertOperator(event);
    await downloadAppUpdate();
    return currentSyncStatus();
  });

  ipcMain.handle("app:updateInstall", (event) => {
    assertOperator(event);
    if (appUpdateState !== "ready") throw new Error("A atualização ainda não terminou de baixar.");
    closeConfirmationOpen = false;
    allowOperatorClose = true;
    installDownloadedAppUpdate();
  });

  ipcMain.handle("personal:choose", async (event) => {
    assertOperator(event);
    const parentWindow = operatorWindow;
    if (!parentWindow) throw new Error("Janela do operador indisponível.");
    loadPersonalPlaylist();
    const result = await dialog.showOpenDialog(parentWindow, {
      title: "Adicionar arquivos à lista de Estudos",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Apresentações", extensions: ["pdf", "pptx"] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;

    const accepted: Array<{ id: string; name: string; format: PersonalPresentationFormat; path: string }> = [];
    let rejected = 0;
    for (const filePath of result.filePaths) {
      const inspected = await inspectPersonalPresentationFile(filePath);
      if (!inspected) {
        rejected += 1;
        continue;
      }
      accepted.push({ id: randomUUID(), ...inspected });
    }
    if (accepted.length === 0) {
      throw new Error("Nenhum dos arquivos escolhidos é um PDF ou PPTX válido de até 120 MB.");
    }
    const outcome = addPersonalPlaylistRecords(personalPlaylist, accepted);
    personalPlaylist = outcome.store;
    syncSelectedPersonalPresentation();
    savePersonalPlaylist();
    return { ...personalPlaylistView(), rejected: rejected + outcome.skipped };
  });

  ipcMain.handle("personal:playlist", (event) => {
    assertOperator(event);
    return personalPlaylistView();
  });

  ipcMain.handle("personal:select", (event, id: unknown) => {
    assertOperator(event);
    loadPersonalPlaylist();
    if (typeof id !== "string" || !personalPlaylist.items.some((item) => item.id === id)) {
      throw new Error("Este arquivo não está na lista de Estudos.");
    }
    personalPlaylist = selectPersonalPlaylistRecord(personalPlaylist, id);
    syncSelectedPersonalPresentation();
    savePersonalPlaylist();
    return personalPlaylistView();
  });

  ipcMain.handle("personal:remove", (event, id: unknown) => {
    assertOperator(event);
    loadPersonalPlaylist();
    if (typeof id !== "string") throw new Error("Arquivo inválido.");
    if (projectionState.contentType === "personal" && projectionState.personalPresentationId === id) {
      throw new Error("Encerre a projeção com Esc antes de remover o arquivo que está no ar.");
    }
    personalPlaylist = removePersonalPlaylistRecord(personalPlaylist, id);
    syncSelectedPersonalPresentation();
    savePersonalPlaylist();
    return personalPlaylistView();
  });

  ipcMain.handle("personal:move", (event, id: unknown, direction: unknown) => {
    assertOperator(event);
    loadPersonalPlaylist();
    if (typeof id !== "string" || (direction !== -1 && direction !== 1)) throw new Error("Movimento inválido na lista de Estudos.");
    personalPlaylist = movePersonalPlaylistRecord(personalPlaylist, id, direction);
    savePersonalPlaylist();
    return personalPlaylistView();
  });

  ipcMain.handle("personal:remember", (event, id: unknown, slidePosition: unknown, slideCount: unknown) => {
    assertOperator(event);
    loadPersonalPlaylist();
    if (typeof id !== "string" || typeof slidePosition !== "number" || typeof slideCount !== "number") {
      throw new Error("Posição de slide inválida.");
    }
    const next = rememberPersonalPlaylistSlide(personalPlaylist, id, slidePosition, slideCount);
    if (next !== personalPlaylist) {
      personalPlaylist = next;
      savePersonalPlaylist();
    }
    return personalPlaylistView();
  });

  ipcMain.handle("personal:clear", (event) => {
    assertOperator(event);
    if (projectionState.contentType === "personal") {
      throw new Error("Encerre a projeção com Esc antes de limpar a lista de Estudos.");
    }
    loadPersonalPlaylist();
    personalPlaylist = emptyPersonalPlaylist();
    selectedPersonalPresentation = null;
    savePersonalPlaylist();
    return personalPlaylistView();
  });

  ipcMain.handle("playlists:getSongs", (event) => {
    assertOperator(event);
    const stored = readSongPlaylistFile(path.join(app.getPath("userData"), "song-playlist.json"));
    if (!database) return stored;
    const db = database;
    let illustrated = false;
    try {
      illustrated = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='song_illustrated_slides'").get());
    } catch {
      illustrated = false;
    }
    return reconcileSongPlaylist(stored, (id) => {
      try {
        const row = db.prepare(
          illustrated
            ? "SELECT s.id, s.number, s.title, (SELECT count(*) FROM song_slides sl WHERE sl.song_id=s.id) AS slide_count, EXISTS(SELECT 1 FROM song_illustrated_slides sis WHERE sis.song_id=s.id) AS is_illustrated FROM songs s WHERE s.id=?"
            : "SELECT s.id, s.number, s.title, (SELECT count(*) FROM song_slides sl WHERE sl.song_id=s.id) AS slide_count FROM songs s WHERE s.id=?",
        ).get(id) as SavedSongItem | undefined;
        return row ?? null;
      } catch {
        return stored.items.find((item) => item.id === id) ?? null;
      }
    });
  });

  ipcMain.handle("playlists:saveSongs", (event, payload: unknown) => {
    assertOperator(event);
    try {
      fs.mkdirSync(app.getPath("userData"), { recursive: true });
      writeJsonFileAtomic(path.join(app.getPath("userData"), "song-playlist.json"), parseSongPlaylist(payload));
    } catch {
      // A lista continua valendo nesta sessão mesmo se o disco recusar a gravação.
    }
  });

  ipcMain.handle("playlists:getBible", (event) => {
    assertOperator(event);
    return readBiblePlaylistFile(path.join(app.getPath("userData"), "bible-playlist.json"));
  });

  ipcMain.handle("playlists:saveBible", (event, payload: unknown) => {
    assertOperator(event);
    try {
      fs.mkdirSync(app.getPath("userData"), { recursive: true });
      writeJsonFileAtomic(path.join(app.getPath("userData"), "bible-playlist.json"), parseBiblePlaylist(payload));
    } catch {
      // A lista continua valendo nesta sessão mesmo se o disco recusar a gravação.
    }
  });

  ipcMain.handle("personal:read", async (event, id: unknown) => {
    assertOperatorOrProjection(event);
    loadPersonalPlaylist();
    const playlistItem = typeof id === "string" ? personalPlaylist.items.find((item) => item.id === id) : undefined;
    const standbyNotice = readStandbyNotice();
    const file = playlistItem
      ? { id: playlistItem.id, name: playlistItem.name, format: playlistItem.format, path: playlistItem.path }
      : typeof id === "string" && standbyNotice?.id === id && standbyNotice.path && (standbyNotice.format === "pdf" || standbyNotice.format === "pptx")
        ? { id: standbyNotice.id, name: standbyNotice.name, format: standbyNotice.format, path: standbyNotice.path }
        : null;
    if (!file) {
      throw new Error("Este arquivo não está mais na lista de Estudos.");
    }
    let details: fs.Stats;
    try {
      details = await fs.promises.stat(file.path);
    } catch {
      throw new Error(`O arquivo "${file.name}" não foi encontrado. Ele pode ter sido movido ou apagado.`);
    }
    if (!details.isFile() || details.size > 120 * 1024 * 1024) {
      throw new Error("O arquivo não está mais disponível ou excede o limite de 120 MB.");
    }
    const bytes = await fs.promises.readFile(file.path);
    return { id: file.id, name: file.name, format: file.format, bytes: new Uint8Array(bytes) };
  });

  ipcMain.handle("standby:listNotices", (event) => {
    assertOperator(event);
    return listStandbyNotices();
  });

  ipcMain.handle("standby:selectDbNotice", (event, id: unknown) => {
    assertOperator(event);
    if (typeof id !== "string" || !id.trim()) throw new Error("Aviso inválido.");
    const dbNotice = readDbStandbyNotice(id);
    if (!dbNotice) throw new Error("Aviso não encontrado na biblioteca.");
    writeSetting("standby_notice", { source: "db", id: dbNotice.id, name: dbNotice.title, format: dbNotice.kind });
    writeSetting("standby_mode", "notice");
    applyStandbyNoticeToState("notice");
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("standby:chooseNotice", async (event) => {
    assertOperator(event);
    if (!operatorWindow) throw new Error("Janela do operador indisponível.");
    const result = await dialog.showOpenDialog(operatorWindow, {
      title: "Salvar novo aviso (PNG, JPG, PDF ou PPTX)",
      properties: ["openFile"],
      filters: [{ name: "Avisos (Imagem, PDF ou PPTX)", extensions: ["png", "jpg", "jpeg", "pdf", "pptx"] }],
    });
    if (result.canceled || result.filePaths.length === 0) return projectionState;
    const sourcePath = path.resolve(result.filePaths[0]);
    const extension = path.extname(sourcePath).toLowerCase();
    const allowedExt = new Set([".png", ".jpg", ".jpeg", ".pdf", ".pptx"]);
    if (!allowedExt.has(extension)) throw new Error("Escolha um arquivo PNG, JPG, PDF ou PPTX.");
    const details = await fs.promises.stat(sourcePath);
    if (!details.isFile() || details.size < 8 || details.size > 120 * 1024 * 1024) throw new Error("O arquivo precisa ter até 120 MB.");
    const handle = await fs.promises.open(sourcePath, "r");
    const signature = Buffer.alloc(1024);
    let signatureLength: number;
    try { ({ bytesRead: signatureLength } = await handle.read(signature, 0, signature.length, 0)); }
    finally { await handle.close(); }
    const header = signature.subarray(0, signatureLength);
    const isPng = extension === ".png" && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47;
    const isJpeg = (extension === ".jpg" || extension === ".jpeg") && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    const isPdf = extension === ".pdf" && header.includes(Buffer.from("%PDF-"));
    const isPptx = extension === ".pptx" && header[0] === 0x50 && header[1] === 0x4b;
    if (!isPng && !isJpeg && !isPdf && !isPptx) throw new Error("O conteúdo não parece corresponder ao formato do arquivo.");
    const folder = path.join(app.getPath("userData"), "standby");
    fs.mkdirSync(folder, { recursive: true });
    const filename = `notice-${randomUUID()}${extension}`;
    await fs.promises.copyFile(sourcePath, path.join(folder, filename));
    const format: StandbyNoticeFormat = isPng || isJpeg ? "image" : extension === ".pdf" ? "pdf" : "pptx";
    const mimeType = isPng ? "image/png" : isJpeg ? "image/jpeg" : undefined;
    const notice = { source: "local", id: randomUUID(), name: path.basename(sourcePath), format, mimeType, filename, slidePosition: 1, slideCount: 1 };
    writeSetting("standby_notice", notice);
    writeSetting("standby_mode", "notice");
    applyStandbyNoticeToState("notice");
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("standby:setNoticePosition", (event, id: unknown, slidePosition: unknown, slideCount: unknown) => {
    assertOperator(event);
    const notice = readStandbyNotice();
    if (!notice || notice.source !== "local" || !notice.path || (notice.format !== "pdf" && notice.format !== "pptx")
      || id !== notice.id || typeof slidePosition !== "number" || !Number.isInteger(slidePosition) || slidePosition < 1
      || typeof slideCount !== "number" || !Number.isInteger(slideCount) || slideCount < slidePosition || slideCount > 5000) throw new Error("Slide de aviso inválido.");
    writeSetting("standby_notice", { source: "local", id: notice.id, name: notice.name, format: notice.format, filename: path.basename(notice.path), slidePosition, slideCount });
    projectionState = { ...projectionState, standbyNoticePosition: slidePosition, standbyNoticeSlideCount: slideCount };
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("projection:getState", (event) => {
    assertOperatorOrProjection(event);
    return projectionState;
  });

  ipcMain.handle("projection:standby", (event) => {
    assertOperatorOrProjection(event);
    returnToStandby();
    return projectionState;
  });

  ipcMain.handle("projection:showSongSlide", async (event, songId: unknown, slidePosition: unknown, mode?: unknown) => {
    assertOperator(event);
    if (typeof songId !== "string" || !/^collection-2027:\d{3,4}$/.test(songId)) {
      throw new Error("Identificador de louvor inválido");
    }
    if (typeof slidePosition !== "number" || !Number.isInteger(slidePosition) || slidePosition < 1 || slidePosition > 100) {
      throw new Error("Número de estrofe inválido");
    }
    const resolvedMode = mode === "illustrated" ? "illustrated" : "text";
    if (resolvedMode === "illustrated" && database) {
      const row = database.prepare(
        "SELECT sha256 FROM song_illustrated_slides WHERE song_id=? AND position=?",
      ).get(songId, slidePosition) as { sha256: string } | undefined;
      if (row && !isCachedHash(illustratedCacheDir(), row.sha256)) {
        await ensureSongIllustratedCached({
          db: database,
          cacheDir: illustratedCacheDir(),
          serverUrl: resolveServerUrl(app.getPath("userData")),
          songId,
        });
      }
    }
    return projectSongSlide(songId, slidePosition, resolvedMode);
  });

  ipcMain.handle("projection:showBibleVerses", (event, bookId: unknown, chapter: unknown, verses: unknown) => {
    assertOperator(event);
    if (typeof bookId !== "string" || !/^[\p{L}0-9-]{1,24}$/iu.test(bookId)
      || typeof chapter !== "number" || !Number.isInteger(chapter) || chapter < 1 || chapter > 200
      || !Array.isArray(verses) || verses.length < 1 || verses.length > 3
      || verses.some((verse) => typeof verse !== "number" || !Number.isInteger(verse) || verse < 1)) {
      throw new Error("Seleção de versículos inválida (máximo de 3 por slide)");
    }
    return projectBibleVerses(bookId, chapter, verses as number[]);
  });

  ipcMain.handle("projection:showPersonalSlide", (event, id: unknown, slidePosition: unknown, slideCount: unknown) => {
    assertOperator(event);
    loadPersonalPlaylist();
    const selected = typeof id === "string" ? personalPlaylist.items.find((item) => item.id === id) : undefined;
    const switchingStudies = projectionState.mode === "CONTENT" && projectionState.contentType === "personal";
    if (projectionState.mode === "CONTENT" && !switchingStudies) {
      throw new Error("Já existe uma projeção ativa. Pressione Esc para voltar ao lobby.");
    }
    if (!selected
      || typeof slidePosition !== "number" || !Number.isInteger(slidePosition) || slidePosition < 1
      || typeof slideCount !== "number" || !Number.isInteger(slideCount) || slideCount < 1 || slideCount > 5000
      || slidePosition > slideCount) {
      throw new Error("Seleção de slide inválida.");
    }
    if (!personalPlaylistFileAvailable(selected)) {
      throw new Error(`O arquivo "${selected.name}" não foi encontrado. Ele pode ter sido movido ou apagado.`);
    }
    if (switchingStudies && projectionState.personalPresentationId !== selected.id) rememberLivePersonalSlide();
    personalPlaylist = rememberPersonalPlaylistSlide(selectPersonalPlaylistRecord(personalPlaylist, selected.id), selected.id, slidePosition, slideCount);
    syncSelectedPersonalPresentation();
    savePersonalPlaylist();
    if (switchingStudies && projectionState.personalPresentationId === selected.id
      && projectionState.slidePosition === slidePosition && projectionState.slideCount === slideCount) {
      return projectionState;
    }
    projectionState = {
      ...projectionState,
      mode: "CONTENT",
      contentType: "personal",
      text: "",
      songId: null,
      songNumber: null,
      songTitle: null,
      songMode: "text",
      illustratedImageUrl: null,
      slidePosition,
      slideCount,
      bibleBookId: null,
      bibleChapter: null,
      bibleStartVerse: null,
      bibleEndVerse: null,
      bibleVerseNumbers: [],
      personalPresentationId: selected.id,
      personalPresentationName: selected.name,
      personalPresentationFormat: selected.format,
    };
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("projection:navigate", (event, direction: unknown) => {
    assertOperatorOrProjection(event);
    if (direction !== -1 && direction !== 1) throw new Error("Direção de navegação inválida");
    const next = navigateLiveSlide(direction);
    rememberLivePersonalSlide();
    return next;
  });

  ipcMain.handle("settings:setSlideBackground", (event, source: unknown) => {
    assertOperator(event);
    if (source !== "blue-night" && source !== "blue-ocean") throw new Error("Tema de fundo inválido");
    if (!database) throw new Error("Banco local indisponível");
    writeSetting("projection_background_source", source);
    projectionState = {
      ...projectionState,
      slideBackgroundSource: source,
      slideBackgroundDataUrl: resolveSlideBackground(source),
    };
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("settings:setBibleTheme", (event, theme: unknown) => {
    assertOperator(event);
    if (theme !== "blue" && theme !== "icm-red") throw new Error("Tema da Bíblia inválido");
    writeSetting("bible_theme", theme);
    projectionState = { ...projectionState, bibleTheme: theme };
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("settings:setStandbyMode", (event, mode: unknown) => {
    assertOperator(event);
    if (mode !== "wallpaper" && mode !== "notice") throw new Error("Modo de espera inválido");
    if (mode === "notice" && !readStandbyNotice()) throw new Error("Escolha primeiro um aviso na aba Templates.");
    writeSetting("standby_mode", mode);
    applyStandbyNoticeToState(mode);
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("settings:setProjectionFont", (event, font: unknown) => {
    assertOperator(event);
    if (font !== "Segoe UI" && font !== "Arial" && font !== "Verdana" && font !== "Trebuchet MS" && font !== "Georgia") throw new Error("Fonte de projeção inválida");
    if (!database) throw new Error("Banco local indisponível");
    database.prepare(
      `INSERT INTO settings(key,value_json) VALUES('projection_font',?)
       ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json`,
    ).run(JSON.stringify(font));
    projectionState = { ...projectionState, projectionFont: font };
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("settings:setBibleFontSize", (event, size: unknown) => {
    assertOperator(event);
    if (size !== "compact" && size !== "medium" && size !== "balanced" && size !== "large" && size !== "xlarge") throw new Error("Tamanho de fonte da Bíblia inválido");
    writeSetting("bible_font_size", size);
    projectionState = { ...projectionState, bibleFontSize: size };
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("settings:setSongFontSize", (event, size: unknown) => {
    assertOperator(event);
    if (size !== "compact" && size !== "medium" && size !== "balanced" && size !== "large" && size !== "xlarge") throw new Error("Tamanho de fonte dos Louvores inválido");
    writeSetting("song_font_size", size);
    projectionState = { ...projectionState, songFontSize: size };
    broadcastProjection();
    return projectionState;
  });

  ipcMain.handle("settings:setProjectionTransition", (event, transition: unknown) => {
    assertOperator(event);
    if (transition !== "push" && transition !== "fade" && transition !== "zoom" && transition !== "wipe" && transition !== "none") throw new Error("Transição de slide inválida");
    writeSetting("projection_transition", transition);
    projectionState = { ...projectionState, projectionTransition: transition };
    broadcastProjection();
    return projectionState;
  });
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  protocol.handle("projecao-media", async (request) => {
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname !== "illustrated") {
        return new Response("Not found", { status: 404 });
      }
      const filename = parsed.pathname.replace(/^\/+/, "");
      if (!/^[a-f0-9]{64}\.webp$/.test(filename)) {
        return new Response("Not found", { status: 404 });
      }
      const filePath = path.join(illustratedCacheDir(), filename);
      const data = await fs.promises.readFile(filePath);
      return new Response(data, {
        status: 200,
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
  if (!devServerUrl) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: projecao-media:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'",
          ],
        },
      });
    });
  }
  openUserDatabase();
  projectionState.songBackgroundDataUrl = readSongBackgroundDataUrl();
  projectionState.brandWatermarkDataUrl = readBrandWatermarkDataUrl();
  projectionState.backgroundDataUrl = await readWindowsWallpaperDataUrl();
  projectionState.backgroundSource = projectionState.backgroundDataUrl ? "windows" : null;
  projectionState.slideBackgroundSource = readSlideBackgroundSource();
  projectionState.slideBackgroundDataUrl = resolveSlideBackground(projectionState.slideBackgroundSource);
  projectionState.projectionTemplate = readProjectionTemplate();
  projectionState.bibleTheme = readBibleTheme();
  applyStandbyNoticeToState();
  projectionState.projectionFont = readProjectionFont();
  projectionState.projectionTransition = readProjectionTransition();
  projectionState.bibleFontSize = readBibleFontSize();
  projectionState.songFontSize = readSongFontSize();
  registerIpc();
  createOperatorWindow();
  createProjectionWindow();
  startSync();

  screen.on("display-added", () => {
    if (!projectionWindow) createProjectionWindow();
  });
  screen.on("display-removed", () => {
    if (screen.getAllDisplays().length < 2 && projectionWindow && !projectionWindow.isDestroyed()) {
      returnToStandby();
      projectionWindow.close();
    }
  });
});

app.on("window-all-closed", () => {
  syncClient?.stop();
  database?.close();
  database = null;
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createOperatorWindow();
    createProjectionWindow();
  }
});
