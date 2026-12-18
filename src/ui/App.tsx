import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import packageInfo from "../../package.json";
import appIconUrl from "../../build/icon.png";
import { PersonalSlidesPanel } from "./PersonalSlidesPanel";
import type { PersonalPresentation } from "./PersonalSlideRenderer";

const PersonalSlideRenderer = lazy(() => import("./PersonalSlideRenderer").then((module) => ({ default: module.PersonalSlideRenderer })));

type Bootstrap = Awaited<ReturnType<typeof window.projectionApp.bootstrap>>;

function backgroundStyle(backgroundDataUrl: string | null, cropChurchFrame = false) {
  return backgroundDataUrl ? {
    backgroundImage: `url("${backgroundDataUrl}")`,
    backgroundSize: cropChurchFrame ? "108% 108%" : "cover",
    backgroundPosition: "center",
  } : undefined;
}

function isChorusLabel(line: string) {
  return /^CORO(?:\s*\(?\s*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)?)?$/i.test(line.trim());
}

function isRepeatMarker(text: string) {
  return /^\(?\s*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)?$/i.test(text.trim());
}

function isGroupSong(title: string) {
  return /^GL\s*-\s*/i.test(title);
}

function slideBackgroundLabel(source: ProjectionState["slideBackgroundSource"]) {
  if (source === "church") return "Padrão";
  if (source === "blue-night") return "Azul noturno";
  if (source === "blue-ocean") return "Azul oceano";
  return "Azul profundo";
}

function SongTextContent({ text, projected = false }: { text: string; projected?: boolean }) {
  const lines = text.split("\n");
  const isChorus = lines.some(isChorusLabel);
  return <span className={`song-text-lines${isChorus ? " is-chorus" : ""}${projected ? " projected-song-lines" : ""}`}>
    {lines.map((line, index) => {
      const normalized = line.trim().toLocaleUpperCase("pt-BR");
      const isInstrumental = normalized === "INSTRUMENTOS";
      const isMarker = isChorusLabel(normalized) || isInstrumental || normalized === "BIS" || isRepeatMarker(normalized);
      const markerClass = projected ? "projected-song-marker" : "song-text-marker";
      const noteClass = projected ? "projected-instrument-note" : "song-instrument-note";
      const segments = line.split(/(\[[HMT]\]|\([^()\r\n]+\))/gi);
      return <Fragment key={`${index}-${line}`}>{index > 0 && <br />}<span className={isMarker ? markerClass : "song-text-line"}>
        {isInstrumental && <span className={noteClass} aria-hidden="true">♪</span>}
        {segments.map((segment, segmentIndex) => {
          const isVoiceMarker = /^\[[HMT]\]$/i.test(segment);
          const isInlineRepeat = !isMarker && /^\(\s*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)$/i.test(segment);
          const isParenthetical = !isMarker && /^\([^()\r\n]+\)$/.test(segment) && !isInlineRepeat;
          if (isVoiceMarker) return <span className="song-voice-marker" key={`${segmentIndex}-${segment}`}>{segment}</span>;
          if (isInlineRepeat) return <span className="song-repeat-marker" key={`${segmentIndex}-${segment}`}>{segment}</span>;
          if (isParenthetical) return <span className="song-parenthetical-highlight" key={`${segmentIndex}-${segment}`}>{segment}</span>;
          return segment;
        })}
        {isInstrumental && <span className={noteClass} aria-hidden="true">♪</span>}
      </span></Fragment>;
    })}
  </span>;
}

function ProjectionCanvas({ state }: { state: ProjectionState }) {
  const live = state.mode === "CONTENT" && (state.contentType === "personal" ? Boolean(state.personalPresentationId) : Boolean(state.text));
  const standbyNotice = !live && state.mode === "STANDBY" && state.standbyMode === "notice" && state.standbyNoticeId && state.standbyNoticeFormat;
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
      let high = Number.parseFloat(getComputedStyle(text).fontSize);
      let low = Math.max(8, high * 0.22);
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

  return <div ref={canvasRef} className={`projection-canvas${state.contentType === "bible" ? " bible-projection" : ""}${state.contentType === "personal" || standbyNotice ? " personal-projection-canvas" : ""}${live ? ` slide-theme-${state.slideBackgroundSource}` : ""}`} style={{ ...backgroundStyle(background, live && state.slideBackgroundSource === "church" && state.contentType !== "personal"), "--projection-font-family": `'${state.projectionFont}', sans-serif` } as CSSProperties}>
    {standbyNotice && <Suspense fallback={<div className="personal-slide-message">Abrindo aviso de espera…</div>}><PersonalSlideRenderer key={`standby:${state.standbyNoticeId}:${state.standbyNoticeFormat}`} presentation={{ id: state.standbyNoticeId, name: state.standbyNoticeName ?? "Aviso de espera", format: state.standbyNoticeFormat }} slidePosition={state.standbyNoticePosition} /></Suspense>}
    {live && state.contentType === "personal" && state.personalPresentationId && state.personalPresentationFormat
      ? <Suspense fallback={<div className="personal-slide-message">Abrindo apresentação…</div>}><PersonalSlideRenderer key={`${state.personalPresentationId}:${state.personalPresentationFormat}`} presentation={{ id: state.personalPresentationId, name: state.personalPresentationName ?? "Apresentação", format: state.personalPresentationFormat }} slidePosition={state.slidePosition ?? 1} /></Suspense>
      : live ? <>
      {state.contentType === "song" && state.songTitle
        ? <div className="projected-title-strip"><span>LOUVOR</span><strong>{state.songNumber !== null ? `${String(state.songNumber).padStart(2, "0")} - ${state.songTitle}` : state.songTitle}</strong></div>
        : state.songTitle && <div className={`projected-heading${state.contentType === "bible" ? " bible-reference" : ""}`}>
        {state.songNumber !== null ? <>
          <span className="projected-song-prefix"><span className="projected-song-number">{String(state.songNumber).padStart(2, "0")}</span><span>-</span><span>{titleFirstWord}</span></span>
          {titleRemainder && <strong>{titleRemainder}</strong>}
        </> : <strong>{state.songTitle}</strong>}
      </div>}
      {state.contentType === "bible" ? <div ref={textRef} className="projected-text projected-verses">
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
    </> : null}
  </div>;
}

function TemplatesPanel({ state, onSelectTheme, onChooseNotice, onSetStandbyMode, onSetNoticePosition }: {
  state: ProjectionState;
  onSelectTheme: (source: ProjectionState["slideBackgroundSource"]) => void;
  onChooseNotice: () => void;
  onSetStandbyMode: (mode: ProjectionState["standbyMode"]) => void;
  onSetNoticePosition: (position: number, count: number) => void;
}) {
  const [noticePosition, setNoticePosition] = useState(state.standbyNoticePosition);
  const [noticeCount, setNoticeCount] = useState(state.standbyNoticeSlideCount);
  useEffect(() => { setNoticePosition(state.standbyNoticePosition); }, [state.standbyNoticeId, state.standbyNoticePosition]);
  useEffect(() => { setNoticeCount(state.standbyNoticeSlideCount); }, [state.standbyNoticeId, state.standbyNoticeSlideCount]);
  const themes = [
    { source: "church" as const, title: "Padrão ICM" },
    { source: "blue-night" as const, title: "Azul noturno" },
    { source: "blue-ocean" as const, title: "Azul oceano" },
    { source: "blue-deep" as const, title: "Azul profundo" },
  ];
  return <section className="templates-page">
    <header className="templates-page-heading"><div><div className="eyebrow">APARÊNCIA E TELA DE ESPERA</div><h2>Templates</h2><p>Escolha o fundo dos slides e defina o aviso que ficará na tela auxiliar durante a espera.</p></div></header>
    <section className="templates-section"><div className="templates-section-title"><div><h3>Temas de projeção</h3><p>A tarja vermelha com o título do louvor é fixa e aparece sobre qualquer tema.</p></div><span className="template-current">Ativo: {slideBackgroundLabel(state.slideBackgroundSource)}</span></div>
      <div className="templates-theme-grid">{themes.map((theme) => <button key={theme.source} className={`theme-gallery-card${state.slideBackgroundSource === theme.source ? " selected" : ""}`} onClick={() => onSelectTheme(theme.source)} title={`Usar ${theme.title}`}>
        <span className={`template-background-sample${theme.source === "church" ? " church-sample" : ` slide-theme-${theme.source}`}`}><b className="template-sample-label">{theme.source === "church" ? "PADRÃO ICM" : "AZUL"}</b>{state.brandWatermarkDataUrl && <img className="background-option-watermark" src={state.brandWatermarkDataUrl} alt="" />}</span>
        <span className="theme-gallery-card-label">{theme.title}</span>{state.slideBackgroundSource === theme.source && <b className="theme-selected-check" aria-label="Selecionado">✓</b>}
      </button>)}</div>
    </section>
    <section className="templates-section standby-template-section"><div className="templates-section-title"><div><h3>Template da tela de espera</h3><p>O aviso escolhido fica salvo neste dispositivo; o papel de parede do notebook continua disponível.</p></div><button className="personal-select-button" onClick={onChooseNotice}>Escolher aviso</button></div>
      <div className="template-choice-row">
        <button className={`template-choice${state.standbyMode === "wallpaper" ? " selected" : ""}`} onClick={() => onSetStandbyMode("wallpaper")}><span className="standby-wallpaper-sample">PAPEL DE PAREDE</span><strong>Papel de parede do notebook</strong></button>
        <button className={`template-choice${state.standbyMode === "notice" ? " selected" : ""}`} disabled={!state.standbyNoticeId} onClick={() => onSetStandbyMode("notice")}><span className="standby-notice-sample">AVISO</span><strong>{state.standbyNoticeName ?? "Nenhum aviso selecionado"}</strong></button>
      </div>
      {state.standbyNoticeId && state.standbyNoticeFormat && <div className="standby-notice-editor">
        <div className="standby-notice-preview"><PersonalSlideRenderer key={`template-notice:${state.standbyNoticeId}`} presentation={{ id: state.standbyNoticeId, name: state.standbyNoticeName ?? "Aviso", format: state.standbyNoticeFormat }} slidePosition={noticePosition} onSlideCount={(count) => { setNoticeCount(count); if (state.standbyNoticeSlideCount !== count) onSetNoticePosition(noticePosition, count); }} /></div>
        <div className="standby-notice-controls"><button disabled={noticePosition <= 1} onClick={() => { const next = Math.max(1, noticePosition - 1); setNoticePosition(next); onSetNoticePosition(next, noticeCount); }}>‹</button><span>Slide {noticePosition} de {noticeCount}</span><button disabled={noticePosition >= noticeCount} onClick={() => { const next = Math.min(noticeCount, noticePosition + 1); setNoticePosition(next); onSetNoticePosition(next, noticeCount); }}>›</button></div>
      </div>}
    </section>
  </section>;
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
      let max = Math.max(min, Math.min(150, card.clientHeight * 0.075));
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
    bibleChapter: null, bibleStartVerse: null, bibleEndVerse: null, bibleVerseNumbers: [],
    personalPresentationId: null, personalPresentationName: null, personalPresentationFormat: null, backgroundDataUrl: null,
    backgroundSource: null, slideBackgroundDataUrl: null, slideBackgroundSource: "church", projectionTemplate: "red-title-strip", standbyMode: "wallpaper", standbyNoticeId: null, standbyNoticeName: null, standbyNoticeFormat: null, standbyNoticePosition: 1, standbyNoticeSlideCount: 1, projectionFont: "Segoe UI",
    songBackgroundDataUrl: null, brandWatermarkDataUrl: null,
  });
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [, setDisplays] = useState<DisplayInfo[]>([]);
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [searchedQuery, setSearchedQuery] = useState("");
  const [playlist, setPlaylist] = useState<SongSummary[]>([]);
  const [selectedPlaylistSongId, setSelectedPlaylistSongId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState("");
  const [closeConfirmationOpen, setCloseConfirmationOpen] = useState(false);
  const [closeAfterAppUpdateDownload, setCloseAfterAppUpdateDownload] = useState(false);
  const [appUpdateCloseError, setAppUpdateCloseError] = useState(false);
  const [fontModalOpen, setFontModalOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedSong, setSelectedSong] = useState<SongDetails | null>(null);
  const [selectedPosition, setSelectedPosition] = useState(1);
  const [libraryMode, setLibraryMode] = useState<"songs" | "bible" | "personal" | "templates">("songs");
  const [personalPresentation, setPersonalPresentation] = useState<PersonalPresentation | null>(null);
  const [personalSlidePosition, setPersonalSlidePosition] = useState(1);
  const [personalSlideCount, setPersonalSlideCount] = useState(0);
  const [selectedBookId, setSelectedBookId] = useState("");
  const [draftBookId, setDraftBookId] = useState("");
  const [chapterNumber, setChapterNumber] = useState(1);
  const [draftChapterNumber, setDraftChapterNumber] = useState("1");
  const [bibleChapter, setBibleChapter] = useState<BibleChapter | null>(null);
  const [selectedVerse, setSelectedVerse] = useState(1);
  const [draftVerse, setDraftVerse] = useState("1");
  const [multiSelectionEnabled, setMultiSelectionEnabled] = useState(false);
  const [selectedMultiVerses, setSelectedMultiVerses] = useState<number[]>([]);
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
    if (projectionView || state.contentType !== "personal" || state.slidePosition == null) return;
    setPersonalSlidePosition(state.slidePosition);
    if (state.slideCount != null) setPersonalSlideCount(state.slideCount);
    if (state.personalPresentationId && state.personalPresentationFormat) {
      setPersonalPresentation({ id: state.personalPresentationId, name: state.personalPresentationName ?? "Apresentação", format: state.personalPresentationFormat });
    }
  }, [projectionView, state.contentType, state.slidePosition, state.slideCount, state.personalPresentationId, state.personalPresentationName, state.personalPresentationFormat]);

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
    setMultiSelectionEnabled(count > 1);
    setSelectedMultiVerses(state.bibleVerseNumbers);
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
          setMultiSelectionEnabled(false);
          setSelectedMultiVerses([]);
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
  }, [projectionView, libraryMode, bibleChapter?.book.id, bibleChapter?.chapter, selectedVerse]);

  const firstSyncIncomplete = !projectionView && !syncStatus?.lastSyncAt;
  const dataUpdateAvailable = Boolean(syncStatus?.availableVersion && syncStatus.availableVersion > syncStatus.dataVersion);
  const showDataUpdateNotice = dataUpdateAvailable || syncStatus?.state === "syncing" || syncStatus?.state === "pending";
  const appUpdateState = syncStatus?.appUpdate ?? "idle";
  const appUpdateProgress = syncStatus?.appUpdateProgress ?? null;
  const showAppUpdateNotice = appUpdateState !== "idle";
  const closeFlowHasAppUpdate = appUpdateState !== "idle";
  const projectionLocked = !projectionView && state.mode === "CONTENT";
  const songProjectionActive = projectionLocked && state.contentType === "song";
  const personalProjectionActive = projectionLocked && state.contentType === "personal";
  const songProjectionBlockedByBible = projectionLocked && state.contentType === "bible";
  const songScreenLocked = songProjectionActive && libraryMode === "songs";
  const bibleSingleProjection = projectionLocked && state.contentType === "bible" && state.bibleVerseNumbers.length === 1;
  const bibleMultiProjection = projectionLocked && state.contentType === "bible" && state.bibleVerseNumbers.length > 1;
  const bibleMultiSelectionStatic = (libraryMode === "bible" && multiSelectionEnabled) || bibleMultiProjection;
  const bibleFiltersLocked = projectionLocked && state.contentType === "bible";
  const operatorPanelLocked = songScreenLocked || (libraryMode === "bible" && bibleMultiProjection);
  const personalSelectionBlocked = songProjectionActive || personalProjectionActive;
  const personalProjectionBlocked = projectionLocked && !personalProjectionActive;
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
      void window.projectionApp.installAppUpdate();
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
    if (closeFlowHasAppUpdate && appUpdateState === "ready") {
      void window.projectionApp.installAppUpdate();
      return;
    }
    void window.projectionApp.confirmClose(shouldClose);
  }

  function startApplicationUpdate() {
    setCloseAfterAppUpdateDownload(true);
    setAppUpdateCloseError(false);
    void downloadApplicationUpdate(true);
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
      if (event.key === "Escape" && fontModalOpen) {
        event.preventDefault();
        setFontModalOpen(false);
        return;
      }
      if (event.key === "Escape" && state.mode === "CONTENT") {
        event.preventDefault();
        void window.projectionApp.standby();
        return;
      }
      if (bibleMultiSelectionStatic && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
        const target = event.target;
        if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']")) return;
        event.preventDefault();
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
  }, [selectedSong, selectedPosition, state.mode, state.contentType, state.songId, state.bibleVerseNumbers.join(","), libraryMode, multiSelectionEnabled, bibleMultiSelectionStatic, fontModalOpen, closeConfirmationOpen]);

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
    const verses = multiSelectionEnabled && !canReplaceSingleLiveVerse && selectedMultiVerses.length > 0
      ? [...selectedMultiVerses].sort((a, b) => a - b)
      : [startVerse];
    if (verses.some((verse) => verse < 1 || verse > bibleChapter.verses.length)) return;
    chooseBibleVerse(verses[0]);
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
    if (libraryMode === "personal" && personalSlideCount) {
      setPersonalSlidePosition((position) => Math.max(1, Math.min(personalSlideCount, position + direction)));
      return;
    }
    if (!selectedSong) return;
    const currentIndex = Math.max(0, selectedSong.slides.findIndex((slide) => slide.position === selectedPosition));
    const nextIndex = Math.max(0, Math.min(selectedSong.slides.length - 1, currentIndex + direction));
    setSelectedPosition(selectedSong.slides[nextIndex]?.position ?? 1);
  }

  async function choosePersonalPresentation() {
    try {
      const selected = await window.projectionApp.choosePersonalPresentation();
      if (!selected) return;
      setPersonalPresentation(selected);
      setPersonalSlidePosition(1);
      setPersonalSlideCount(0);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir o arquivo.");
    }
  }

  async function clearPersonalPresentation() {
    try {
      await window.projectionApp.clearPersonalPresentation();
      setPersonalPresentation(null);
      setPersonalSlidePosition(1);
      setPersonalSlideCount(0);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível limpar o arquivo selecionado.");
    }
  }

  async function startPersonalProjection() {
    if (!personalPresentation || !personalSlideCount || personalProjectionBlocked) {
      if (personalProjectionBlocked) showToast("Há outra projeção ativa. Pressione Esc para voltar ao lobby.");
      return;
    }
    try {
      setState(await window.projectionApp.showPersonalSlide(personalPresentation.id, personalSlidePosition, personalSlideCount));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível projetar este slide.");
    }
  }

  async function chooseSearchedSong(song: SongSummary) {
    addSongToPlaylist(song);
    setQuery("");
    await selectSong(song.id);
  }

  function chooseBibleVerse(verse: number) {
    setSelectedVerse(verse);
    setDraftVerse(String(verse));
  }

  function toggleMultiVerse(verse: number) {
    setSelectedVerse(verse);
    setDraftVerse(String(verse));
    if (selectedMultiVerses.includes(verse)) {
      setSelectedMultiVerses(selectedMultiVerses.filter((item) => item !== verse));
      return;
    }
    if (selectedMultiVerses.length >= 3) {
      showToast("O limite é 3 versículos. Desmarque um para trocar.");
      return;
    }
    setSelectedMultiVerses([...selectedMultiVerses, verse]);
  }

  async function selectSlideBackground(source: ProjectionState["slideBackgroundSource"]) {
    try {
      setState(await window.projectionApp.setSlideBackground(source));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar o fundo dos slides.");
    }
  }

  async function selectStandbyMode(mode: ProjectionState["standbyMode"]) {
    try { setState(await window.projectionApp.setStandbyMode(mode)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível alterar a tela de espera."); }
  }

  async function chooseStandbyNotice() {
    try { setState(await window.projectionApp.chooseStandbyNotice()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível escolher o aviso."); }
  }

  async function setNoticePosition(position: number, count: number) {
    if (!state.standbyNoticeId) return;
    try { setState(await window.projectionApp.setStandbyNoticePosition(state.standbyNoticeId, position, count)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível salvar o slide de espera."); }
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
    <main className={`operator-app${libraryMode === "bible" ? " bible-mode" : ""}${libraryMode === "personal" ? " personal-mode" : ""}${libraryMode === "templates" ? " templates-mode" : ""}`}>
      <header className="topbar">
        <div className="brand"><img className="brand-symbol" src={appIconUrl} alt="" aria-hidden="true" /><span className="brand-copy"><span className="brand-name">PROJEÇÃO<span className="brand-light"> IGREJA</span></span><small className="brand-version">v{packageInfo.version}</small></span></div>
        <nav className="top-nav" aria-label="Biblioteca">
          <button className={`nav-item${libraryMode === "songs" ? " active" : ""}`} disabled={personalProjectionActive} onClick={() => setLibraryMode("songs")}><span>♫</span> Louvores <span className="nav-count song-count-tag">{bootstrap?.songCount ?? "—"}</span>{personalProjectionActive && <span className="nav-lock" title="Louvores bloqueados durante Estudos">🔒</span>}</button>
          <button className={`nav-item${libraryMode === "bible" ? " active" : ""}`} disabled={songProjectionActive || personalProjectionActive} onClick={() => setLibraryMode("bible")}><span className="nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 6.2C9.4 4.7 6.4 4.5 3 5.4v13c3.4-.9 6.4-.7 9 1m0-13.2c2.6-1.5 5.6-1.7 9-0.8v13c-3.4-.9-6.4-.7-9 1m0-13.2v13.2"/><path d="M6.3 8.4c1.1-.2 2.2-.1 3.2.2m5 0c1-.3 2.1-.4 3.2-.2"/></svg></span> Bíblia <span className="nav-count bible-count-tag">{bootstrap?.books.length ?? 66}</span>{(songProjectionActive || personalProjectionActive) && <span className="nav-lock" title="Bíblia bloqueada durante esta projeção">🔒</span>}</button>
          <button className={`nav-item${libraryMode === "personal" ? " active" : ""}`} disabled={songProjectionActive || personalProjectionActive} onClick={() => setLibraryMode("personal")}><span className="nav-icon studies-nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 4.5h16v12H4zM9 20h6M12 16.5V20"/><path d="m10 8.2 5 2.3-5 2.3z"/></svg></span> Estudos{(songProjectionActive || personalProjectionActive) && <span className="nav-lock" title="Estudos bloqueados durante esta projeção">🔒</span>}</button>
          <button className={`nav-item${libraryMode === "templates" ? " active" : ""}`} onClick={() => setLibraryMode("templates")}><span aria-hidden="true">▧</span> Templates</button>
          <div className="top-appearance-actions" aria-label="Personalização da projeção">
            <button className="background-button" title="Escolher a fonte usada nos louvores e na Bíblia projetados" onClick={() => setFontModalOpen(true)}>Fontes</button>
          </div>
        </nav>
        <div className="topbar-status">
          <div className={`live-indicator${state.mode === "CONTENT" ? " projecting" : ""}`} aria-live="polite"><span className="live-dot" />{state.mode === "CONTENT" && <span className="live-indicator-emoji" aria-hidden="true">📽️</span>}{state.mode === "CONTENT" ? "CONTEÚDO AO VIVO" : "EM ESPERA"}</div>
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
            <span>{appUpdateState === "available" ? "Baixe agora; ao terminar, o app instala a nova versão e reabre." : appUpdateState === "downloading" ? "O download está em andamento. O app reinicia assim que terminar." : "Download concluído. Preparando a instalação e a reabertura do app."}</span>
          </div>
          {appUpdateState === "available" ? <button className="update-action" onClick={startApplicationUpdate}>Atualizar agora</button> : <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={appUpdateProgress ?? (appUpdateState === "ready" ? 100 : undefined)}>
            <span className={appUpdateProgress == null && appUpdateState !== "ready" ? "indeterminate" : ""} style={appUpdateProgress == null && appUpdateState !== "ready" ? undefined : { width: `${appUpdateProgress ?? 100}%` }} />
          </div>}
          {appUpdateState === "downloading" && appUpdateProgress != null && <small>{appUpdateProgress}%</small>}
        </section>}
      </aside>}
      <div className={`workspace${operatorPanelLocked ? " projection-locked" : ""}`}>
        <aside className="sidebar">
          {libraryMode === "songs" && <>
          <div className="playlist-heading"><div><p className="section-label">SEQUÊNCIA</p><h2>Lista de reprodução</h2></div><span className="playlist-heading-trailing">{songScreenLocked && <span className="lock-indicator" title="Lista de louvores bloqueada durante a projeção">🔒</span>}<button className="playlist-clear" disabled={playlist.length === 0 || songScreenLocked} onClick={clearPlaylist} title={songScreenLocked ? "Volte ao lobby para alterar a lista" : "Apagar todos os louvores da lista"}>Limpar</button><span className="playlist-count">{playlist.length}</span></span></div>
          <div className="playlist-list" aria-label="Lista de reprodução">
              {playlist.map((song, index) => <div className={`playlist-item${selectedPlaylistSongId === song.id ? " selected" : ""}${songScreenLocked ? " locked" : ""}`} key={song.id} aria-disabled={songScreenLocked} onClick={() => { if (songScreenLocked) return; setSelectedPlaylistSongId(song.id); void selectSong(song.id); }} onDoubleClick={() => { if (songScreenLocked) showToast("Não é possível trocar a lista durante a projeção de um louvor. Pressione Esc para voltar ao lobby."); }} title={songScreenLocked ? "Lista bloqueada até voltar ao lobby (Esc)" : "Clique para abrir as estrofes"}>
                <span className="playlist-index">{String(index + 1).padStart(2, "0")}</span>
                <span className="playlist-copy"><strong>{song.title}</strong><small>{isGroupSong(song.title) ? "Grupo de Louvor" : `Louvor ${String(song.number).padStart(2, "0")}`}</small></span>
                <button className={`song-queue-project${songProjectionBlockedByBible ? " is-locked" : ""}`} disabled={projectionLocked} aria-label={songProjectionBlockedByBible ? "Projeção de louvor bloqueada enquanto um versículo está ao vivo" : "Projetar este louvor desde a estrofe 1"} title={songProjectionBlockedByBible ? "Versículo em projeção · volte ao lobby para projetar um louvor" : "Projetar este louvor desde a estrofe 1"} onClick={(event) => { event.stopPropagation(); void startSongProjection(song.id); }}>{songProjectionBlockedByBible ? <span aria-hidden="true">🔒</span> : <span className="play-pulse">▶</span>}</button>
                <button className="playlist-remove" aria-label={`Remover ${song.title} da lista`} disabled={songScreenLocked} onClick={(event) => { event.stopPropagation(); removeSongFromPlaylist(song.id); }}>×</button>
              </div>)}
              {playlist.length === 0 && <p className="playlist-empty">Selecione louvores na biblioteca para montar a sequência.</p>}
          </div>
          <div className="sidebar-bottom"><span className="connection-dot" />BASE LOCAL CONECTADA</div>
          </>}
        </aside>

        <section className={`library-panel${libraryMode === "bible" ? " bible-panel" : ""}`}>
          <div className="eyebrow">PAINEL DO OPERADOR</div>
          <h1>{libraryMode === "songs" ? "Louvores" : libraryMode === "bible" ? "Bíblia" : libraryMode === "personal" ? "Estudos" : "Templates"}</h1>
          <p className="intro">{libraryMode === "songs" ? "Busque um louvor e escolha uma sugestão para ver a prévia das estrofes." : libraryMode === "bible" ? "Escolha livro, capítulo e versículo. Use ▶ ao lado do versículo para projetar." : libraryMode === "personal" ? "Abra um PDF ou PPTX do computador, confira cada slide e projete quando estiver pronto." : "Escolha os temas dos slides e o aviso que aparece durante a espera."}</p>
          {libraryMode === "songs" ? <>
          <div className="search-area">
            <label className="search-box">
              <span>⌕</span>
              <input
                value={query}
                disabled={songScreenLocked}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar por número, título ou trecho da letra"
                aria-label="Buscar louvor por número, título ou trecho da letra"
              />
              {!songScreenLocked && <kbd>⌕</kbd>}
              {songScreenLocked && <span className="search-lock" title="Busca bloqueada durante a projeção do louvor">🔒</span>}
            </label>
            {query.trim() && !songScreenLocked && <section className="song-results" aria-label="Sugestões de louvores">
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
          </> : libraryMode === "bible" ? <div className="bible-browser">
            <div className="bible-controls">
              <label className={`bible-filter-card${draftBookId !== selectedBookId ? " is-pending" : ""}`}><span>Livro {bibleFiltersLocked && <span className="bible-filter-lock" title="Filtro bloqueado durante a projeção">🔒</span>}</span><select disabled={bibleFiltersLocked} value={draftBookId} onChange={(event) => setDraftBookId(event.target.value)} onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                const bookId = event.currentTarget.value;
                setSelectedBookId(bookId);
                setDraftBookId(bookId);
                setChapterNumber(1);
                setDraftChapterNumber("1");
                setSelectedVerse(1);
                setDraftVerse("1");
                setMultiSelectionEnabled(false);
                setSelectedMultiVerses([]);
                setPendingBibleFocus("chapter");
              }} onBlur={() => setDraftBookId(selectedBookId)}>
                {(bootstrap?.books ?? []).map((book) => <option key={book.id} value={book.id}>{book.name}</option>)}
              </select></label>
              <label className={`bible-filter-card${Number(draftChapterNumber) !== chapterNumber ? " is-pending" : ""}`}><span>Capítulo {bibleFiltersLocked && <span className="bible-filter-lock" title="Filtro bloqueado durante a projeção">🔒</span>}</span><input disabled={bibleFiltersLocked} ref={chapterFilterRef} inputMode="numeric" value={draftChapterNumber} onChange={(event) => setDraftChapterNumber(event.target.value.replace(/\D/g, ""))} onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                const parsed = Number.parseInt(event.currentTarget.value, 10);
                const chapter = Math.max(1, Math.min(bibleChapter?.chapterCount ?? 1, Number.isFinite(parsed) ? parsed : 1));
                setChapterNumber(chapter);
                setDraftChapterNumber(String(chapter));
                setSelectedVerse(1);
                setDraftVerse("1");
                setMultiSelectionEnabled(false);
                setSelectedMultiVerses([]);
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
              <button className={multiSelectionEnabled ? "selected" : ""} disabled={bibleFiltersLocked} onClick={() => { setMultiSelectionEnabled(!multiSelectionEnabled); setSelectedMultiVerses([]); }}>
                {multiSelectionEnabled ? "Fechar multisseleção" : "Ativar multisseleção"}
              </button>
              {multiSelectionEnabled && <>
                <span className="bible-multi-guidance" aria-live="polite">Selecione até 3 versículos <strong>({selectedMultiVerses.length} selecionados)</strong></span>
              </>}
            </div>
            <div className="bible-verse-list" aria-label="Versículos do capítulo" ref={bibleVerseListRef}>
              {(bibleChapter?.verses ?? []).map((verse) => <article className={`bible-verse${multiSelectionEnabled && selectedMultiVerses.length > 0 ? (selectedMultiVerses.includes(verse.verse) ? " selected" : "") : (verse.verse === selectedVerse ? " selected" : "")}`} data-verse={verse.verse} key={verse.verse} onClick={() => multiSelectionEnabled ? toggleMultiVerse(verse.verse) : chooseBibleVerse(verse.verse)} onDoubleClick={() => {
                if (bibleSingleProjection) void projectBibleVerse(verse.verse, true);
                else if (state.mode === "CONTENT" && state.contentType === "song") showToast("Há um louvor projetado. Volte ao lobby (Esc) para projetar a Bíblia.");
                else if (bibleMultiProjection) showToast("A passagem múltipla está projetada. Pressione Esc para voltar ao lobby.");
              }} title={bibleSingleProjection ? "Dê dois cliques para trocar o versículo projetado" : "Selecione e use o botão ▶ para projetar"}>
                <span className="bible-verse-number">{verse.verse}</span><p>{verse.text}</p>
                {multiSelectionEnabled ? <input className="bible-verse-checkbox" type="checkbox" checked={selectedMultiVerses.includes(verse.verse)} aria-label={`Selecionar versículo ${verse.verse}`} onClick={(event) => event.stopPropagation()} onChange={() => toggleMultiVerse(verse.verse)} /> : <span className="bible-verse-select-placeholder" aria-hidden="true" />}
                {!projectionLocked ? <button className="bible-verse-project" aria-label={`Projetar ${multiSelectionEnabled && selectedMultiVerses.length > 0 ? `${selectedMultiVerses.length} versículos selecionados` : `versículo ${verse.verse}`}`} title={multiSelectionEnabled && selectedMultiVerses.length > 0 ? `Projetar versículos ${[...selectedMultiVerses].sort((a, b) => a - b).join(", ")}` : `Projetar versículo ${verse.verse}`} onClick={(event) => { event.stopPropagation(); void projectBibleVerse(verse.verse); }}><span className="play-pulse">▶</span></button> : <span className="bible-verse-action-placeholder" aria-hidden="true" />}
              </article>)}
            </div>
          </div> : libraryMode === "personal" ? <PersonalSlidesPanel
            presentation={personalPresentation}
            slidePosition={personalSlidePosition}
            slideCount={personalSlideCount}
            projectionActive={personalProjectionActive}
            otherProjectionActive={personalProjectionBlocked}
            selectionBlocked={personalSelectionBlocked}
            onChoose={() => void choosePersonalPresentation()}
            onClear={() => void clearPersonalPresentation()}
            onNavigate={(direction) => {
              if (personalProjectionActive) void window.projectionApp.navigateLive(direction);
              else setPersonalSlidePosition((position) => Math.max(1, Math.min(personalSlideCount || 1, position + direction)));
            }}
            onProject={() => void startPersonalProjection()}
            onSlideCount={setPersonalSlideCount}
            SlideRenderer={PersonalSlideRenderer}
          /> : <TemplatesPanel state={state}
            onSelectTheme={(source) => { void selectSlideBackground(source); }}
            onChooseNotice={() => void chooseStandbyNotice()}
            onSetStandbyMode={(mode) => { void selectStandbyMode(mode); }}
            onSetNoticePosition={(position, count) => { void setNoticePosition(position, count); }}
          />}
          {error && <p className="error-banner">{error}</p>}
        </section>

        <aside className="live-panel">
          <div className="panel-heading"><div><div className="eyebrow">SAÍDA</div><h2>Projeção ao vivo</h2></div></div>
          <div className="preview-frame">
            <ProjectionCanvas state={state} />
            {projectionLocked && <div className="preview-lock-message"><span>🔒</span> {state.contentType === "song" ? "Louvor ativo · Bíblia bloqueada" : state.contentType === "personal" ? "Estudos ativo · outras abas bloqueadas" : bibleMultiProjection ? "Passagem múltipla ativa · Esc para liberar" : "Versículo ativo · duplo clique para trocar"}</div>}
          </div>
          <div className="projection-status-card">
            <div className="background-status">
              <span>Fundo dos slides: {slideBackgroundLabel(state.slideBackgroundSource)}</span>
              <span>Fonte: {state.projectionFont === "Segoe UI" ? "Padrão" : state.projectionFont}</span>
            </div>
          </div>
          <div className="projection-controls">
            <button className={`standby-button${state.mode === "CONTENT" ? " projecting" : ""}`} disabled={state.mode !== "CONTENT"} aria-label="Encerrar projeção" title="Encerrar projeção (Esc)" onClick={() => window.projectionApp.standby()}>Encerrar projeção</button>
            {bibleMultiSelectionStatic
              ? <p className="keyboard-hint keyboard-hint-static">Seleção múltipla estática · setas desativadas</p>
              : <p className="keyboard-hint">Use <kbd className="keyboard-arrow">←</kbd> e <kbd className="keyboard-arrow">→</kbd> para navegar entre os slides.</p>}
          </div>
          <p className="privacy-note">OFFLINE&nbsp; · &nbsp;CONTEÚDO ARMAZENADO NO DISPOSITIVO</p>
        </aside>
      </div>
      {fontModalOpen && <div className="background-modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setFontModalOpen(false); }}>
        <section className="background-modal font-modal" role="dialog" aria-modal="true" aria-labelledby="font-modal-title">
          <div className="background-modal-heading"><div><div className="eyebrow">APARÊNCIA DOS SLIDES</div><h2 id="font-modal-title">Escolha a fonte</h2><p>A fonte selecionada aparece igual na prévia e na tela de projeção.</p></div><button className="modal-close" aria-label="Fechar" onClick={() => setFontModalOpen(false)}>×</button></div>
          <div className="projection-font-options">{([
            ["Segoe UI", "Padrão", "Segoe UI · fonte atual do aplicativo"],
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
        <span className="status-metric-tag bible-metric-tag">{bootstrap ? `${bootstrap.books.length} livros bíblicos · ${bootstrap.verseCount.toLocaleString("pt-BR")} versículos` : "Carregando Bíblia…"}</span>
        <span className="status-metric-tag song-metric-tag">{bootstrap ? `${bootstrap.songCount} louvores · ${bootstrap.songSlides.toLocaleString("pt-BR")} estrofes` : "Carregando louvores…"}</span>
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
