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
  personalPresentationFormat: "pdf" | "pptx" | null;
  backgroundDataUrl: string | null;
  backgroundSource: "windows" | "custom" | null;
  slideBackgroundDataUrl: string | null;
  slideBackgroundSource: "church" | "blue-night" | "blue-ocean" | "blue-deep";
  projectionTemplate: "classic" | "red-title-strip";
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
type SongSummary = { id: string; number: number; title: string; slide_count: number; is_illustrated?: number | boolean; matchSource?: "title" | "lyrics"; matchedExcerpt?: string | null };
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

interface Window {
  projectionApp: {
    confirmClose: (shouldClose: boolean) => Promise<void>;
    installAppUpdate: () => Promise<void>;
    onRequestCloseConfirmation: (callback: () => void) => () => void;
    bootstrap: () => Promise<{
      books: Array<{ id: string; name: string; abbreviation: string; canonical_order: number }>;
      verseCount: number;
      sourceSlides: number;
      songCount: number;
      songSlides: number;
    }>;
    listDisplays: () => Promise<DisplayInfo[]>;
    searchSongs: (query: string) => Promise<SongSummary[]>;
    getSong: (id: string) => Promise<SongDetails | null>;
    getBibleChapter: (bookId: string, chapter: number) => Promise<BibleChapter>;
    getProjectionState: () => Promise<ProjectionState>;
    showSongSlide: (songId: string, slidePosition: number, mode?: "text" | "illustrated") => Promise<ProjectionState>;
    ensureSongIllustrated: (songId: string) => Promise<{ ready: boolean; cachedCount: number; totalCount: number; illustratedSlides: IllustratedSlideInfo[] }>;
    getIllustratedCacheStatus: () => Promise<IllustratedCacheStatusInfo>;
    syncIllustratedPack: () => Promise<IllustratedCacheStatusInfo>;
    onIllustratedStatus: (callback: (status: IllustratedCacheStatusInfo) => void) => () => void;
    showBibleVerses: (bookId: string, chapter: number, verses: number[]) => Promise<ProjectionState>;
    choosePersonalPresentation: () => Promise<PersonalPresentation | null>;
    clearPersonalPresentation: () => Promise<void>;
    listStandbyNotices: () => Promise<StandbyNoticeItem[]>;
    selectDbStandbyNotice: (id: string) => Promise<ProjectionState>;
    chooseStandbyNotice: () => Promise<ProjectionState>;
    setStandbyNoticePosition: (id: string, slidePosition: number, slideCount: number) => Promise<ProjectionState>;
    readPersonalPresentation: (id: string) => Promise<PersonalPresentationBytes>;
    showPersonalSlide: (id: string, slidePosition: number, slideCount: number) => Promise<ProjectionState>;
    navigateLive: (direction: -1 | 1) => Promise<ProjectionState>;
    standby: () => Promise<ProjectionState>;
    setSlideBackground: (source: ProjectionState["slideBackgroundSource"]) => Promise<ProjectionState>;
    setStandbyMode: (mode: "wallpaper" | "notice") => Promise<ProjectionState>;
    setProjectionFont: (font: "Segoe UI" | "Arial" | "Verdana" | "Trebuchet MS" | "Georgia") => Promise<ProjectionState>;
    setProjectionTransition: (transition: ProjectionState["projectionTransition"]) => Promise<ProjectionState>;
    setBibleFontSize: (size: ProjectionState["bibleFontSize"]) => Promise<ProjectionState>;
    setSongFontSize: (size: ProjectionState["songFontSize"]) => Promise<ProjectionState>;
    getSyncStatus: () => Promise<SyncStatusInfo>;
    retrySync: () => Promise<SyncStatusInfo>;
    downloadAppUpdate: () => Promise<SyncStatusInfo>;
    onSyncStatus: (callback: (status: SyncStatusInfo) => void) => () => void;
    onDataChanged: (callback: () => void) => () => void;
    onProjectionState: (callback: (state: ProjectionState) => void) => () => void;
  };
}
