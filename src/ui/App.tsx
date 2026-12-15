import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

type Bootstrap = Awaited<ReturnType<typeof window.projectionApp.bootstrap>>;

function backgroundStyle(backgroundDataUrl: string | null) {
  return backgroundDataUrl ? {
    backgroundImage: `url("${backgroundDataUrl}")`,
    backgroundSize: "cover",
    backgroundPosition: "center",
  } : undefined;
}

function isChorusLabel(line: string) {
  return /^CORO(?:\s*\(?\s*(?:\d+\s*X|X\s*\d+)\s*\)?)?$/i.test(line.trim());
}

function isGroupSong(title: string) {
  return /^GL\s*-\s*/i.test(title);
}

function SongTextContent({ text, projected = false }: { text: string; projected?: boolean }) {
  const lines = text.split("\n");
  const isChorus = lines.some(isChorusLabel);
  return <span className={`song-text-lines${isChorus ? " is-chorus" : ""}${projected ? " projected-song-lines" : ""}`}>
    {lines.map((line, index) => {
      const normalized = line.trim().toLocaleUpperCase("pt-BR");
      const isInstrumental = normalized === "INSTRUMENTOS";
      const isMarker = isChorusLabel(normalized) || isInstrumental || normalized === "BIS";
      const markerClass = projected ? "projected-song-marker" : "song-text-marker";
      const noteClass = projected ? "projected-instrument-note" : "song-instrument-note";
      const segments = line.split(/(\[[HMT]\]|\([^()\r\n]+\))/gi);
      return <Fragment key={`${index}-${line}`}>{index > 0 && <br />}<span className={isMarker ? markerClass : "song-text-line"}>
        {isInstrumental && <span className={noteClass} aria-hidden="true">♪</span>}
        {segments.map((segment, segmentIndex) => {
          const isVoiceMarker = /^\[[HMT]\]$/i.test(segment);
          const isParenthetical = /^\([^()\r\n]+\)$/.test(segment) && !/^\(\s*\d+\s*X\s*\)$/i.test(segment);
          return isVoiceMarker || isParenthetical
            ? <span className={isVoiceMarker ? "song-voice-marker" : "song-parenthetical-highlight"} key={`${segmentIndex}-${segment}`}>{segment}</span>
            : segment;
        })}
        {isInstrumental && <span className={noteClass} aria-hidden="true">♪</span>}
      </span></Fragment>;
    })}
  </span>;
}

function ProjectionCanvas({ state }: { state: ProjectionState }) {
  const live = state.mode === "CONTENT" && Boolean(state.text);
  const background = live ? state.slideBackgroundDataUrl : state.backgroundDataUrl;
  const titleWords = state.songTitle?.trim().split(/\s+/) ?? [];
  const titleFirstWord = titleWords[0] ?? "";
  const titleRemainder = titleWords.slice(1).join(" ");
  const canvasRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    if (!live) return;
    const canvas = canvasRef.current;
    const text = textRef.current;
    if (!canvas || !text) return;

    const fitText = () => {
      text.style.removeProperty("font-size");
      let low = Math.max(8, Number.parseFloat(getComputedStyle(text).fontSize) * 0.35);
      let high = Number.parseFloat(getComputedStyle(text).fontSize);
      let best = low;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const candidate = (low + high) / 2;
        text.style.fontSize = `${candidate}px`;
        if (text.scrollHeight <= text.clientHeight + 1 && text.scrollWidth <= text.clientWidth + 1) {
          best = candidate;
          low = candidate;
        } else {
          high = candidate;
        }
      }
      text.style.fontSize = `${best}px`;
    };

    const observer = new ResizeObserver(fitText);
    observer.observe(canvas);
    fitText();
    void document.fonts?.ready.then(fitText);
    return () => observer.disconnect();
  }, [live, state.text, state.contentType, state.slidePosition, state.slideCount, state.projectionFont]);

  return <div ref={canvasRef} className={`projection-canvas${state.contentType === "bible" ? " bible-projection" : ""}${live ? ` slide-theme-${state.slideBackgroundSource}` : ""}`} style={{ ...backgroundStyle(background), "--projection-font-family": `'${state.projectionFont}', sans-serif` } as CSSProperties}>
    {live ? <>
      {state.songTitle && <div className={`projected-heading${state.contentType === "bible" ? " bible-reference" : ""}`}>
        {state.songNumber !== null ? <>
          <span className="projected-song-prefix"><span className="projected-song-number">{String(state.songNumber).padStart(2, "0")}</span><span>-</span><span>{titleFirstWord}</span></span>
          {titleRemainder && <strong>{titleRemainder}</strong>}
        </> : <strong>{state.songTitle}</strong>}
      </div>}
      {state.contentType === "bible" ? <div className="projected-text projected-verses">
        {state.text.split("\n").map((line, index) => {
          const match = /^(\d+)\.\s*(.*)$/.exec(line);
          return <span className="projected-verse" key={`${state.bibleVerseNumbers[index] ?? index}-${index}`}>
            {match ? <><strong className="projected-verse-number">{match[1]}.</strong><span>{match[2]}</span></> : line}
          </span>;
        })}
      </div> : <p ref={textRef} className="projected-text"><SongTextContent text={state.text} projected /></p>}
      {state.contentType === "song" && state.slidePosition !== null && state.slideCount !== null && state.slidePosition === state.slideCount && <div className="song-end-marker" aria-label="Fim do louvor">
        <span>Fim</span>
        <div className="song-end-rule" />
      </div>}
      {state.brandWatermarkDataUrl && <img className="projection-watermark" src={state.brandWatermarkDataUrl} alt="Igreja Cristã Maranata" />}
    </> : <div className="standby-mark">PROJEÇÃO EM ESPERA</div>}
  </div>;
}

function StanzaPreviewCard({
  slide,
  selected,
  onSelect,
  onProject,
}: {
  slide: SongDetails["slides"][number];
  selected: boolean;
  onSelect: () => void;
  onProject: () => void;
}) {
  const cardRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const text = textRef.current;
    if (!card || !text) return;

    const fitText = () => {
      text.style.removeProperty("font-size");
      let min = 8;
      let max = 38;
      let bestFit = min;
      for (let attempt = 0; attempt < 14; attempt += 1) {
        const candidate = (min + max) / 2;
        text.style.fontSize = `${candidate}px`;
        if (text.scrollHeight <= text.clientHeight + 1 && text.scrollWidth <= text.clientWidth + 1) {
          bestFit = candidate;
          min = candidate;
        } else {
          max = candidate;
        }
      }
      text.style.fontSize = `${bestFit}px`;
      text.style.overflow = "hidden";
    };

    const observer = new ResizeObserver(fitText);
    observer.observe(card);
    fitText();
    void document.fonts?.ready.then(fitText);
    return () => observer.disconnect();
  }, [slide.text]);

  return <article
    ref={cardRef}
    className={`stanza-card${selected ? " selected" : ""}`}
    onClick={onSelect}
    onDoubleClick={onProject}
    title="Clique para selecionar; dê dois cliques para projetar"
  >
    <div className="stanza-card-heading"><span>ESTROFE {slide.position}</span><span className="stanza-hint">Duplo clique para projetar</span></div>
    <p ref={textRef}><SongTextContent text={slide.text} /></p>
  </article>;
}

const SYNC_PHASES: Record<NonNullable<SyncStatusInfo["phase"]>, string> = {
  connecting: "Conectando à biblioteca da igreja…",
  downloading: "Baixando louvores e Bíblia…",
  validating: "Conferindo os dados baixados…",
  applying: "Preparando os dados neste dispositivo…",
};

export function App() {
  const projectionView = new URLSearchParams(window.location.search).get("view") === "projection";
  const [state, setState] = useState<ProjectionState>({
    mode: "STANDBY", contentType: null, text: "", songId: null, songNumber: null,
    songTitle: null, slidePosition: null, slideCount: null, bibleBookId: null,
    bibleChapter: null, bibleStartVerse: null, bibleEndVerse: null, bibleVerseNumbers: [], backgroundDataUrl: null,
    backgroundSource: null, slideBackgroundDataUrl: null, slideBackgroundSource: "church", projectionFont: "Segoe UI",
    songBackgroundDataUrl: null, brandWatermarkDataUrl: null,
  });
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [searchedQuery, setSearchedQuery] = useState("");
  const [playlist, setPlaylist] = useState<SongSummary[]>([]);
  const [selectedPlaylistSongId, setSelectedPlaylistSongId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState("");
  const [closeConfirmationOpen, setCloseConfirmationOpen] = useState(false);
  const [closeAfterAppUpdateDownload, setCloseAfterAppUpdateDownload] = useState(false);
  const [appUpdateCloseError, setAppUpdateCloseError] = useState(false);
  const [backgroundModalOpen, setBackgroundModalOpen] = useState(false);
  const [fontModalOpen, setFontModalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedSong, setSelectedSong] = useState<SongDetails | null>(null);
  const [selectedPosition, setSelectedPosition] = useState(1);
  const [libraryMode, setLibraryMode] = useState<"songs" | "bible">("songs");
  const [selectedBookId, setSelectedBookId] = useState("");
  const [draftBookId, setDraftBookId] = useState("");
  const [chapterNumber, setChapterNumber] = useState(1);
  const [draftChapterNumber, setDraftChapterNumber] = useState("1");
  const [bibleChapter, setBibleChapter] = useState<BibleChapter | null>(null);
  const [selectedVerse, setSelectedVerse] = useState(1);
  const [draftVerse, setDraftVerse] = useState("1");
  const [selectedVerseCount, setSelectedVerseCount] = useState<1 | 2 | 3>(1);
  const [multiSelectionEnabled, setMultiSelectionEnabled] = useState(false);
  const [error, setError] = useState("");
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo | null>(null);
  const [dataRevision, setDataRevision] = useState(0);
  const [retryingSync, setRetryingSync] = useState(false);
  const [pendingBibleFocus, setPendingBibleFocus] = useState<"chapter" | "verse" | null>(null);
  const chapterFilterRef = useRef<HTMLInputElement>(null);
  const verseFilterRef = useRef<HTMLInputElement>(null);
  const bibleVerseListRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const selectedSongIdRef = useRef<string | null>(null);
  const lastLiveSongSlideRef = useRef<string | null>(null);
  selectedSongIdRef.current = selectedSong?.id ?? null;

  useEffect(() => {
    let unsubscribe: () => void = () => {};
    window.projectionApp.getProjectionState().then(setState).catch((reason: Error) => setError(reason.message));
    unsubscribe = window.projectionApp.onProjectionState(setState);
    if (projectionView) return () => unsubscribe();
    window.projectionApp.getSyncStatus().then(setSyncStatus).catch(() => undefined);
    const unsubscribeSync = window.projectionApp.onSyncStatus(setSyncStatus);
    const unsubscribeData = window.projectionApp.onDataChanged(() => setDataRevision((value) => value + 1));
    return () => { unsubscribe(); unsubscribeSync(); unsubscribeData(); };
  }, [projectionView]);

  useEffect(() => {
    if (projectionView || state.mode !== "CONTENT" || state.contentType !== "song" || !state.songId || state.slidePosition == null) return;
    const slideKey = `${state.songId}:${state.slidePosition}`;
    if (lastLiveSongSlideRef.current === slideKey) return;
    lastLiveSongSlideRef.current = slideKey;

    if (selectedSong?.id === state.songId) {
      setSelectedPosition(state.slidePosition);
      return;
    }

    let cancelled = false;
    window.projectionApp.getSong(state.songId).then((song) => {
      if (cancelled || !song) return;
      setSelectedSong(song);
      setSelectedPosition(state.slidePosition!);
      setSelectedPlaylistSongId(playlist.some((item) => item.id === song.id) ? song.id : null);
    }).catch((reason: Error) => setError(reason.message));
    return () => { cancelled = true; };
  }, [projectionView, state.mode, state.contentType, state.songId, state.slidePosition]);

  useEffect(() => {
    if (projectionView || !syncStatus?.lastSyncAt) return;
    let cancelled = false;
    Promise.all([window.projectionApp.bootstrap(), window.projectionApp.listDisplays()])
      .then(([data, screens]) => {
        if (cancelled) return;
        setBootstrap(data);
        setDisplays(screens);
        setSelectedBookId(data.books[0]?.id ?? "");
        setDraftBookId(data.books[0]?.id ?? "");
      })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  }, [projectionView, syncStatus?.lastSyncAt]);

  useEffect(() => {
    if (projectionView || !syncStatus?.lastSyncAt || dataRevision === 0) return;
    window.projectionApp.bootstrap().then(setBootstrap).catch((reason: Error) => setError(reason.message));
    const songId = selectedSongIdRef.current;
    if (songId) {
      window.projectionApp.getSong(songId)
        .then((song) => setSelectedSong(song))
        .catch(() => setSelectedSong(null));
    }
  }, [projectionView, syncStatus?.lastSyncAt, dataRevision]);

  useEffect(() => {
    if (projectionView || state.contentType !== "song" || state.songId !== selectedSong?.id || state.slidePosition == null) return;
    setSelectedPosition(state.slidePosition);
  }, [projectionView, state.contentType, state.songId, state.slidePosition, selectedSong?.id]);

  useEffect(() => {
    if (projectionView || state.mode !== "CONTENT" || state.contentType !== "bible" || !state.bibleBookId || state.bibleChapter == null || state.bibleStartVerse == null) return;
    if (selectedBookId !== state.bibleBookId) {
      setSelectedBookId(state.bibleBookId);
      setDraftBookId(state.bibleBookId);
    }
    if (chapterNumber !== state.bibleChapter) {
      setChapterNumber(state.bibleChapter);
      setDraftChapterNumber(String(state.bibleChapter));
    }
    setSelectedVerse(state.bibleStartVerse);
    setDraftVerse(String(state.bibleStartVerse));
    const count = Math.max(1, Math.min(3, state.bibleVerseNumbers.length)) as 1 | 2 | 3;
    setSelectedVerseCount(count);
    setMultiSelectionEnabled(count > 1);
  }, [projectionView, state.mode, state.contentType, state.bibleBookId, state.bibleChapter, state.bibleStartVerse, state.bibleVerseNumbers.join(","), selectedBookId, chapterNumber]);

  useEffect(() => {
    if (projectionView || !syncStatus?.lastSyncAt) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      window.projectionApp.searchSongs(query)
        .then((results) => { if (!cancelled) { setSongs(results); setSearchedQuery(query.trim()); } })
        .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [projectionView, syncStatus?.lastSyncAt, query, dataRevision]);

  useEffect(() => {
    if (projectionView || !syncStatus?.lastSyncAt || !selectedBookId) return;
    if (bibleChapter?.book.id === selectedBookId && bibleChapter.chapter === chapterNumber) return;
    let cancelled = false;
    window.projectionApp.getBibleChapter(selectedBookId, chapterNumber)
      .then((data) => {
        if (!cancelled) {
          setBibleChapter(data);
          setSelectedVerse(1);
          setDraftVerse("1");
          setSelectedVerseCount(1);
          setMultiSelectionEnabled(false);
          setError("");
        }
      })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  }, [projectionView, syncStatus?.lastSyncAt, selectedBookId, chapterNumber, dataRevision, bibleChapter]);

  useEffect(() => {
    if (projectionView || libraryMode !== "bible" || !pendingBibleFocus) return;
    if (pendingBibleFocus === "chapter" && bibleChapter?.book.id !== selectedBookId) return;
    if (pendingBibleFocus === "verse" && (
      bibleChapter?.book.id !== selectedBookId || bibleChapter.chapter !== chapterNumber
    )) return;
    const target = pendingBibleFocus === "chapter"
      ? chapterFilterRef.current
      : verseFilterRef.current;
    target?.focus();
    setPendingBibleFocus(null);
  }, [projectionView, libraryMode, pendingBibleFocus, bibleChapter, selectedBookId, chapterNumber]);

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  useEffect(() => {
    if (projectionView || libraryMode !== "bible" || !bibleChapter) return;
    bibleVerseListRef.current?.querySelector<HTMLElement>(`[data-verse="${selectedVerse}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [projectionView, libraryMode, bibleChapter?.book.id, bibleChapter?.chapter, selectedVerse, selectedVerseCount]);

  const firstSyncIncomplete = !projectionView && !syncStatus?.lastSyncAt;
  const dataUpdateAvailable = Boolean(syncStatus?.availableVersion && syncStatus.availableVersion > syncStatus.dataVersion);
  const showDataUpdateNotice = dataUpdateAvailable || syncStatus?.state === "syncing" || syncStatus?.state === "pending";
  const appUpdateState = syncStatus?.appUpdate ?? "idle";
  const appUpdateProgress = syncStatus?.appUpdateProgress ?? null;
  const showAppUpdateNotice = appUpdateState !== "idle";
  const closeFlowHasAppUpdate = appUpdateState !== "idle";
  const projectionLocked = !projectionView && state.mode === "CONTENT";
  const songScreenLocked = projectionLocked && libraryMode === "songs";
  const bibleSingleProjection = projectionLocked && state.contentType === "bible" && state.bibleVerseNumbers.length === 1;
  const bibleMultiProjection = projectionLocked && state.contentType === "bible" && state.bibleVerseNumbers.length > 1;
  const bibleFiltersLocked = projectionLocked && state.contentType === "bible";
  const operatorPanelLocked = songScreenLocked || (libraryMode === "bible" && bibleMultiProjection);
  const selectedSlideIndex = selectedSong
    ? Math.max(0, selectedSong.slides.findIndex((slide) => slide.position === selectedPosition))
    : 0;
  const visibleSlides = selectedSong?.slides.slice(selectedSlideIndex, selectedSlideIndex + 1) ?? [];

  useEffect(() => {
    if (projectionView) return;
    return window.projectionApp.onRequestCloseConfirmation(() => setCloseConfirmationOpen(true));
  }, [projectionView]);

  useEffect(() => {
    if (!closeAfterAppUpdateDownload || appUpdateState !== "ready") return;
    const timer = window.setTimeout(() => {
      setCloseAfterAppUpdateDownload(false);
      setCloseConfirmationOpen(false);
      void window.projectionApp.confirmClose(true);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [closeAfterAppUpdateDownload, appUpdateState]);

  function respondToCloseConfirmation(shouldClose: boolean) {
    if (!shouldClose) {
      setCloseAfterAppUpdateDownload(false);
      setAppUpdateCloseError(false);
      setCloseConfirmationOpen(false);
      void window.projectionApp.confirmClose(false);
      return;
    }
    if (closeFlowHasAppUpdate && appUpdateState !== "ready") {
      setAppUpdateCloseError(false);
      setCloseAfterAppUpdateDownload(true);
      if (appUpdateState === "available") void downloadApplicationUpdate(true);
      return;
    }
    setCloseConfirmationOpen(false);
    void window.projectionApp.confirmClose(shouldClose);
  }

  async function retryInitialSync() {
    setRetryingSync(true);
    try { setSyncStatus(await window.projectionApp.retrySync()); }
    finally { setRetryingSync(false); }
  }

  async function updateLibrary() {
    setRetryingSync(true);
    try { setSyncStatus(await window.projectionApp.retrySync()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível atualizar a biblioteca."); }
    finally { setRetryingSync(false); }
  }

  async function downloadApplicationUpdate(forClosing = false) {
    try { setSyncStatus(await window.projectionApp.downloadAppUpdate()); }
    catch (reason) {
      if (forClosing) {
        setCloseAfterAppUpdateDownload(false);
        setAppUpdateCloseError(true);
      }
      setError(reason instanceof Error ? reason.message : "Não foi possível baixar a atualização do app.");
    }
  }

  useEffect(() => {
    function handleKeyboard(event: KeyboardEvent) {
      if (event.key === "Escape" && closeConfirmationOpen) {
        event.preventDefault();
        respondToCloseConfirmation(false);
        return;
      }
      if (event.key === "Escape" && (backgroundModalOpen || fontModalOpen)) {
        event.preventDefault();
        setBackgroundModalOpen(false);
        setFontModalOpen(false);
        return;
      }
      if (event.key === "Escape" && state.mode === "CONTENT") {
        event.preventDefault();
        void window.projectionApp.standby();
        return;
      }
      if (state.mode === "CONTENT" && event.key === "ArrowRight") {
        event.preventDefault();
        moveStanza(1);
        return;
      }
      if (state.mode === "CONTENT" && event.key === "ArrowLeft") {
        event.preventDefault();
        moveStanza(-1);
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']")
      )) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        moveStanza(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        moveStanza(-1);
      }
    }
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, [selectedSong, selectedPosition, state.mode, state.contentType, state.songId, backgroundModalOpen, fontModalOpen, closeConfirmationOpen]);

  async function selectSong(id: string) {
    try {
      const song = await window.projectionApp.getSong(id);
      setSelectedSong(song);
      setSelectedPosition(1);
      setError(song ? "" : "Este louvor não foi encontrado na base local.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir o louvor.");
    }
  }

  function addSongToPlaylist(song: SongSummary) {
    setPlaylist((current) => current.some((item) => item.id === song.id) ? current : [...current, song]);
    setSelectedPlaylistSongId(song.id);
  }

  function removeSongFromPlaylist(id: string) {
    setPlaylist((current) => current.filter((item) => item.id !== id));
    if (selectedPlaylistSongId === id) setSelectedPlaylistSongId(null);
    if (selectedSong?.id === id) setSelectedSong(null);
  }

  function clearPlaylist() {
    setPlaylist([]);
    setSelectedPlaylistSongId(null);
    setSelectedSong(null);
    setSelectedPosition(1);
  }

  function showToast(message: string) {
    setToastMessage(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(""), 2000);
  }

  async function projectBibleVerse(startVerse: number, replaceSingleLiveVerse = false) {
    if (!bibleChapter) return;
    const canReplaceSingleLiveVerse = replaceSingleLiveVerse && bibleSingleProjection;
    if (projectionLocked && !canReplaceSingleLiveVerse) {
      showToast(state.contentType === "song"
        ? "Há um louvor projetado. Volte ao lobby (Esc) para projetar a Bíblia."
        : "Uma passagem múltipla está projetada. Pressione Esc para voltar ao lobby.");
      return;
    }
    const count = canReplaceSingleLiveVerse ? 1 : multiSelectionEnabled ? selectedVerseCount : 1;
    if (startVerse + count - 1 > bibleChapter.verses.length) return;
    const verses = Array.from({ length: count }, (_, index) => startVerse + index);
    chooseBibleVerse(startVerse);
    setSelectedVerseCount(count as 1 | 2 | 3);
    if (canReplaceSingleLiveVerse) setMultiSelectionEnabled(false);
    try {
      await window.projectionApp.showBibleVerses(bibleChapter.book.id, bibleChapter.chapter, verses);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível projetar esta passagem.");
    }
  }

  async function projectSlide(position: number) {
    if (state.mode === "CONTENT") {
      showToast("Já existe uma projeção ativa. Pressione Esc para voltar ao lobby.");
      return;
    }
    const slide = selectedSong?.slides.find((item) => item.position === position);
    if (!slide) return;
    try {
      await window.projectionApp.showSongSlide(selectedSong!.id, position);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível projetar esta estrofe.");
    }
  }

  async function startSongProjection(songIdOverride?: string) {
    if (state.mode === "CONTENT") {
      showToast("Já existe uma projeção ativa. Pressione Esc para voltar ao lobby.");
      return;
    }
    const songId = songIdOverride ?? selectedPlaylistSongId ?? selectedSong?.id;
    if (!songId) return;
    try {
      const song = selectedSong?.id === songId ? selectedSong : await window.projectionApp.getSong(songId);
      if (!song) return;
      setSelectedSong(song);
      setSelectedPosition(1);
      await window.projectionApp.showSongSlide(song.id, 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível iniciar a projeção do louvor.");
    }
  }

  function moveStanza(direction: -1 | 1) {
    if (state.mode === "CONTENT") {
      void window.projectionApp.navigateLive(direction);
      return;
    }
    if (!selectedSong) return;
    const currentIndex = Math.max(0, selectedSong.slides.findIndex((slide) => slide.position === selectedPosition));
    const nextIndex = Math.max(0, Math.min(selectedSong.slides.length - 1, currentIndex + direction));
    setSelectedPosition(selectedSong.slides[nextIndex]?.position ?? 1);
  }

  async function chooseSearchedSong(song: SongSummary) {
    addSongToPlaylist(song);
    setQuery("");
    await selectSong(song.id);
  }

  function chooseBibleVerse(verse: number) {
    setSelectedVerse(verse);
    setDraftVerse(String(verse));
    if (bibleChapter && verse + selectedVerseCount - 1 > bibleChapter.verses.length) {
      setSelectedVerseCount(1);
    }
  }

  async function selectSlideBackground(source: "church" | "blue-night" | "blue-ocean" | "blue-deep" | "windows") {
    try {
      setState(await window.projectionApp.setSlideBackground(source));
      setBackgroundModalOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar o fundo dos slides.");
    }
  }

  async function chooseCustomSlideBackground() {
    try {
      setState(await window.projectionApp.chooseBackground());
      setBackgroundModalOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível carregar a imagem escolhida.");
    }
  }

  async function selectProjectionFont(font: ProjectionState["projectionFont"]) {
    try {
      setState(await window.projectionApp.setProjectionFont(font));
      setFontModalOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar a fonte da projeção.");
    }
  }

  if (projectionView) {
    return (
      <main className="projection-screen">
        <ProjectionCanvas state={state} />
      </main>
    );
  }

  if (firstSyncIncomplete) {
    const percent = syncStatus?.progressPercent;
    const offline = syncStatus?.state === "offline";
    return <main className="first-sync-screen">
      <section className="first-sync-card" aria-live="polite">
        <div className="first-sync-symbol">✳</div>
        <p className="eyebrow">PROJEÇÃO IGREJA</p>
        <h1>Preparando este dispositivo</h1>
        <p className="first-sync-copy">Na primeira abertura, baixamos e conferimos a biblioteca completa. O app ficará pronto assim que os dados estiverem disponíveis.</p>
        <div className="first-sync-stage">
          <span className={offline ? "first-sync-indicator offline" : "first-sync-indicator"} />
          <span>{offline ? "Sem conexão com a biblioteca" : SYNC_PHASES[syncStatus?.phase ?? "connecting"]}</span>
          {percent !== null && percent !== undefined && <strong>{percent}%</strong>}
        </div>
        <div className="first-sync-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined}>
          <span className={percent === null || percent === undefined ? "indeterminate" : ""} style={percent == null ? undefined : { width: `${percent}%` }} />
        </div>
        {offline && <><p className="first-sync-help">Conecte-se à internet para concluir a configuração inicial.</p><button className="first-sync-retry" disabled={retryingSync} onClick={() => void retryInitialSync()}>{retryingSync ? "Tentando novamente…" : "Tentar novamente"}</button></>}
      </section>
    </main>;
  }

  return (
    <main className={`operator-app${libraryMode === "bible" ? " bible-mode" : ""}`}>
      <header className="topbar">
        <div className="brand"><span className="brand-symbol">✳</span><span>PROJEÇÃO<span className="brand-light"> IGREJA</span></span></div>
        <nav className="top-nav" aria-label="Biblioteca">
          <button className={`nav-item${libraryMode === "songs" ? " active" : ""}`} disabled={projectionLocked} onClick={() => setLibraryMode("songs")}><span>♫</span> Louvores <span className="nav-count">{bootstrap?.songCount ?? "—"}</span>{projectionLocked && <span className="nav-lock">🔒</span>}</button>
          <button className={`nav-item${libraryMode === "bible" ? " active" : ""}`} onClick={() => setLibraryMode("bible")}><span>▤</span> Bíblia <span className="nav-count">{bootstrap?.books.length ?? 66}</span></button>
        </nav>
        <div className="topbar-status">
          <div className="live-indicator"><span className="live-dot" />{state.text ? "CONTEÚDO AO VIVO" : "EM ESPERA"}</div>
        </div>
      </header>
      {toastMessage && <div className="operator-toast" role="status">{toastMessage}</div>}
      {(showDataUpdateNotice || showAppUpdateNotice) && <aside className="updates-corner" aria-live="polite">
        {showDataUpdateNotice && <section className="update-card data-update-card">
          <div className="update-card-copy">
            <strong>{syncStatus?.state === "pending" ? "Biblioteca pronta para aplicar" : syncStatus?.state === "syncing" ? "Atualizando a biblioteca" : "Atualização da biblioteca disponível"}</strong>
            <span>{syncStatus?.state === "pending" ? "Será aplicada ao voltar ao lobby." : syncStatus?.state === "syncing" ? SYNC_PHASES[syncStatus.phase ?? "connecting"] : "Baixe os dados novos em segundo plano."}</span>
          </div>
          {syncStatus?.state === "syncing" || syncStatus?.state === "pending" ? <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={syncStatus.progressPercent ?? undefined}>
            <span className={syncStatus.progressPercent == null ? "indeterminate" : ""} style={syncStatus.progressPercent == null ? undefined : { width: `${syncStatus.progressPercent}%` }} />
          </div> : <button className="update-action" disabled={retryingSync} onClick={() => void updateLibrary()}>{retryingSync ? "Iniciando…" : "Atualizar dados"}</button>}
          {syncStatus?.state === "syncing" && syncStatus.progressPercent != null && <small>{syncStatus.progressPercent}%</small>}
        </section>}
        {showAppUpdateNotice && <section className="update-card app-update-card">
          <div className="update-card-copy">
            <strong>{appUpdateState === "available" ? "Nova versão do app disponível" : appUpdateState === "downloading" ? "Baixando atualização do app" : "Nova versão pronta para instalar"}</strong>
            <span>{appUpdateState === "available" ? "Baixe quando quiser; a instalação acontece ao fechar o app." : appUpdateState === "downloading" ? "O app continua funcionando. A instalação será ao fechar." : "A atualização será instalada quando você fechar o app."}</span>
          </div>
          {appUpdateState === "available" ? <button className="update-action" onClick={() => void downloadApplicationUpdate()}>Baixar atualização</button> : <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={appUpdateProgress ?? (appUpdateState === "ready" ? 100 : undefined)}>
            <span className={appUpdateProgress == null && appUpdateState !== "ready" ? "indeterminate" : ""} style={appUpdateProgress == null && appUpdateState !== "ready" ? undefined : { width: `${appUpdateProgress ?? 100}%` }} />
          </div>}
          {appUpdateState === "downloading" && appUpdateProgress != null && <small>{appUpdateProgress}%</small>}
        </section>}
      </aside>}
      <div className={`workspace${operatorPanelLocked ? " projection-locked" : ""}`}>
        <aside className="sidebar">
          {libraryMode === "songs" && <>
          <div className="playlist-heading"><div><p className="section-label">SEQUÊNCIA</p><h2>Lista de reprodução</h2></div><span className="playlist-heading-trailing">{songScreenLocked && <span className="lock-indicator" title="Lista de louvores bloqueada durante a projeção">🔒</span>}<button className="playlist-clear" disabled={playlist.length === 0 || projectionLocked} onClick={clearPlaylist} title={projectionLocked ? "Volte ao lobby para alterar a lista" : "Apagar todos os louvores da lista"}>Limpar</button><span className="playlist-count">{playlist.length}</span></span></div>
          <div className="playlist-list" aria-label="Lista de reprodução">
              {playlist.map((song, index) => <div className={`playlist-item${selectedPlaylistSongId === song.id ? " selected" : ""}${projectionLocked ? " locked" : ""}`} key={song.id} aria-disabled={projectionLocked} onClick={() => { if (projectionLocked) return; setSelectedPlaylistSongId(song.id); void selectSong(song.id); }} onDoubleClick={() => { if (projectionLocked) showToast("Não é possível trocar a lista durante uma projeção. Pressione Esc para voltar ao lobby."); }} title={projectionLocked ? "Lista bloqueada até voltar ao lobby (Esc)" : "Clique para abrir as estrofes"}>
                <span className="playlist-index">{String(index + 1).padStart(2, "0")}</span>
                <span className="playlist-copy"><strong>{song.title}</strong><small>{isGroupSong(song.title) ? "Grupo de Louvor" : `Louvor ${String(song.number).padStart(2, "0")}`}</small></span>
                <button className="song-queue-project" disabled={projectionLocked} title="Projetar este louvor desde a estrofe 1" onClick={(event) => { event.stopPropagation(); void startSongProjection(song.id); }}><span className="play-pulse">▶</span></button>
                <button className="playlist-remove" aria-label={`Remover ${song.title} da lista`} disabled={projectionLocked} onClick={(event) => { event.stopPropagation(); removeSongFromPlaylist(song.id); }}>×</button>
              </div>)}
              {playlist.length === 0 && <p className="playlist-empty">Selecione louvores na biblioteca para montar a sequência.</p>}
          </div>
          <div className="sidebar-bottom"><span className="connection-dot" />BASE LOCAL CONECTADA</div>
          </>}
        </aside>

        <section className={`library-panel${libraryMode === "bible" ? " bible-panel" : ""}`}>
          <div className="eyebrow">PAINEL DO OPERADOR</div>
          <h1>{libraryMode === "songs" ? "Louvores" : "Bíblia"}</h1>
          <p className="intro">{libraryMode === "songs" ? "Busque um louvor e escolha uma sugestão para ver a prévia das estrofes." : "Escolha livro, capítulo e versículo. Use ▶ ao lado do versículo para projetar."}</p>
          {libraryMode === "songs" ? <>
          <div className="search-area">
            <label className="search-box">
              <span>⌕</span>
              <input
                value={query}
                disabled={projectionLocked}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar por número, título ou trecho da letra"
                aria-label="Buscar louvor por número, título ou trecho da letra"
              />
              {!projectionLocked && <kbd>⌕</kbd>}
              {projectionLocked && <span className="search-lock" title="Busca bloqueada durante a projeção">🔒</span>}
            </label>
            {query.trim() && !projectionLocked && <section className="song-results" aria-label="Sugestões de louvores">
              {searchedQuery !== query.trim() ? <p className="no-results">Buscando…</p> : <>
                <div className="results-heading">{songs.length} {songs.length === 1 ? "RESULTADO" : "RESULTADOS"}</div>
                {songs.map((song) => (
                  <button className={`song-result${playlist.some((item) => item.id === song.id) ? " selected" : ""}`} key={song.id} onClick={() => void chooseSearchedSong(song)}>
                    {!isGroupSong(song.title) && <span className="song-number">{String(song.number).padStart(2, "0")}</span>}
                    <span className="song-result-copy"><span className="song-result-title">{song.title}</span><span className="song-slide-count">{song.slide_count} estrofes</span></span>
                    {playlist.some((item) => item.id === song.id) && <span className="song-added-mark" aria-label="Adicionado à lista">✓</span>}
                  </button>
                ))}
                {songs.length === 0 && <p className="no-results">Nenhum louvor encontrado.</p>}
              </>}
            </section>}
          </div>
          <div className="song-browser">
            <section className="song-detail" aria-label="Estrofes do louvor selecionado">
              {selectedSong ? (
                <>
                  <div className="song-detail-heading">
                    <div className="song-detail-titleblock">
                      <div className="song-detail-meta"><div className="eyebrow">{isGroupSong(selectedSong.title) ? "GRUPO DE LOUVOR" : `LOUVOR ${String(selectedSong.number).padStart(2, "0")}`}</div></div>
                      <h2>{selectedSong.title}</h2>
                    </div>
                  </div>
                  <div className="stanza-list">
                    {visibleSlides.map((slide) => <StanzaPreviewCard key={slide.position} slide={slide} selected={selectedPosition === slide.position} onSelect={() => setSelectedPosition(slide.position)} onProject={() => void projectSlide(slide.position)} />)}
                  </div>
                  <div className="stanza-pager" aria-label="Navegação das estrofes">
                    <button className="stanza-arrow" aria-label="Estrofe anterior" disabled={selectedSlideIndex === 0} onClick={() => moveStanza(-1)}>‹</button>
                    <span className="stanza-counter" aria-live="polite"><strong>{selectedSlideIndex + 1}</strong><span>de</span><strong>{selectedSong.slides.length}</strong></span>
                    <button className="stanza-arrow" aria-label="Próxima estrofe" disabled={selectedSlideIndex >= selectedSong.slides.length - 1} onClick={() => moveStanza(1)}>›</button>
                  </div>
                </>
              ) : (
                <div className="choose-song"><div className="empty-icon">♫</div><h2>Selecione um louvor</h2><p>As divisões de estrofe seguem os slides da coletânea oficial.</p></div>
              )}
            </section>
          </div>
          </> : <div className="bible-browser">
            <div className="bible-controls">
              <label className={`bible-filter-card${draftBookId !== selectedBookId ? " is-pending" : ""}`}><span>Livro</span><select disabled={bibleFiltersLocked} value={draftBookId} onChange={(event) => setDraftBookId(event.target.value)} onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                const bookId = event.currentTarget.value;
                setSelectedBookId(bookId);
                setDraftBookId(bookId);
                setChapterNumber(1);
                setDraftChapterNumber("1");
                setSelectedVerse(1);
                setDraftVerse("1");
                setSelectedVerseCount(1);
                setMultiSelectionEnabled(false);
                setPendingBibleFocus("chapter");
              }} onBlur={() => setDraftBookId(selectedBookId)}>
                {(bootstrap?.books ?? []).map((book) => <option key={book.id} value={book.id}>{book.name}</option>)}
              </select></label>
              <label className={`bible-filter-card${Number(draftChapterNumber) !== chapterNumber ? " is-pending" : ""}`}><span>Capítulo</span><input disabled={bibleFiltersLocked} ref={chapterFilterRef} inputMode="numeric" value={draftChapterNumber} onChange={(event) => setDraftChapterNumber(event.target.value.replace(/\D/g, ""))} onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                const parsed = Number.parseInt(event.currentTarget.value, 10);
                const chapter = Math.max(1, Math.min(bibleChapter?.chapterCount ?? 1, Number.isFinite(parsed) ? parsed : 1));
                setChapterNumber(chapter);
                setDraftChapterNumber(String(chapter));
                setSelectedVerse(1);
                setDraftVerse("1");
                setSelectedVerseCount(1);
                setMultiSelectionEnabled(false);
                setPendingBibleFocus("verse");
              }} onBlur={() => setDraftChapterNumber(String(chapterNumber))} onFocus={(event) => event.currentTarget.select()} /></label>
              <label className={`bible-filter-card${Number(draftVerse) !== selectedVerse ? " is-pending" : ""}`}><span>Versículo {bibleFiltersLocked && <span className="bible-filter-lock" title="Filtro bloqueado durante a projeção">🔒</span>}</span><input disabled={bibleFiltersLocked} ref={verseFilterRef} inputMode="numeric" value={draftVerse} onChange={(event) => setDraftVerse(event.target.value.replace(/\D/g, ""))} onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                const parsed = Number.parseInt(event.currentTarget.value, 10);
                const verse = Math.max(1, Math.min(bibleChapter?.verses.length ?? 1, Number.isFinite(parsed) ? parsed : 1));
                chooseBibleVerse(verse);
              }} onBlur={() => setDraftVerse(String(selectedVerse))} onFocus={(event) => event.currentTarget.select()} /></label>
            </div>
            <div className="bible-selection-tools">
              <button className={multiSelectionEnabled ? "selected" : ""} disabled={bibleFiltersLocked} onClick={() => { setMultiSelectionEnabled(!multiSelectionEnabled); setSelectedVerseCount(1); }}>
                {multiSelectionEnabled ? "Fechar multisseleção" : "Ativar multisseleção"}
              </button>
              {multiSelectionEnabled && <>
                <span>Selecionar junto:</span>
                <button className={selectedVerseCount === 2 ? "selected" : ""} disabled={bibleFiltersLocked || !bibleChapter || selectedVerse >= bibleChapter.verses.length} onClick={() => setSelectedVerseCount(2)}>2 versículos</button>
                <button className={selectedVerseCount === 3 ? "selected" : ""} disabled={bibleFiltersLocked || !bibleChapter || selectedVerse + 1 >= bibleChapter.verses.length} onClick={() => setSelectedVerseCount(3)}>3 versículos</button>
              </>}
            </div>
            <div className="bible-verse-list" aria-label="Versículos do capítulo" ref={bibleVerseListRef}>
              {(bibleChapter?.verses ?? []).map((verse) => <article className={`bible-verse${multiSelectionEnabled ? (verse.verse >= selectedVerse && verse.verse < selectedVerse + selectedVerseCount ? " selected" : "") : (verse.verse === selectedVerse ? " selected" : "")}`} data-verse={verse.verse} key={verse.verse} onClick={() => chooseBibleVerse(verse.verse)} onDoubleClick={() => {
                if (bibleSingleProjection) void projectBibleVerse(verse.verse, true);
                else if (state.mode === "CONTENT" && state.contentType === "song") showToast("Há um louvor projetado. Volte ao lobby (Esc) para projetar a Bíblia.");
                else if (bibleMultiProjection) showToast("A passagem múltipla está projetada. Pressione Esc para voltar ao lobby.");
              }} title={bibleSingleProjection ? "Dê dois cliques para trocar o versículo projetado" : "Selecione e use o botão ▶ para projetar"}>
                <span className="bible-verse-number">{verse.verse}</span><p>{verse.text}</p>
                {!projectionLocked ? <button className="bible-verse-project" disabled={multiSelectionEnabled && verse.verse + selectedVerseCount - 1 > (bibleChapter?.verses.length ?? 0)} aria-label={`Projetar versículo${multiSelectionEnabled && selectedVerseCount > 1 ? `s ${verse.verse} a ${verse.verse + selectedVerseCount - 1}` : ` ${verse.verse}`}`} title={`Projetar ${multiSelectionEnabled && selectedVerseCount > 1 ? `${selectedVerseCount} versículos a partir do ${verse.verse}` : `versículo ${verse.verse}`}`} onClick={(event) => { event.stopPropagation(); void projectBibleVerse(verse.verse); }}><span className="play-pulse">▶</span></button> : <span className="bible-verse-action-placeholder" aria-hidden="true" />}
              </article>)}
            </div>
          </div>}
          {error && <p className="error-banner">{error}</p>}
        </section>

        <aside className="live-panel">
          <div className="panel-heading"><div><div className="eyebrow">SAÍDA</div><h2>Projeção ao vivo</h2></div><div className="projection-appearance-actions"><button className="background-button" title="Escolher o fundo usado nos slides projetados" onClick={() => setBackgroundModalOpen(true)}>Imagem de fundo</button><button className="background-button" title="Escolher a fonte dos slides projetados" onClick={() => setFontModalOpen(true)}>Fontes</button></div></div>
          <div className="preview-frame">
            <ProjectionCanvas state={state} />
            {projectionLocked && <div className="preview-lock-message"><span>🔒</span> {state.contentType === "song" ? "Louvor ativo · Bíblia em preparo" : bibleMultiProjection ? "Passagem múltipla ativa · Esc para liberar" : "Versículo ativo · duplo clique para trocar"}</div>}
          </div>
          <div className="display-status">
            <span className={displays.length > 1 ? "connection-dot" : "warning-dot"} />
            {displays.length > 1 ? `${displays.length} monitores detectados` : "Conecte um segundo monitor para projetar"}
          </div>
          <p className="background-status">Fundo dos slides: {state.slideBackgroundSource === "church" ? "Padrão da igreja" : state.slideBackgroundSource === "blue-night" ? "Azul noturno" : state.slideBackgroundSource === "blue-ocean" ? "Azul oceano" : state.slideBackgroundSource === "blue-deep" ? "Azul profundo" : state.slideBackgroundSource === "windows" ? "Papel de parede do Windows" : "Imagem personalizada"}</p>
          <button className="standby-button" onClick={() => window.projectionApp.standby()}>Voltar ao lobby <kbd>Esc</kbd></button>
          <p className="keyboard-hint">← → navegar pelo conteúdo projetado</p>
          <p className="privacy-note">OFFLINE&nbsp; · &nbsp;CONTEÚDO ARMAZENADO NO DISPOSITIVO</p>
        </aside>
      </div>
      {backgroundModalOpen && <div className="background-modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setBackgroundModalOpen(false); }}>
        <section className="background-modal" role="dialog" aria-modal="true" aria-labelledby="background-modal-title">
          <div className="background-modal-heading"><div><div className="eyebrow">APARÊNCIA DOS SLIDES</div><h2 id="background-modal-title">Escolha o fundo da projeção</h2><p>Essa escolha vale somente para os slides. A tela de espera permanece igual.</p></div><button className="modal-close" aria-label="Fechar" onClick={() => setBackgroundModalOpen(false)}>×</button></div>
          <div className="background-options">
            <button className={`background-option${state.slideBackgroundSource === "church" ? " selected" : ""}`} onClick={() => void selectSlideBackground("church")}>
              <span className="background-option-preview" style={backgroundStyle(state.songBackgroundDataUrl)}><span>ICM</span>{state.brandWatermarkDataUrl && <img className="background-option-watermark" src={state.brandWatermarkDataUrl} alt="" />}</span>
              <span className="background-option-copy"><strong>Padrão da igreja</strong><small>Fundo azul oficial da igreja</small></span>
              <span className="background-option-check">{state.slideBackgroundSource === "church" ? "✓" : ""}</span>
            </button>
            {([
              ["blue-night", "Azul noturno", "Azul escuro com degradê suave"],
              ["blue-ocean", "Azul oceano", "Azul médio inspirado no mar"],
              ["blue-deep", "Azul profundo", "Azul intenso com contraste alto"],
            ] as const).map(([source, title, description]) => <button key={source} className={`background-option${state.slideBackgroundSource === source ? " selected" : ""}`} onClick={() => void selectSlideBackground(source)}>
              <span className={`background-option-preview slide-theme-${source}`}><span>ICM</span>{state.brandWatermarkDataUrl && <img className="background-option-watermark" src={state.brandWatermarkDataUrl} alt="" />}</span>
              <span className="background-option-copy"><strong>{title}</strong><small>{description}</small></span>
              <span className="background-option-check">{state.slideBackgroundSource === source ? "✓" : ""}</span>
            </button>)}
            <button className={`background-option${state.slideBackgroundSource === "windows" ? " selected" : ""}`} disabled={!state.backgroundDataUrl} onClick={() => void selectSlideBackground("windows")}>
              <span className="background-option-preview" style={backgroundStyle(state.backgroundDataUrl)}><span>DESKTOP</span>{state.brandWatermarkDataUrl && <img className="background-option-watermark" src={state.brandWatermarkDataUrl} alt="" />}</span>
              <span className="background-option-copy"><strong>Papel de parede do dispositivo</strong><small>Usa o fundo atual do Windows</small></span>
              <span className="background-option-check">{state.slideBackgroundSource === "windows" ? "✓" : ""}</span>
            </button>
            <button className={`background-option${state.slideBackgroundSource === "custom" ? " selected" : ""}`} onClick={() => void chooseCustomSlideBackground()}>
              <span className="background-option-preview custom-background-preview" style={state.slideBackgroundSource === "custom" ? backgroundStyle(state.slideBackgroundDataUrl) : undefined}><span>＋</span>{state.brandWatermarkDataUrl && <img className="background-option-watermark" src={state.brandWatermarkDataUrl} alt="" />}</span>
              <span className="background-option-copy"><strong>Escolher uma imagem</strong><small>{state.slideBackgroundSource === "custom" ? "Clique para trocar a imagem personalizada" : "Selecione uma imagem deste dispositivo"}</small></span>
              <span className="background-option-check">{state.slideBackgroundSource === "custom" ? "✓" : ""}</span>
            </button>
          </div>
          <div className="background-modal-footer"><span>O fundo escolhido será usado em louvores e passagens bíblicas.</span><button onClick={() => setBackgroundModalOpen(false)}>Fechar</button></div>
        </section>
      </div>}
      {fontModalOpen && <div className="background-modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setFontModalOpen(false); }}>
        <section className="background-modal font-modal" role="dialog" aria-modal="true" aria-labelledby="font-modal-title">
          <div className="background-modal-heading"><div><div className="eyebrow">APARÊNCIA DOS SLIDES</div><h2 id="font-modal-title">Escolha a fonte</h2><p>A fonte selecionada aparece igual na prévia e na tela de projeção.</p></div><button className="modal-close" aria-label="Fechar" onClick={() => setFontModalOpen(false)}>×</button></div>
          <div className="projection-font-options">{([
            ["Segoe UI", "Padrão", "Fonte atual do aplicativo"],
            ["Arial", "Arial", "Simples e familiar"],
            ["Verdana", "Verdana", "Traços abertos para leitura à distância"],
            ["Trebuchet MS", "Trebuchet", "Formas arredondadas e claras"],
            ["Georgia", "Georgia", "Estilo serifado"],
          ] as const).map(([font, label, description]) => <button key={font} className={`projection-font-option${state.projectionFont === font ? " selected" : ""}`} onClick={() => void selectProjectionFont(font)}>
            <span className="projection-font-sample" style={{ fontFamily: `'${font}', sans-serif` }}>{"Louvores e Bíblia"}</span><span className="projection-font-copy"><strong>{label}</strong><small>{description}</small></span><span className="background-option-check">{state.projectionFont === font ? "✓" : ""}</span>
          </button>)}</div>
          <div className="background-modal-footer"><span>A escolha fica salva neste dispositivo e vale para louvores e Bíblia.</span><button onClick={() => setFontModalOpen(false)}>Fechar</button></div>
        </section>
      </div>}
      <footer className="statusbar">
        <span>{bootstrap ? `${bootstrap.books.length} livros bíblicos · ${bootstrap.verseCount.toLocaleString("pt-BR")} versículos` : "Carregando banco local…"}</span>
        <span>{bootstrap ? `${bootstrap.songCount} louvores · ${bootstrap.songSlides.toLocaleString("pt-BR")} estrofes` : ""}</span>
      </footer>
      {closeConfirmationOpen && <div className="close-confirm-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) respondToCloseConfirmation(false); }}>
        <section className="close-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="close-confirm-title" aria-describedby="close-confirm-description">
          <div className="close-confirm-icon" aria-hidden="true">{closeFlowHasAppUpdate ? "⇩" : "⏻"}</div>
          <p className="eyebrow">{closeFlowHasAppUpdate ? "ATUALIZAÇÃO DO APLICATIVO" : "ENCERRAR A SESSÃO"}</p>
          <h2 id="close-confirm-title">
            {closeAfterAppUpdateDownload
              ? appUpdateState === "ready" ? "Download concluído" : "Baixando antes de fechar…"
              : appUpdateState === "available" ? "Atualizar o aplicativo?"
                : appUpdateState === "downloading" ? "Atualização em andamento"
                  : appUpdateState === "ready" ? "Instalar atualização?" : "Fechar o Projeção Igreja?"}
          </h2>
          <p id="close-confirm-description">
            {closeAfterAppUpdateDownload
              ? appUpdateState === "ready"
                ? "A atualização foi baixada. O instalador vai iniciar agora."
                : "Mantenha a internet conectada. O app só fechará depois que o download terminar."
              : appUpdateState === "available"
                ? appUpdateCloseError
                  ? "Não foi possível baixar a atualização. Verifique a internet e tente novamente."
                  : "Ao confirmar, o app mostra o progresso do download e só fecha para instalar quando terminar. Mantenha a internet conectada."
                : appUpdateState === "downloading"
                  ? "O download já está em andamento. Confirme para fechar e instalar quando ele terminar."
                  : appUpdateState === "ready"
                    ? "A atualização já foi baixada e será instalada ao fechar o app."
                    : "A tela de projeção também será encerrada."}
          </p>
          {closeAfterAppUpdateDownload && <div className="close-update-progress">
            <div className="update-progress" role="progressbar" aria-label="Download da atualização do aplicativo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={appUpdateProgress ?? (appUpdateState === "ready" ? 100 : undefined)}>
              <span className={appUpdateProgress == null && appUpdateState !== "ready" ? "indeterminate" : ""} style={appUpdateProgress == null && appUpdateState !== "ready" ? undefined : { width: `${appUpdateProgress ?? 100}%` }} />
            </div>
            <small>{appUpdateState === "ready" ? "100%" : appUpdateProgress == null ? "Preparando download…" : `${appUpdateProgress}%`}</small>
          </div>}
          <div className="close-confirm-actions">
            <button className="close-confirm-cancel" onClick={() => respondToCloseConfirmation(false)}>{closeAfterAppUpdateDownload ? "Continuar usando" : closeFlowHasAppUpdate ? "Não, continuar" : "Continuar usando"}</button>
            <button className="close-confirm-accept" disabled={closeAfterAppUpdateDownload && appUpdateState !== "ready"} onClick={() => respondToCloseConfirmation(true)}>
              {closeAfterAppUpdateDownload ? appUpdateState === "ready" ? "Instalando…" : "Aguardando download…"
                : appUpdateState === "available" ? "Sim, atualizar"
                  : appUpdateState === "downloading" ? "Sim, fechar após baixar"
                    : appUpdateState === "ready" ? "Sim, fechar e instalar" : "Fechar aplicativo"}
            </button>
          </div>
        </section>
      </div>}
    </main>
  );
}
