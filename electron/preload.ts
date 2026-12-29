import { contextBridge, ipcRenderer } from "electron";

type ProjectionState = {
  mode: "STANDBY" | "CONTENT";
  contentType: "song" | "bible" | "personal" | null;
  text: string;
  songId: string | null;
  songNumber: number | null;
  songTitle: string | null;
  slidePosition: number | null;
  slideCount: number | null;
  bibleBookId: string | null;
  bibleChapter: number | null;
  bibleStartVerse: number | null;
  bibleEndVerse: number | null;
  bibleVerseNumbers: number[];
  personalPresentationId: string | null;
  personalPresentationName: string | null;
  personalPresentationFormat: "pdf" | "pptx" | null;
  backgroundDataUrl: string | null;
  backgroundSource: "windows" | "custom" | null;
  slideBackgroundDataUrl: string | null;
  slideBackgroundSource: "blue-night" | "blue-ocean";
  projectionTemplate: "classic" | "red-title-strip";
  bibleTheme: "blue" | "icm-red";
  standbyMode: "wallpaper" | "notice";
  standbyNoticeId: string | null;
  standbyNoticeName: string | null;
  standbyNoticeFormat: "pdf" | "pptx" | "image" | "text" | null;
  standbyNoticeSource: "db" | "local" | null;
  standbyNoticeImageDataUrl: string | null;
  standbyNoticeText: string | null;
  standbyNoticePosition: number;
  standbyNoticeSlideCount: number;
  projectionFont: "Segoe UI" | "Arial" | "Verdana" | "Trebuchet MS" | "Georgia";
  projectionTransition: "push" | "fade" | "zoom" | "wipe" | "none";
  bibleFontSize: "compact" | "medium" | "balanced" | "large" | "xlarge";
  songFontSize: "compact" | "medium" | "balanced" | "large" | "xlarge";
  songBackgroundDataUrl: string | null;
  brandWatermarkDataUrl: string | null;
};
type DisplayInfo = {
  id: string;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
  primary: boolean;
};
type SongSummary = { id: string; number: number; title: string; slide_count: number };
type SongDetails = {
  id: string;
  number: number;
  title: string;
  slides: Array<{ position: number; text: string }>;
};
type BibleChapter = {
  book: { id: string; name: string };
  chapter: number;
  chapterCount: number;
  verses: Array<{ verse: number; text: string }>;
};
type StandbyNoticeItem = {
  id: string;
  title: string;
  kind: "image" | "text";
  contentText: string | null;
  imageDataUrl: string | null;
  sortOrder: number;
};
type PersonalPresentation = { id: string; name: string; format: "pdf" | "pptx" };
type PersonalPresentationBytes = PersonalPresentation & { bytes: Uint8Array };
type PersonalPlaylistItem = PersonalPresentation & { available: boolean; lastSlidePosition: number; slideCount: number };
type PersonalPlaylist = { items: PersonalPlaylistItem[]; selectedId: string | null };
type PersonalPlaylistAddResult = PersonalPlaylist & { rejected: number };

type SyncStatusInfo = {
  state: "offline" | "syncing" | "updated" | "pending";
  lastSyncAt: string | null;
  dataVersion: number;
  availableVersion: number | null;
  serverUrl: string;
  phase: "connecting" | "downloading" | "validating" | "applying" | null;
  progressPercent: number | null;
  appUpdate: "idle" | "available" | "downloading" | "ready";
  appUpdateProgress: number | null;
};

const api = {
  confirmClose: (shouldClose: boolean): Promise<void> => ipcRenderer.invoke("app:confirmClose", shouldClose),
  onRequestCloseConfirmation: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("app:requestCloseConfirmation", listener);
    return () => ipcRenderer.removeListener("app:requestCloseConfirmation", listener);
  },
  bootstrap: () => ipcRenderer.invoke("app:bootstrap"),
  listDisplays: (): Promise<DisplayInfo[]> => ipcRenderer.invoke("app:displays"),
  searchSongs: (query: string): Promise<SongSummary[]> => ipcRenderer.invoke("songs:search", query),
  getSong: (id: string): Promise<SongDetails | null> => ipcRenderer.invoke("songs:get", id),
  getBibleChapter: (bookId: string, chapter: number): Promise<BibleChapter> =>
    ipcRenderer.invoke("bible:getChapter", bookId, chapter),
  getProjectionState: (): Promise<ProjectionState> => ipcRenderer.invoke("projection:getState"),
  showSongSlide: (songId: string, slidePosition: number, mode?: "text" | "illustrated"): Promise<ProjectionState> =>
    ipcRenderer.invoke("projection:showSongSlide", songId, slidePosition, mode),
  ensureSongIllustrated: (songId: string) => ipcRenderer.invoke("songs:ensureIllustrated", songId),
  getIllustratedCacheStatus: () => ipcRenderer.invoke("illustrated:getStatus"),
  syncIllustratedPack: () => ipcRenderer.invoke("illustrated:sync"),
  onIllustratedStatus: (callback: (status: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: unknown) => callback(status);
    ipcRenderer.on("illustrated:status", listener);
    return () => ipcRenderer.removeListener("illustrated:status", listener);
  },
  showBibleVerses: (bookId: string, chapter: number, verses: number[]): Promise<ProjectionState> =>
    ipcRenderer.invoke("projection:showBibleVerses", bookId, chapter, verses),
  choosePersonalPresentation: (): Promise<PersonalPlaylistAddResult | null> => ipcRenderer.invoke("personal:choose"),
  getPersonalPlaylist: (): Promise<PersonalPlaylist> => ipcRenderer.invoke("personal:playlist"),
  selectPersonalPresentation: (id: string): Promise<PersonalPlaylist> => ipcRenderer.invoke("personal:select", id),
  removePersonalPresentation: (id: string): Promise<PersonalPlaylist> => ipcRenderer.invoke("personal:remove", id),
  movePersonalPresentation: (id: string, direction: -1 | 1): Promise<PersonalPlaylist> => ipcRenderer.invoke("personal:move", id, direction),
  rememberPersonalSlide: (id: string, slidePosition: number, slideCount: number): Promise<PersonalPlaylist> =>
    ipcRenderer.invoke("personal:remember", id, slidePosition, slideCount),
  clearPersonalPresentation: (): Promise<PersonalPlaylist> => ipcRenderer.invoke("personal:clear"),
  getSavedSongPlaylist: (): Promise<{ items: SongSummary[]; selectedId: string | null }> => ipcRenderer.invoke("playlists:getSongs"),
  saveSongPlaylist: (playlist: { items: SongSummary[]; selectedId: string | null }): Promise<void> => ipcRenderer.invoke("playlists:saveSongs", playlist),
  getSavedBiblePlaylist: (): Promise<{ items: Array<{ id: string; bookId: string; bookName: string; chapter: number; verseNumbers: number[]; lastVerseNumbers: number[] }>; selectedId: string | null }> => ipcRenderer.invoke("playlists:getBible"),
  saveBiblePlaylist: (playlist: { items: Array<{ id: string; bookId: string; bookName: string; chapter: number; verseNumbers: number[]; lastVerseNumbers: number[] }>; selectedId: string | null }): Promise<void> => ipcRenderer.invoke("playlists:saveBible", playlist),
  listStandbyNotices: (): Promise<StandbyNoticeItem[]> => ipcRenderer.invoke("standby:listNotices"),
  selectDbStandbyNotice: (id: string): Promise<ProjectionState> => ipcRenderer.invoke("standby:selectDbNotice", id),
  chooseStandbyNotice: (): Promise<ProjectionState> => ipcRenderer.invoke("standby:chooseNotice"),
  setStandbyNoticePosition: (id: string, slidePosition: number, slideCount: number): Promise<ProjectionState> => ipcRenderer.invoke("standby:setNoticePosition", id, slidePosition, slideCount),
  readPersonalPresentation: (id: string): Promise<PersonalPresentationBytes> => ipcRenderer.invoke("personal:read", id),
  showPersonalSlide: (id: string, slidePosition: number, slideCount: number): Promise<ProjectionState> =>
    ipcRenderer.invoke("projection:showPersonalSlide", id, slidePosition, slideCount),
  navigateLive: (direction: -1 | 1): Promise<ProjectionState> =>
    ipcRenderer.invoke("projection:navigate", direction),
  standby: (): Promise<ProjectionState> => ipcRenderer.invoke("projection:standby"),
  setSlideBackground: (source: ProjectionState["slideBackgroundSource"]): Promise<ProjectionState> =>
    ipcRenderer.invoke("settings:setSlideBackground", source),
  setBibleTheme: (theme: ProjectionState["bibleTheme"]): Promise<ProjectionState> =>
    ipcRenderer.invoke("settings:setBibleTheme", theme),
  setStandbyMode: (mode: "wallpaper" | "notice"): Promise<ProjectionState> => ipcRenderer.invoke("settings:setStandbyMode", mode),
  setProjectionFont: (font: "Segoe UI" | "Arial" | "Verdana" | "Trebuchet MS" | "Georgia"): Promise<ProjectionState> =>
    ipcRenderer.invoke("settings:setProjectionFont", font),
  setProjectionTransition: (transition: ProjectionState["projectionTransition"]): Promise<ProjectionState> =>
    ipcRenderer.invoke("settings:setProjectionTransition", transition),
  setBibleFontSize: (size: ProjectionState["bibleFontSize"]): Promise<ProjectionState> =>
    ipcRenderer.invoke("settings:setBibleFontSize", size),
  setSongFontSize: (size: ProjectionState["songFontSize"]): Promise<ProjectionState> =>
    ipcRenderer.invoke("settings:setSongFontSize", size),
  getSyncStatus: (): Promise<SyncStatusInfo> => ipcRenderer.invoke("sync:getStatus"),
  retrySync: (): Promise<SyncStatusInfo> => ipcRenderer.invoke("sync:retry"),
  downloadAppUpdate: (): Promise<SyncStatusInfo> => ipcRenderer.invoke("app:updateDownload"),
  installAppUpdate: (): Promise<void> => ipcRenderer.invoke("app:updateInstall"),
  onSyncStatus: (callback: (status: SyncStatusInfo) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: SyncStatusInfo) => callback(status);
    ipcRenderer.on("sync:status", listener);
    return () => ipcRenderer.removeListener("sync:status", listener);
  },
  onDataChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("sync:dataChanged", listener);
    return () => ipcRenderer.removeListener("sync:dataChanged", listener);
  },
  onProjectionState: (callback: (state: ProjectionState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: ProjectionState) => callback(state);
    ipcRenderer.on("projection:state", listener);
    return () => ipcRenderer.removeListener("projection:state", listener);
  },
};

contextBridge.exposeInMainWorld("projectionApp", api);
