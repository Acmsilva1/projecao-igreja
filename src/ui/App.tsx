import { useEffect, useRef, useState } from "react";

type Bootstrap = Awaited<ReturnType<typeof window.projectionApp.bootstrap>>;

function backgroundStyle(backgroundDataUrl: string | null) {
  return backgroundDataUrl ? {
    backgroundImage: `url("${backgroundDataUrl}")`,
    backgroundSize: "cover",
    backgroundPosition: "center",
  } : undefined;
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
    bibleChapter: null, bibleStartVerse: null, bibleEndVerse: null, backgroundDataUrl: null,
    backgroundSource: null, songBackgroundDataUrl: null,
  });
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [query, setQuery] = useState("");
  const [selectedSong, setSelectedSong] = useState<SongDetails | null>(null);
  const [selectedPosition, setSelectedPosition] = useState(1);
  const [libraryMode, setLibraryMode] = useState<"songs" | "bible">("songs");
  const [selectedBookId, setSelectedBookId] = useState("");
  const [chapterNumber, setChapterNumber] = useState(1);
  const [bibleChapter, setBibleChapter] = useState<BibleChapter | null>(null);
  const [startVerse, setStartVerse] = useState(1);
  const [endVerse, setEndVerse] = useState(1);
  const [error, setError] = useState("");
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo | null>(null);
  const [dataRevision, setDataRevision] = useState(0);
  const [retryingSync, setRetryingSync] = useState(false);
  const [pendingBibleFocus, setPendingBibleFocus] = useState<"start" | "end" | null>(null);
  const chapterFilterRef = useRef<HTMLSelectElement>(null);
  const startVerseFilterRef = useRef<HTMLSelectElement>(null);
  const endVerseFilterRef = useRef<HTMLSelectElement>(null);
  const selectedSongIdRef = useRef<string | null>(null);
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
    if (projectionView || !syncStatus?.lastSyncAt) return;
    let cancelled = false;
    Promise.all([window.projectionApp.bootstrap(), window.projectionApp.listDisplays()])
      .then(([data, screens]) => {
        if (cancelled) return;
        setBootstrap(data);
        setDisplays(screens);
        setSelectedBookId(data.books[0]?.id ?? "");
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
    if (projectionView || !syncStatus?.lastSyncAt) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      window.projectionApp.searchSongs(query)
        .then((results) => { if (!cancelled) setSongs(results); })
        .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timeout); };
  }, [projectionView, syncStatus?.lastSyncAt, query, dataRevision]);

  useEffect(() => {
    if (projectionView || !syncStatus?.lastSyncAt || libraryMode !== "bible" || !selectedBookId) return;
    let cancelled = false;
    window.projectionApp.getBibleChapter(selectedBookId, chapterNumber)
      .then((data) => {
        if (!cancelled) {
          setBibleChapter(data);
          setStartVerse(1);
          setEndVerse(1);
          setError("");
        }
      })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  }, [projectionView, syncStatus?.lastSyncAt, libraryMode, selectedBookId, chapterNumber, dataRevision]);

  useEffect(() => {
    if (projectionView || libraryMode !== "bible" || !pendingBibleFocus) return;
    if (pendingBibleFocus === "start" && (
      bibleChapter?.book.id !== selectedBookId || bibleChapter.chapter !== chapterNumber
    )) return;
    const target = pendingBibleFocus === "start" ? startVerseFilterRef.current : endVerseFilterRef.current;
    target?.focus();
    setPendingBibleFocus(null);
  }, [projectionView, libraryMode, pendingBibleFocus, bibleChapter, selectedBookId, chapterNumber]);

  const firstSyncIncomplete = !projectionView && !syncStatus?.lastSyncAt;

  async function retryInitialSync() {
    setRetryingSync(true);
    try { setSyncStatus(await window.projectionApp.retrySync()); }
    finally { setRetryingSync(false); }
  }

  useEffect(() => {
    function handleKeyboard(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']")
      )) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        void window.projectionApp.navigateLive(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        void window.projectionApp.navigateLive(-1);
      }
    }
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, []);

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

  async function projectSlide(position: number) {
    const slide = selectedSong?.slides.find((item) => item.position === position);
    if (!slide) return;
    try {
      await window.projectionApp.showSongSlide(selectedSong!.id, position);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível projetar esta estrofe.");
    }
  }

  async function projectBibleSelection() {
    if (!bibleChapter) return;
    try {
      await window.projectionApp.showBibleVerses(bibleChapter.book.id, bibleChapter.chapter, startVerse, endVerse);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível projetar a passagem.");
    }
  }

  if (projectionView) {
    const projectionBackground = state.mode === "CONTENT"
      ? state.songBackgroundDataUrl
      : state.backgroundDataUrl;
    return (
      <main
        className={`projection-screen${state.contentType === "bible" ? " bible-projection" : ""}`}
        style={backgroundStyle(projectionBackground)}
      >
        {state.songTitle && <h1 className="projected-title">{state.songTitle}</h1>}
        {state.text ? <p>{state.text}</p> : <div className="standby-mark">PROJEÇÃO EM ESPERA</div>}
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
    <main className="operator-app">
      <header className="topbar">
        <div className="brand"><span className="brand-symbol">✳</span><span>PROJEÇÃO<span className="brand-light"> IGREJA</span></span></div>
        <div className="topbar-status">
          {syncStatus?.appUpdate === "ready" && <div className="sync-status">Nova versão instala ao fechar</div>}
          <div className="live-indicator"><span className="live-dot" />{state.text ? "CONTEÚDO AO VIVO" : "EM ESPERA"}</div>
        </div>
      </header>
      <div className="workspace">
        <aside className="sidebar">
          <p className="section-label">BIBLIOTECA</p>
          <button className={`nav-item${libraryMode === "songs" ? " active" : ""}`} onClick={() => setLibraryMode("songs")}><span>♫</span> Louvores <span className="nav-count">{bootstrap?.songCount ?? "—"}</span></button>
          <button className={`nav-item${libraryMode === "bible" ? " active" : ""}`} onClick={() => setLibraryMode("bible")}><span>▤</span> Bíblia <span className="nav-count">{bootstrap?.books.length ?? 66}</span></button>
          <div className="sidebar-bottom"><span className="connection-dot" />BASE LOCAL CONECTADA</div>
        </aside>

        <section className="library-panel">
          <div className="eyebrow">PAINEL DO OPERADOR</div>
          <h1>{libraryMode === "songs" ? "Louvores" : "Bíblia"}</h1>
          <p className="intro">{libraryMode === "songs" ? "Escolha um louvor e selecione a estrofe para preparar a projeção." : "Escolha livro e capítulo, selecione um ou mais versículos e projete a passagem."}</p>
          {libraryMode === "songs" ? <>
          <label className="search-box">
            <span>⌕</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por número, título ou trecho da letra"
              aria-label="Buscar louvor por número, título ou trecho da letra"
            />
            <kbd>⌕</kbd>
          </label>
          <div className="song-browser">
            <section className="song-results" aria-label="Resultados da busca">
              <div className="results-heading">{query ? `${songs.length} RESULTADOS` : "COLETÂNEA 2027"}</div>
              {songs.map((song) => (
                <button
                  className={`song-result${selectedSong?.id === song.id ? " selected" : ""}`}
                  key={song.id}
                  onClick={() => void selectSong(song.id)}
                >
                  <span className="song-number">{String(song.number).padStart(2, "0")}</span>
                  <span className="song-result-copy"><span className="song-result-title">{song.title}</span><span className="song-slide-count">{song.slide_count} estrofes</span></span>
                </button>
              ))}
              {songs.length === 0 && <p className="no-results">Nenhum louvor encontrado.</p>}
            </section>

            <section className="song-detail" aria-label="Estrofes do louvor selecionado">
              {selectedSong ? (
                <>
                  <div className="song-detail-heading">
                    <div className="eyebrow">LOUVOR {String(selectedSong.number).padStart(2, "0")}</div>
                    <h2>{selectedSong.title}</h2>
                  </div>
                  <div className="stanza-list">
                    {selectedSong.slides.map((slide) => (
                      <article
                        className={`stanza-card${selectedPosition === slide.position ? " selected" : ""}`}
                        key={slide.position}
                        onClick={() => setSelectedPosition(slide.position)}
                        onDoubleClick={() => void projectSlide(slide.position)}
                      >
                        <div className="stanza-card-heading"><span>ESTROFE {slide.position}</span><button onClick={(event) => { event.stopPropagation(); setSelectedPosition(slide.position); void projectSlide(slide.position); }}>Projetar</button></div>
                        <p>{slide.text}</p>
                      </article>
                    ))}
                  </div>
                  <button className="project-selected" onClick={() => void projectSlide(selectedPosition)}>Projetar estrofe {selectedPosition}</button>
                </>
              ) : (
                <div className="choose-song"><div className="empty-icon">♫</div><h2>Selecione um louvor</h2><p>As divisões de estrofe seguem os slides da coletânea oficial.</p></div>
              )}
            </section>
          </div>
          </> : <div className="bible-browser">
            <div className="bible-controls">
              <label>Livro<select value={selectedBookId} onChange={(event) => { setSelectedBookId(event.target.value); setChapterNumber(1); chapterFilterRef.current?.focus(); }}>
                {(bootstrap?.books ?? []).map((book) => <option key={book.id} value={book.id}>{book.name}</option>)}
              </select></label>
              <label>Capítulo<select ref={chapterFilterRef} value={chapterNumber} onChange={(event) => { setPendingBibleFocus("start"); setChapterNumber(Number(event.target.value)); }}>
                {Array.from({ length: bibleChapter?.chapterCount ?? 1 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}
              </select></label>
              <label>De<select ref={startVerseFilterRef} value={startVerse} onChange={(event) => { const value = Number(event.target.value); setPendingBibleFocus("end"); setStartVerse(value); setEndVerse(Math.max(value, Math.min(endVerse, value + 2))); }}>
                {(bibleChapter?.verses ?? []).map((verse) => <option key={verse.verse} value={verse.verse}>{verse.verse}</option>)}
              </select></label>
              <label>Até<select ref={endVerseFilterRef} value={endVerse} onChange={(event) => setEndVerse(Number(event.target.value))}>
                {(bibleChapter?.verses ?? []).filter((verse) => verse.verse >= startVerse && verse.verse - startVerse < 3).map((verse) => <option key={verse.verse} value={verse.verse}>{verse.verse}</option>)}
              </select></label>
            </div>
            <div className="bible-verse-list" aria-label="Versículos do capítulo">
              {(bibleChapter?.verses ?? []).map((verse) => <article className={`bible-verse${verse.verse >= startVerse && verse.verse <= endVerse ? " selected" : ""}`} key={verse.verse}>
                <span className="bible-verse-number">{verse.verse}</span><p>{verse.text}</p>
                <button onClick={() => { setStartVerse(verse.verse); setEndVerse(verse.verse); }}>Selecionar</button>
              </article>)}
            </div>
            <button className="project-selected" disabled={!bibleChapter?.verses.length} onClick={() => void projectBibleSelection()}>Projetar {startVerse === endVerse ? `versículo ${startVerse}` : `versículos ${startVerse}–${endVerse}`}</button>
          </div>}
          {error && <p className="error-banner">{error}</p>}
        </section>

        <aside className="live-panel">
          <div className="panel-heading"><div><div className="eyebrow">SAÍDA</div><h2>Projeção ao vivo</h2></div><button className="background-button" title="Escolher uma imagem deste dispositivo; ela será salva e reaplicada automaticamente" onClick={() => window.projectionApp.chooseBackground().catch((reason: Error) => setError(reason.message))}>Imagem de fundo</button></div>
          <div className="preview-frame" style={backgroundStyle(state.mode === "CONTENT" ? state.songBackgroundDataUrl : state.backgroundDataUrl)}>
            {state.songTitle && <strong>{state.songTitle}</strong>}
            {state.text ? <p>{state.text}</p> : <span>EM ESPERA</span>}
          </div>
          <div className="display-status">
            <span className={displays.length > 1 ? "connection-dot" : "warning-dot"} />
            {displays.length > 1 ? `${displays.length} monitores detectados` : "Conecte um segundo monitor para projetar"}
          </div>
          <p className="background-status">
            {state.backgroundSource === "windows" ? "Papel de parede do Windows ativo" : state.backgroundSource === "custom" ? "Imagem local salva e ativa" : "Nenhum papel de parede encontrado"}
          </p>
          <button className="standby-button" onClick={() => window.projectionApp.standby()}>Voltar ao standby <kbd>Esc</kbd></button>
          <p className="keyboard-hint">← → navegar pelo conteúdo projetado</p>
          <p className="privacy-note">OFFLINE&nbsp; · &nbsp;CONTEÚDO ARMAZENADO NO DISPOSITIVO</p>
        </aside>
      </div>
      <footer className="statusbar">
        <span>{bootstrap ? `${bootstrap.books.length} livros bíblicos · ${bootstrap.verseCount.toLocaleString("pt-BR")} versículos` : "Carregando banco local…"}</span>
        <span>{bootstrap ? `${bootstrap.songCount} louvores · ${bootstrap.songSlides.toLocaleString("pt-BR")} estrofes` : ""}</span>
      </footer>
    </main>
  );
}
