import { Fragment, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import packageInfo from "../../package.json";
import appIconUrl from "../../build/icon.png";
import bibleBackgroundUrl from "../assets/biblia-fundo-icm.png";
import headerLogoUrl from "../assets/icm-logo-cabecalho.png";
import { PersonalPlaylistSidebar, PersonalSlidesPanel, type PersonalPlaylistPanelItem } from "./PersonalSlidesPanel";
import {
  addBiblePlaylistItem,
  canProjectBibleFromPlaylist,
  createBiblePlaylistItem,
  formatBibleReference,
  isLiveBibleChapter,
  rememberBiblePosition,
  removeBiblePlaylistItem,
  versesToProject,
  type BiblePlaylistItem,
} from "./biblePlaylist";
import type { PersonalPresentation } from "./PersonalSlideRenderer";
import { isInstrumentalLine, isVoiceMarkerSegment, normalizeSongText, songColumnRows } from "./songTextFormat";

const PersonalSlideRenderer = lazy(() => import("./PersonalSlideRenderer").then((module) => ({ default: module.PersonalSlideRenderer })));

type Bootstrap = Awaited<ReturnType<typeof window.projectionApp.bootstrap>>;

function usesBibleIcmTheme(state: ProjectionState) {
  return state.mode === "CONTENT" && state.contentType === "bible" && Boolean(state.text) && state.bibleTheme !== "blue";
}

function resolvedVisualTheme(state: ProjectionState) {
  if (usesBibleIcmTheme(state)) return "bible-icm";
  if (state.mode === "CONTENT" && state.contentType === "bible") return "church";
  return state.slideBackgroundSource;
}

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

function normalizeFilterText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshteinDistance(a: string, b: string) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function scoreTargetCompatibility(normQuery: string, normTarget: string) {
  if (!normQuery || !normTarget) return 0;
  if (normQuery === normTarget) return 1;
  if (normQuery.length < 2) return 0;
  if (normTarget.startsWith(normQuery)) {
    return (2 * normQuery.length) / (normQuery.length + normTarget.length);
  }
  if (normTarget.includes(normQuery)) {
    return ((2 * normQuery.length) / (normQuery.length + normTarget.length)) * 0.9;
  }
  if (normQuery.length >= 3) {
    const maxLen = Math.max(normQuery.length, normTarget.length);
    const similarity = 1 - levenshteinDistance(normQuery, normTarget) / maxLen;
    if (similarity >= 0.5) return similarity * 0.85;
  }
  return 0;
}

function findBestBookMatch<T extends { id: string; name: string; abbreviation: string }>(
  rawQuery: string,
  books: T[],
): { book: T; score: number } | null {
  const normQuery = normalizeFilterText(rawQuery);
  if (!normQuery) return null;
  let best: { book: T; score: number } | null = null;
  for (const book of books) {
    const nameScore = scoreTargetCompatibility(normQuery, normalizeFilterText(book.name));
    const abbrScore = scoreTargetCompatibility(normQuery, normalizeFilterText(book.abbreviation));
    const score = Math.max(nameScore, abbrScore);
    if (score >= 0.5 && (!best || score > best.score)) {
      best = { book, score };
    }
  }
  return best;
}

function slideBackgroundLabel(source: ProjectionState["slideBackgroundSource"]) {
  return source === "blue-ocean" ? "Azul oceano" : "Azul marinho";
}

function InstrumentIcon({ className }: { className: string }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M9 17.5V5.2l10-2v11.6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9 8.4l10-2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <ellipse cx="6.6" cy="17.8" rx="2.7" ry="2.1" transform="rotate(-18 6.6 17.8)" fill="currentColor" />
    <ellipse cx="16.6" cy="15.1" rx="2.7" ry="2.1" transform="rotate(-18 16.6 15.1)" fill="currentColor" />
  </svg>;
}

function SongLineContent({ line, projected, markerClass, noteClass }: { line: string; projected: boolean; markerClass: string; noteClass: string }) {
  const normalized = line.trim().toLocaleUpperCase("pt-BR");
  const isInstrumental = isInstrumentalLine(line);
  const isMarker = isChorusLabel(normalized) || isInstrumental || normalized === "BIS" || isRepeatMarker(normalized);
  const segments = line.split(/(\[[HMTSV]\]|\([^()\r\n]+\))/gi);
  return <span className={isMarker ? markerClass : "song-text-line"}>
    {isInstrumental && <InstrumentIcon className={noteClass} />}
    {segments.map((segment, segmentIndex) => {
      const isVoiceMarker = isVoiceMarkerSegment(segment);
      const isInlineRepeat = !isMarker && /^\(\s*(?:\d+\s*X|X\s*\d+)(?:\s+(?:NO\s+)?(?:FINAL|IN[ÍI]CIO))?\s*\)$/i.test(segment);
      const isParenthetical = !isMarker && /^\([^()\r\n]+\)$/.test(segment) && !isInlineRepeat;
      const finalLabel = !isMarker ? /^(\s*)(FINAL)(?=$|[\s:/-])(.*)$/i.exec(segment) : null;
      if (isVoiceMarker) return <span className="song-voice-marker" key={`${segmentIndex}-${segment}`}>{segment}</span>;
      if (isInlineRepeat) return <span className="song-repeat-marker" key={`${segmentIndex}-${segment}`}>{segment}</span>;
      if (finalLabel) return <Fragment key={`${segmentIndex}-${segment}`}>{finalLabel[1]}<span className={projected ? "projected-song-final-label" : "song-final-label"}>{finalLabel[2]}</span>{finalLabel[3]}</Fragment>;
      if (isParenthetical) return <span className="song-parenthetical-highlight" key={`${segmentIndex}-${segment}`}>{segment}</span>;
      return segment;
    })}
    {isInstrumental && <InstrumentIcon className={noteClass} />}
  </span>;
}

function SongTextContent({ text, projected = false }: { text: string; projected?: boolean }) {
  const lines = normalizeSongText(text).replace(/(?:\r?\n)+$/, "").split("\n");
  const isChorus = lines.some(isChorusLabel);
  const markerClass = projected ? "projected-song-marker" : "song-text-marker";
  const noteClass = projected ? "projected-instrument-note" : "song-instrument-note";
  const columns = songColumnRows(lines);
  if (columns) {
    return <span className={`song-text-lines song-columns${isChorus ? " is-chorus" : ""}${projected ? " projected-song-lines" : ""}`}>
      {columns.map((row, index) => <Fragment key={`${index}-${row.left}`}>
        {row.right === null
          ? <span className="song-column-span"><SongLineContent line={row.left} projected={projected} markerClass={markerClass} noteClass={noteClass} /></span>
          : <>
            <span className="song-column-left"><SongLineContent line={row.left} projected={projected} markerClass={markerClass} noteClass={noteClass} /></span>
            <span className="song-column-right"><SongLineContent line={row.right} projected={projected} markerClass={markerClass} noteClass={noteClass} /></span>
          </>}
      </Fragment>)}
    </span>;
  }
  return <span className={`song-text-lines${isChorus ? " is-chorus" : ""}${projected ? " projected-song-lines" : ""}`}>
    {lines.map((line, index) => <Fragment key={`${index}-${line}`}>{index > 0 && <br />}<SongLineContent line={line} projected={projected} markerClass={markerClass} noteClass={noteClass} /></Fragment>)}
  </span>;
}

function ProjectionCanvas({ state, textLayers }: { state: ProjectionState; textLayers?: ReactNode }) {
  const liveIllustratedSong = state.mode === "CONTENT" && state.contentType === "song" && state.songMode === "illustrated" && Boolean(state.illustratedImageUrl);
  const live = state.mode === "CONTENT" && (state.contentType === "personal" ? Boolean(state.personalPresentationId) : liveIllustratedSong ? true : Boolean(state.text));
  const standbyNotice = !live && state.mode === "STANDBY" && state.standbyMode === "notice" && state.standbyNoticeId && state.standbyNoticeFormat;
  const standbyDocNotice = Boolean(standbyNotice && (state.standbyNoticeFormat === "pdf" || state.standbyNoticeFormat === "pptx"));
  const standbyImageNotice = Boolean(standbyNotice && state.standbyNoticeFormat === "image" && state.standbyNoticeImageDataUrl);
  const standbyTextNotice = Boolean(standbyNotice && state.standbyNoticeFormat === "text" && state.standbyNoticeText);
  const usesSlideTheme = (live && state.contentType !== "personal" && !liveIllustratedSong) || standbyTextNotice;
  const liveBible = usesBibleIcmTheme(state);
  const isBible = live && state.contentType === "bible";
  const slideTheme = isBible ? "church" : state.slideBackgroundSource;
  const background = liveBible ? bibleBackgroundUrl : isBible ? state.songBackgroundDataUrl : usesSlideTheme ? state.slideBackgroundDataUrl : (standbyImageNotice || standbyDocNotice || liveIllustratedSong ? null : state.backgroundDataUrl);
  const titleWords = state.songTitle?.trim().split(/\s+/) ?? [];
  const titleFirstWord = titleWords[0] ?? "";
  const titleRemainder = titleWords.slice(1).join(" ");
  const canvasRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!live || liveIllustratedSong) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const fitTitle = () => {
      const title = titleRef.current;
      if (!title) return;
      title.style.removeProperty("font-size");
      title.style.whiteSpace = "nowrap";
      const high = Number.parseFloat(getComputedStyle(title).fontSize);
      if (!Number.isFinite(high) || high <= 0) return;
      const maxHeight = title.parentElement ? title.parentElement.clientHeight * 0.88 : title.clientHeight;
      const fits = () => title.scrollWidth <= title.clientWidth + 1 && title.scrollHeight <= maxHeight + 1;
      if (fits()) return;

      let low = Math.max(8, high * 0.45);
      let hi = high;
      let best = low;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const candidate = (low + hi) / 2;
        title.style.fontSize = `${candidate}px`;
        if (fits()) {
          best = candidate;
          low = candidate;
        } else {
          hi = candidate;
        }
      }
      title.style.fontSize = `${best}px`;
      if (fits()) return;

      title.style.whiteSpace = "normal";
      let wrapLow = Math.max(8, high * 0.35);
      let wrapHigh = high * 0.72;
      let wrapBest = wrapLow;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const candidate = (wrapLow + wrapHigh) / 2;
        title.style.fontSize = `${candidate}px`;
        if (fits()) {
          wrapBest = candidate;
          wrapLow = candidate;
        } else {
          wrapHigh = candidate;
        }
      }
      title.style.fontSize = `${wrapBest}px`;
    };

    const fitAll = () => {
      fitTitle();
    };

    const observer = new ResizeObserver(fitAll);
    observer.observe(canvas);
    fitAll();
    void document.fonts?.ready.then(fitAll);
    return () => observer.disconnect();
  }, [live, state.text, state.songTitle, state.songNumber, state.contentType, state.slidePosition, state.slideCount, state.projectionFont, state.bibleFontSize, state.songFontSize, state.contentType === "bible" ? state.bibleTheme : null]);

  return <div ref={canvasRef} className={`projection-canvas${state.contentType === "bible" ? ` bible-projection bible-size-${bibleFontSizeOf(state)}${liveBible ? " bible-icm" : ""}` : ""}${songSizeClass(state, liveIllustratedSong)}${state.contentType === "personal" || liveIllustratedSong || standbyDocNotice || standbyImageNotice ? " personal-projection-canvas" : ""}${usesSlideTheme ? ` slide-theme-${slideTheme}` : ""}${standbyTextNotice ? " standby-text-canvas" : ""}`} style={{ ...backgroundStyle(background, usesSlideTheme && slideTheme === "church"), ...(liveBible ? { backgroundSize: "100% 100%" } : {}), "--projection-font-family": `'${state.projectionFont}', sans-serif` } as CSSProperties}>
    {standbyDocNotice && state.standbyNoticeId && (state.standbyNoticeFormat === "pdf" || state.standbyNoticeFormat === "pptx") && <Suspense fallback={<div className="personal-slide-message">Abrindo aviso de espera…</div>}><PersonalSlideRenderer key={`standby:${state.standbyNoticeId}:${state.standbyNoticeFormat}`} presentation={{ id: state.standbyNoticeId, name: state.standbyNoticeName ?? "Aviso de espera", format: state.standbyNoticeFormat }} slidePosition={state.standbyNoticePosition} transition={state.projectionTransition ?? "push"} /></Suspense>}
    {standbyImageNotice && state.standbyNoticeImageDataUrl && <img className="standby-image-stage" src={state.standbyNoticeImageDataUrl} alt={state.standbyNoticeName ?? "Aviso de espera"} />}
    {standbyTextNotice && state.standbyNoticeText && <>
      <div className="standby-text-stage">
        {state.standbyNoticeName && <div className="standby-text-heading">{state.standbyNoticeName}</div>}
        <p className={`standby-text-body${state.standbyNoticeText.length > 180 ? " is-long" : ""}`}>{state.standbyNoticeText}</p>
      </div>
      {state.brandWatermarkDataUrl && <img className="projection-watermark" src={state.brandWatermarkDataUrl} alt="Igreja Cristã Maranata" />}
    </>}
    {liveIllustratedSong && state.illustratedImageUrl
      ? <img className="illustrated-slide-stage" src={state.illustratedImageUrl} alt="" />
      : live && state.contentType === "personal" && state.personalPresentationId && state.personalPresentationFormat
      ? <Suspense fallback={<div className="personal-slide-message">Abrindo apresentação…</div>}><PersonalSlideRenderer key={`${state.personalPresentationId}:${state.personalPresentationFormat}`} presentation={{ id: state.personalPresentationId, name: state.personalPresentationName ?? "Apresentação", format: state.personalPresentationFormat }} slidePosition={state.slidePosition ?? 1} transition={state.projectionTransition ?? "push"} /></Suspense>
      : live ? <>
      {state.contentType === "song" && state.songTitle
        ? <div className="projected-title-strip"><span>LOUVOR</span><strong ref={titleRef}>{state.songNumber !== null ? `${String(state.songNumber).padStart(2, "0")} - ${state.songTitle}` : state.songTitle}</strong><img className="projection-header-logo" src={headerLogoUrl} alt="Igreja Cristã Maranata" /></div>
        : state.contentType === "bible" && state.songTitle
        ? <div className="projected-title-strip bible-strip"><span>BÍBLIA</span><strong ref={titleRef}>{state.songTitle}</strong>{!liveBible && <img className="projection-header-logo" src={headerLogoUrl} alt="Igreja Cristã Maranata" />}</div>
        : state.songTitle && <div ref={headingRef} className={`projected-heading${state.contentType === "bible" ? " bible-reference" : ""}`}>
        {state.songNumber !== null ? <>
          <span className="projected-song-prefix"><span className="projected-song-number">{String(state.songNumber).padStart(2, "0")}</span><span>-</span><span>{titleFirstWord}</span></span>
          {titleRemainder && <strong>{titleRemainder}</strong>}
        </> : <strong>{state.songTitle}</strong>}
      </div>}
      {textLayers ?? <ProjectedSlideBody state={state} />}
      {!liveBible && state.brandWatermarkDataUrl && <img className="projection-watermark" src={state.brandWatermarkDataUrl} alt="Igreja Cristã Maranata" />}
    </> : null}
  </div>;
}

function ProjectedSlideBody({ state }: { state: ProjectionState }) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement & HTMLParagraphElement>(null);
  let bibleHeadingMaxSize = 0;

  useLayoutEffect(() => {
    const body = canvasRef.current;
    const canvas = body?.closest<HTMLElement>(".projection-canvas") ?? body;
    const text = textRef.current;
    if (!canvas || !text) return;

    const fitBibleHeadingToSize = (heading: HTMLDivElement, targetSize: number) => {
      targetSize = Math.min(targetSize, bibleHeadingMaxSize || targetSize);
      heading.style.fontSize = `${targetSize}px`;
      if (heading.scrollWidth <= heading.clientWidth + 1) return;
      let low = Math.max(8, targetSize * 0.45);
      let hi = targetSize;
      let best = low;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const candidate = (low + hi) / 2;
        heading.style.fontSize = `${candidate}px`;
        if (heading.scrollWidth <= heading.clientWidth + 1) {
          best = candidate;
          low = candidate;
        } else {
          hi = candidate;
        }
      }
      heading.style.fontSize = `${best}px`;
    };

    const fitText = () => {
      const bibleHeading = state.contentType === "bible" ? (headingRef.current ?? canvas.querySelector<HTMLDivElement>(".projected-heading.bible-reference")) : null;
      if (bibleHeading) {
        bibleHeading.style.removeProperty("font-size");
        bibleHeadingMaxSize = Number.parseFloat(getComputedStyle(bibleHeading).fontSize) || 0;
      }
      text.style.removeProperty("font-size");
      text.style.removeProperty("white-space");
      bibleHeading?.style.removeProperty("font-size");
      const high = Number.parseFloat(getComputedStyle(text).fontSize);
      if (!Number.isFinite(high) || high <= 0) return;

      const fits = () => {
        const inner = text.firstElementChild as HTMLElement | null;
        const innerWidthOk = !inner || inner.scrollWidth <= text.clientWidth + 1;
        return text.scrollHeight <= text.clientHeight + 1 && text.scrollWidth <= text.clientWidth + 1 && innerWidthOk;
      };

      const searchFit = (minSize: number, maxSize: number) => {
        let low = minSize;
        let hi = maxSize;
        let best = minSize;
        for (let attempt = 0; attempt < 14; attempt += 1) {
          const candidate = (low + hi) / 2;
          text.style.fontSize = `${candidate}px`;
          if (bibleHeading) fitBibleHeadingToSize(bibleHeading, candidate);
          if (fits()) {
            best = candidate;
            low = candidate;
          } else {
            hi = candidate;
          }
        }
        text.style.fontSize = `${best}px`;
        if (bibleHeading) fitBibleHeadingToSize(bibleHeading, best);
        return fits();
      };

      if (state.contentType === "song") {
        text.style.whiteSpace = "pre";
        if (fits()) return;
        const noWrapMin = Math.max(8, high * 0.42);
        if (searchFit(noWrapMin, high)) return;
        text.style.whiteSpace = "pre-wrap";
      }

      const bibleFits = searchFit(Math.max(8, high * 0.22), high);
      const isBible = state.contentType === "bible";
      if (isBible && bibleFits && text.querySelectorAll(".projected-verse").length === 1) {
        const wrappedSize = Number.parseFloat(text.style.fontSize) || high;
        const firstVerse = text.querySelector<HTMLElement>(".projected-verse");
        const verseLineHeight = Number.parseFloat(getComputedStyle(text).lineHeight) || wrappedSize * 1.3;
        const wrappedLines = Math.round((firstVerse?.getBoundingClientRect().height ?? text.scrollHeight) / verseLineHeight);
        if (wrappedLines > 1 && wrappedLines <= 3) {
          text.style.whiteSpace = "nowrap";
          text.style.fontSize = `${high}px`;
          if (bibleHeading) fitBibleHeadingToSize(bibleHeading, high);
          let singleLineSize = high;
          if (!fits()) {
            singleLineSize = 0;
            let low = Math.max(8, high * 0.22);
            let hi = high;
            for (let attempt = 0; attempt < 14; attempt += 1) {
              const candidate = (low + hi) / 2;
              text.style.fontSize = `${candidate}px`;
              if (fits()) {
                singleLineSize = candidate;
                low = candidate;
              } else {
                hi = candidate;
              }
            }
          }
          if (singleLineSize >= wrappedSize * 0.92) {
            text.style.fontSize = `${singleLineSize}px`;
            if (bibleHeading) fitBibleHeadingToSize(bibleHeading, singleLineSize);
          } else {
            text.style.removeProperty("white-space");
            text.style.fontSize = `${wrappedSize}px`;
            if (bibleHeading) fitBibleHeadingToSize(bibleHeading, wrappedSize);
          }
        }
      }
      if (!bibleFits && isBible) {
        let low = Math.max(8, high * 0.08);
        let hi = Math.max(8, high * 0.22);
        let best = low;
        text.style.whiteSpace = "normal";
        for (let attempt = 0; attempt < 10; attempt += 1) {
          const candidate = (low + hi) / 2;
          text.style.fontSize = `${candidate}px`;
          if (bibleHeading) fitBibleHeadingToSize(bibleHeading, candidate);
          if (fits()) {
            best = candidate;
            low = candidate;
          } else {
            hi = candidate;
          }
        }
        text.style.fontSize = `${best}px`;
        if (bibleHeading) fitBibleHeadingToSize(bibleHeading, best);
      }
    };

    const observer = new ResizeObserver(fitText);
    observer.observe(canvas);
    fitText();
    void document.fonts?.ready.then(fitText);
    return () => observer.disconnect();
  }, [state.text, state.songTitle, state.songNumber, state.contentType, state.slidePosition, state.slideCount, state.projectionFont, state.bibleFontSize, state.songFontSize, state.contentType === "bible" ? state.bibleTheme : null]);

  return <div ref={canvasRef} className="projection-slide-body">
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
  </div>;
}

type ProjectionTransition = ProjectionState["projectionTransition"];

type StageLayer = {
  key: number;
  state: ProjectionState;
  slideKey: string;
  groupKey: string;
  position: number | null;
  phase: "static" | "incoming" | "outgoing";
  direction: 1 | -1;
  transition: ProjectionTransition;
};

const PROJECTION_TRANSITION_MS = 360;

function isHeaderTextSlide(state: ProjectionState) {
  if (state.mode !== "CONTENT" || !state.text) return false;
  if (state.contentType === "bible") return true;
  return state.contentType === "song" && !(state.songMode === "illustrated" && Boolean(state.illustratedImageUrl));
}

function projectionSlideKeys(state: ProjectionState) {
  const live = state.mode === "CONTENT";
  if (!live) {
    const notice = state.standbyMode === "notice" ? `${state.standbyNoticeId ?? ""}:${state.standbyNoticePosition}` : "wallpaper";
    return { slideKey: `standby:${state.standbyMode}:${notice}`, groupKey: `standby:${state.standbyNoticeId ?? ""}`, position: state.standbyNoticePosition };
  }
  if (state.contentType === "bible") {
    return {
      slideKey: `bible:${state.bibleBookId}:${state.bibleChapter}:${state.bibleVerseNumbers.join(",")}:${state.text}`,
      groupKey: `bible:${state.bibleBookId}:${state.bibleChapter}`,
      position: state.bibleStartVerse,
    };
  }
  if (state.contentType === "personal") {
    return { slideKey: `personal:${state.personalPresentationId}:${state.slidePosition}`, groupKey: `personal:${state.personalPresentationId}`, position: state.slidePosition };
  }
  if (state.contentType === "song") {
    return {
      slideKey: `song:${state.songId}:${state.songMode}:${state.slidePosition}:${state.illustratedImageUrl ?? ""}:${state.text}`,
      groupKey: `song:${state.songId}:${state.songMode}`,
      position: state.slidePosition,
    };
  }
  return { slideKey: `live:${state.text}`, groupKey: "live", position: state.slidePosition };
}

function isPersonalDocumentSlide(state: ProjectionState) {
  if (state.mode === "CONTENT") return state.contentType === "personal" && Boolean(state.personalPresentationId);
  return state.mode === "STANDBY" && state.standbyMode === "notice" && Boolean(state.standbyNoticeId)
    && (state.standbyNoticeFormat === "pdf" || state.standbyNoticeFormat === "pptx");
}

function keepsPersonalSlideRenderer(previous: ProjectionState, next: ProjectionState) {
  if (!isPersonalDocumentSlide(previous) || !isPersonalDocumentSlide(next)) return false;
  if (previous.mode === "CONTENT") {
    return next.mode === "CONTENT" && previous.personalPresentationId === next.personalPresentationId
      && previous.personalPresentationFormat === next.personalPresentationFormat;
  }
  return next.mode === "STANDBY" && previous.standbyNoticeId === next.standbyNoticeId
    && previous.standbyNoticeFormat === next.standbyNoticeFormat;
}

function ProjectionStage({ state }: { state: ProjectionState }) {
  const counterRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const [layers, setLayers] = useState<StageLayer[]>(() => [{
    key: 0, state, ...projectionSlideKeys(state), phase: "static", direction: 1, transition: "none",
  }]);

  useLayoutEffect(() => {
    const keys = projectionSlideKeys(state);
    setLayers((current) => {
      const top = [...current].reverse().find((layer) => layer.phase !== "outgoing") ?? current[current.length - 1];
      if (top.slideKey === keys.slideKey) {
        return current.map((layer) => layer === top ? { ...layer, state } : layer);
      }
      if (keepsPersonalSlideRenderer(top.state, state)) {
        return [{ ...top, state, ...keys, phase: "static", transition: "none" }];
      }
      const transition = state.projectionTransition ?? "push";
      counterRef.current += 1;
      const direction: 1 | -1 = top.groupKey === keys.groupKey && top.position !== null && keys.position !== null && keys.position < top.position ? -1 : 1;
      const incoming: StageLayer = { key: counterRef.current, state, ...keys, phase: transition === "none" ? "static" : "incoming", direction, transition };
      if (transition === "none") return [incoming];
      const outgoing: StageLayer = { ...top, phase: "outgoing", direction, transition };
      return [outgoing, incoming];
    });
  }, [state]);

  const animatingKey = layers.find((layer) => layer.phase === "incoming")?.key ?? null;
  useEffect(() => {
    if (animatingKey === null) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setLayers((current) => current
        .filter((layer) => layer.phase !== "outgoing" && (layer.phase !== "incoming" || layer.key === animatingKey))
        .map((layer) => layer.phase === "incoming" ? { ...layer, phase: "static" as const } : layer));
    }, PROJECTION_TRANSITION_MS + 60);
  }, [animatingKey]);

  useEffect(() => () => { if (timerRef.current !== null) window.clearTimeout(timerRef.current); }, []);

  const topLayer = [...layers].reverse().find((layer) => layer.phase !== "outgoing") ?? layers[layers.length - 1];
  const fixedHeader = layers.every((layer) => isHeaderTextSlide(layer.state))
    && layers.every((layer) => resolvedVisualTheme(layer.state) === resolvedVisualTheme(topLayer.state));
  if (fixedHeader) {
    const animating = layers.some((layer) => layer.phase !== "static");
    return <div className="projection-stage">
      <div className="projection-stage-layer">
        <ProjectionCanvas state={topLayer.state} textLayers={<div className={"projection-text-stage" + (animating ? " is-animating" : "")}>
          {layers.map((layer) => <div
            key={layer.key}
            className={"projection-text-layer" + (layer.phase === "static" ? "" : " is-" + layer.phase + " transition-" + layer.transition + (layer.direction === -1 ? " from-previous" : ""))}
            aria-hidden={layer.phase === "outgoing" ? true : undefined}
          >
            <ProjectedSlideBody state={layer.state} />
          </div>)}
        </div>} />
      </div>
    </div>;
  }

  return <div className="projection-stage">
    {layers.map((layer) => <div
      key={layer.key}
      className={`projection-stage-layer${layer.phase === "static" ? "" : ` is-${layer.phase} transition-${layer.transition}${layer.direction === -1 ? " from-previous" : ""}`}`}
      aria-hidden={layer.phase === "outgoing" ? true : undefined}
    >
      <ProjectionCanvas state={layer.state} />
    </div>)}
  </div>;
}

const PROJECTION_TRANSITIONS: Array<{ id: ProjectionTransition; title: string; description: string }> = [
  { id: "push", title: "Deslizar (Empurrar)", description: "O slide novo empurra o anterior para o lado, como no PowerPoint." },
  { id: "fade", title: "Dissolver (Fade)", description: "O slide novo surge suavemente sobre o anterior." },
  { id: "zoom", title: "Zoom suave", description: "O slide novo entra com um leve zoom e aparece aos poucos." },
  { id: "wipe", title: "Cortina (Revelar)", description: "O slide novo é revelado como uma cortina abrindo." },
  { id: "none", title: "Nenhuma", description: "Troca direta, sem efeito." },
];

type BibleFontSize = ProjectionState["bibleFontSize"];

const BIBLE_FONT_SIZES: Array<{ id: BibleFontSize; title: string; description: string; sample: number }> = [
  { id: "compact", title: "Compacta", description: "Menor e com mais respiro. Boa para ler de perto ou em telas muito grandes.", sample: 15 },
  { id: "medium", title: "Média", description: "Um pouco menor que o padrão, discreta e confortável.", sample: 18 },
  { id: "balanced", title: "Padrão", description: "Equilibrada e profissional, legível de 1 m a 10 m.", sample: 21 },
  { id: "large", title: "Grande", description: "Mais destaque para quem está mais longe.", sample: 25 },
  { id: "xlarge", title: "Extra grande", description: "Máximo impacto, para leitura a 10 m ou mais em TV menor.", sample: 29 },
];

function bibleFontSizeOf(state: ProjectionState): BibleFontSize {
  return state.bibleFontSize ?? "balanced";
}

function BibleFontSizePicker({ state, onSelect, compact = false }: { state: ProjectionState; onSelect: (size: BibleFontSize) => void; compact?: boolean }) {
  const current = bibleFontSizeOf(state);
  if (compact) {
    return <div className="bible-size-quick" role="group" aria-label="Tamanho da fonte da Bíblia">
      <span>Tamanho da fonte</span>
      {BIBLE_FONT_SIZES.map((item) => <button key={item.id} type="button" className={current === item.id ? "selected" : ""} aria-pressed={current === item.id} title={`${item.title}: ${item.description}`} onClick={() => onSelect(item.id)}>{item.title}</button>)}
    </div>;
  }
  return <div className="bible-size-grid">{BIBLE_FONT_SIZES.map((item) => { const selected = current === item.id; return <button key={item.id} type="button" className={`bible-size-choice${selected ? " selected" : ""}`} aria-pressed={selected} onClick={() => onSelect(item.id)} title={`Usar tamanho ${item.title}`}>
    <span className="bible-size-sample" style={{ fontSize: `${item.sample}px` }} aria-hidden="true">Aa</span>
    <strong>{item.title}</strong><small>{item.description}</small>{selected && <b className="theme-selected-check" aria-label="Selecionado">✓</b>}
  </button>; })}</div>;
}


type SongFontSize = ProjectionState["songFontSize"];

const SONG_FONT_SIZES: Array<{ id: SongFontSize; title: string; description: string; sample: number }> = [
  { id: "compact", title: "Compacta", description: "Menor que o padrão, com a letra mais discreta.", sample: 15 },
  { id: "medium", title: "Média", description: "Um pouco menor que o padrão.", sample: 18 },
  { id: "balanced", title: "Padrão", description: "Tamanho original do aplicativo, com o ajuste automático de sempre.", sample: 21 },
  { id: "large", title: "Grande", description: "Maior que o padrão quando a estrofe tem espaço sobrando.", sample: 25 },
  { id: "xlarge", title: "Extra grande", description: "Maior tamanho, para quem está mais longe.", sample: 29 },
];

function songFontSizeOf(state: ProjectionState): SongFontSize {
  return state.songFontSize ?? "balanced";
}

// Padrão não recebe classe: o louvor em texto fica 100% igual ao app original.
function songSizeClass(state: ProjectionState, illustrated: boolean) {
  const size = songFontSizeOf(state);
  if (state.contentType !== "song" || illustrated || size === "balanced") return "";
  return ` song-projection song-size-${size}`;
}

function SongFontSizePicker({ state, onSelect, compact = false }: { state: ProjectionState; onSelect: (size: SongFontSize) => void; compact?: boolean }) {
  const current = songFontSizeOf(state);
  if (compact) {
    return <div className="bible-size-quick song-size-quick" role="group" aria-label="Tamanho da fonte dos Louvores">
      <span>Tamanho da fonte</span>
      {SONG_FONT_SIZES.map((item) => <button key={item.id} type="button" className={current === item.id ? "selected" : ""} aria-pressed={current === item.id} title={`${item.title}: ${item.description}`} onClick={() => onSelect(item.id)}>{item.title}</button>)}
    </div>;
  }
  return <div className="bible-size-grid song-size-grid">{SONG_FONT_SIZES.map((item) => { const selected = current === item.id; return <button key={item.id} type="button" className={`bible-size-choice song-size-choice${selected ? " selected" : ""}`} aria-pressed={selected} onClick={() => onSelect(item.id)} title={`Usar tamanho ${item.title}`}>
    <span className="bible-size-sample song-size-sample" style={{ fontSize: `${item.sample}px` }} aria-hidden="true">Aa</span>
    <strong>{item.title}</strong><small>{item.description}</small>{selected && <b className="theme-selected-check" aria-label="Selecionado">✓</b>}
  </button>; })}</div>;
}

function TemplatesPanel({ state, notices, onSelectTheme, onSelectBibleTheme, onSelectDbNotice, onChooseNotice, onSetStandbyMode, onSetNoticePosition, onSelectTransition, onSelectBibleFontSize, onSelectSongFontSize }: {
  state: ProjectionState;
  notices: StandbyNoticeItem[];
  onSelectTheme: (source: ProjectionState["slideBackgroundSource"]) => void;
  onSelectBibleTheme: (theme: ProjectionState["bibleTheme"]) => void;
  onSelectDbNotice: (id: string) => void;
  onChooseNotice: () => void;
  onSetStandbyMode: (mode: ProjectionState["standbyMode"]) => void;
  onSetNoticePosition: (position: number, count: number) => void;
  onSelectTransition: (transition: ProjectionTransition) => void;
  onSelectBibleFontSize: (size: BibleFontSize) => void;
  onSelectSongFontSize: (size: SongFontSize) => void;
}) {
  const [noticePosition, setNoticePosition] = useState(state.standbyNoticePosition);
  const [noticeCount, setNoticeCount] = useState(state.standbyNoticeSlideCount);
  useEffect(() => { setNoticePosition(state.standbyNoticePosition); }, [state.standbyNoticeId, state.standbyNoticePosition]);
  useEffect(() => { setNoticeCount(state.standbyNoticeSlideCount); }, [state.standbyNoticeId, state.standbyNoticeSlideCount]);
  const themes = [
    { source: "blue-night" as const, title: "Azul marinho" },
    { source: "blue-ocean" as const, title: "Azul oceano" },
  ];
  const isLocalDocNotice = Boolean(
    state.standbyNoticeId && state.standbyNoticeSource === "local"
    && (state.standbyNoticeFormat === "pdf" || state.standbyNoticeFormat === "pptx"),
  );
  const isLocalImageNotice = Boolean(
    state.standbyNoticeId && state.standbyNoticeSource === "local"
    && state.standbyNoticeFormat === "image" && state.standbyNoticeImageDataUrl,
  );
  return <section className="templates-page">
    <header className="templates-page-heading"><div><div className="eyebrow">APARÊNCIA E TELA DE ESPERA</div><h2>Templates</h2><p>Escolha o fundo dos slides e defina o aviso fixo da tela auxiliar durante a espera. Ao projetar qualquer louvor, Bíblia ou estudo, a projeção assume prioridade total.</p></div></header>
    <section className="templates-section"><div className="templates-section-title"><div><h3>Tema dos Louvores</h3><p>A tarja vermelha com o título do louvor é fixa e aparece sobre qualquer tema.</p></div><span className="template-current">Ativo: {slideBackgroundLabel(state.slideBackgroundSource)}</span></div>
      <div className="templates-theme-grid">{themes.map((theme) => <button key={theme.source} className={`theme-gallery-card${state.slideBackgroundSource === theme.source ? " selected" : ""}`} onClick={() => onSelectTheme(theme.source)} title={`Usar ${theme.title}`}>
        <span className={`template-background-sample slide-theme-${theme.source}`}><b className="template-sample-label">{theme.source === "blue-ocean" ? "CLARO" : "ESCURO"}</b>{state.brandWatermarkDataUrl && <img className="background-option-watermark" src={state.brandWatermarkDataUrl} alt="" />}</span>
        <span className="theme-gallery-card-label">{theme.title}</span>{state.slideBackgroundSource === theme.source && <b className="theme-selected-check" aria-label="Selecionado">✓</b>}
      </button>)}</div>
    </section>
    <section className="templates-section bible-theme-section"><div className="templates-section-title"><div><h3>Tema da Bíblia</h3><p>Vale só para os versículos da Bíblia e é independente do tema dos Louvores. O Padrão azul usa sempre o fundo azul padrão da ICM.</p></div><span className="template-current">Ativo: {state.bibleTheme === "blue" ? "Padrão azul" : "ICM Vermelho"}</span></div>
      <div className="templates-theme-grid bible-theme-grid">{([
        { id: "blue" as const, title: "Padrão azul" },
        { id: "icm-red" as const, title: "ICM Vermelho" },
      ]).map((theme) => {
        const selected = (state.bibleTheme ?? "icm-red") === theme.id;
        return <button key={theme.id} className={selected ? "theme-gallery-card selected" : "theme-gallery-card"} aria-pressed={selected} onClick={() => onSelectBibleTheme(theme.id)} title="Usar este tema na Bíblia">
          {theme.id === "blue"
            ? <span className={"template-background-sample bible-theme-sample bible-theme-sample-blue church-sample"}><span className="bible-theme-sample-title">Isaías 4:6</span><span>Versículo</span></span>
            : <span className="template-background-sample bible-theme-sample" style={{ backgroundImage: 'url("' + bibleBackgroundUrl + '")' }}><span className="bible-theme-sample-title">Isaías 4:6</span><span>Versículo</span></span>}
          <span className="theme-gallery-card-label">{theme.title}</span>{selected && <b className="theme-selected-check" aria-label="Selecionado">✓</b>}
        </button>;
      })}</div>
    </section>
    <section className="templates-section transition-template-section"><div className="templates-section-title"><div><h3>Transição entre slides</h3><p>Efeito visual na tela de projeção ao trocar louvores, versículos, slides ilustrados e avisos. Trocas rápidas sempre mostram o último slide escolhido.</p></div><span className="template-current">Ativo: {PROJECTION_TRANSITIONS.find((item) => item.id === (state.projectionTransition ?? "push"))?.title}</span></div>
      <div className="transition-choice-grid">{PROJECTION_TRANSITIONS.map((item) => { const selected = (state.projectionTransition ?? "push") === item.id; return <button key={item.id} className={`transition-choice${selected ? " selected" : ""}`} onClick={() => onSelectTransition(item.id)} title={`Usar transição ${item.title}`}>
        <span className={`transition-choice-sample sample-${item.id}`} aria-hidden="true" />
        <strong>{item.title}</strong><small>{item.description}</small>{selected && <b className="theme-selected-check" aria-label="Selecionado">✓</b>}
      </button>; })}</div>
    </section>
    <section className="templates-section bible-size-template-section"><div className="templates-section-title"><div><h3>Tamanho da fonte da Bíblia</h3><p>Vale só para a projeção de versículos; os louvores não mudam. O ajuste automático continua reduzindo versículos longos para nunca cortar o texto. A escolha fica salva e aparece na hora na projeção e na prévia.</p></div><span className="template-current">Ativo: {BIBLE_FONT_SIZES.find((item) => item.id === bibleFontSizeOf(state))?.title}</span></div>
      <BibleFontSizePicker state={state} onSelect={onSelectBibleFontSize} />
    </section>
    <section className="templates-section song-size-template-section"><div className="templates-section-title"><div><h3>Tamanho da fonte dos Louvores</h3><p>Vale só para louvores projetados em texto; a Bíblia e os slides infantis ilustrados não mudam. No Padrão, o louvor segue exatamente o tamanho original do aplicativo. O ajuste automático continua reduzindo estrofes longas para nunca cortar o texto. A escolha fica salva e aparece na hora na projeção e na prévia.</p></div><span className="template-current">Ativo: {SONG_FONT_SIZES.find((item) => item.id === songFontSizeOf(state))?.title}</span></div>
      <SongFontSizePicker state={state} onSelect={onSelectSongFontSize} />
    </section>
    <section className="templates-section standby-template-section"><div className="templates-section-title"><div><h3>Template da tela de espera</h3><p>Use a página inicial do desktop como Padrão, clique em um aviso da biblioteca abaixo ou salve um novo arquivo (PNG, JPG, PDF ou PPTX).</p></div><button className="personal-select-button" onClick={onChooseNotice}>Novo aviso (PNG/JPG/PDF/PPTX)</button></div>
      <div className="template-choice-row">
        <button className={`template-choice${state.standbyMode === "wallpaper" ? " selected" : ""}`} onClick={() => onSetStandbyMode("wallpaper")}><span className="standby-wallpaper-sample">PADRÃO</span><strong>Padrão (Desktop do notebook)</strong></button>
        <button className={`template-choice${state.standbyMode === "notice" ? " selected" : ""}`} disabled={!state.standbyNoticeId} onClick={() => onSetStandbyMode("notice")}><span className="standby-notice-sample">AVISO ATIVO</span><strong>{state.standbyNoticeName ?? "Nenhum aviso selecionado"}</strong></button>
      </div>
      {notices.length > 0 && <div className="standby-gallery-block">
        <div className="standby-gallery-header"><h4>Avisos da biblioteca ({notices.length})</h4><span>Clique para fixar na tela de espera</span></div>
        <div className="standby-notice-gallery">
          {notices.map((item) => {
            const selected = state.standbyMode === "notice" && state.standbyNoticeSource === "db" && state.standbyNoticeId === item.id;
            return <button key={item.id} className={`notice-gallery-card${selected ? " selected" : ""}`} onClick={() => onSelectDbNotice(item.id)} title={`Usar aviso: ${item.title}`}>
              <span className={`notice-thumb-frame${item.kind === "text" ? ` is-text slide-theme-${state.slideBackgroundSource}` : ""}`}>
                {item.kind === "image" && item.imageDataUrl
                  ? <img className="notice-thumb-img" src={item.imageDataUrl} alt={item.title} />
                  : <span className="notice-thumb-text">{item.contentText}</span>}
                <span className="notice-kind-badge">{item.kind === "image" ? "IMAGEM" : "TEXTO"}</span>
              </span>
              <span className="notice-gallery-label">{item.title}</span>
              {selected && <b className="theme-selected-check" aria-label="Selecionado">✓</b>}
            </button>;
          })}
        </div>
      </div>}
      {isLocalImageNotice && state.standbyNoticeImageDataUrl && <div className="standby-notice-editor">
        <div className="standby-notice-preview standby-local-image-preview"><img className="standby-image-stage" src={state.standbyNoticeImageDataUrl} alt={state.standbyNoticeName ?? "Aviso local"} /></div>
      </div>}
      {isLocalDocNotice && state.standbyNoticeId && (state.standbyNoticeFormat === "pdf" || state.standbyNoticeFormat === "pptx") && <div className="standby-notice-editor">
        <div className="standby-notice-preview"><PersonalSlideRenderer key={`template-notice:${state.standbyNoticeId}`} presentation={{ id: state.standbyNoticeId, name: state.standbyNoticeName ?? "Aviso", format: state.standbyNoticeFormat }} slidePosition={noticePosition} onSlideCount={(count) => { setNoticeCount(count); if (state.standbyNoticeSlideCount !== count) onSetNoticePosition(noticePosition, count); }} /></div>
        <div className="standby-notice-controls"><button disabled={noticePosition <= 1} onClick={() => { const next = Math.max(1, noticePosition - 1); setNoticePosition(next); onSetNoticePosition(next, noticeCount); }}>‹</button><span>Slide {noticePosition} de {noticeCount}</span><button disabled={noticePosition >= noticeCount} onClick={() => { const next = Math.min(noticeCount, noticePosition + 1); setNoticePosition(next); onSetNoticePosition(next, noticeCount); }}>›</button></div>
      </div>}
    </section>
  </section>;
}

function StanzaPreviewCard({
  slide,
  selected,
  live = false,
  songLive = false,
  cascadePosition,
  onSelect,
  onProject,
}: {
  slide: SongDetails["slides"][number];
  selected: boolean;
  live?: boolean;
  songLive?: boolean;
  cascadePosition: "previous" | "current" | "next";
  onSelect: () => void;
  onProject: () => void;
}) {
  return <article
    data-active-slide={cascadePosition === "current"}
    aria-current={selected ? "true" : undefined}
    className={`stanza-card cascade-${cascadePosition}${selected ? " selected" : ""}${live ? " is-live" : ""}`}
    onClick={onSelect}
    onDoubleClick={onProject}
    title={live || songLive ? "Louvor em projeção" : "Clique para selecionar; dê dois cliques para projetar"}
  >
    <div className="stanza-card-heading"><span className="stanza-heading-label">ESTROFE {slide.position}{(selected || live) && <b className={"slide-state-badge" + (live ? " is-live" : "")}>{live ? "AO VIVO" : "SELECIONADO"}</b>}</span>{!live && !songLive && <span className="stanza-hint">Duplo clique para projetar</span>}</div>
    <p><SongTextContent text={slide.text} /></p>
  </article>;
}


function VerticalSlideList({ className, activePosition, groupKey, label, children }: {
  className: string;
  activePosition: number;
  groupKey: string;
  label: string;
  children: ReactNode;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const previousGroup = useRef<string | null>(null);
  const pointerClick = useRef(false);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const initial = previousGroup.current !== groupKey;
    previousGroup.current = groupKey;
    const clicked = pointerClick.current;
    pointerClick.current = false;

    const updateTail = () => {
      const cards = Array.from(list.children) as HTMLElement[];
      const active = cards.find((card) => card.dataset.activeSlide === "true");
      if (!active) return;
      let remaining = 0;
      for (const card of cards.slice(cards.indexOf(active) + 1)) remaining += card.getBoundingClientRect().height + 10;
      const space = Math.max(0, list.clientHeight - 8 - active.getBoundingClientRect().height - remaining - 10);
      list.style.setProperty("--slide-tail", space + "px");
    };

    const scrollToActive = (instant: boolean) => {
      updateTail();
      const active = list.querySelector<HTMLElement>(':scope > [data-active-slide="true"]');
      if (!active) return;
      const top = list.scrollTop + active.getBoundingClientRect().top - list.getBoundingClientRect().top
        - list.clientTop - Number.parseFloat(getComputedStyle(list).paddingTop);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      list.scrollTo({ top: Math.max(0, top), behavior: instant || reduced ? "auto" : "smooth" });
    };

    let timer: number | undefined;
    // Dá tempo para o duplo clique atingir o mesmo slide antes de reposicionar a lista.
    if (clicked && !initial) timer = window.setTimeout(() => scrollToActive(false), 350);
    else scrollToActive(initial);

    let firstResize = true;
    const resizeObserver = new ResizeObserver(() => {
      if (firstResize) {
        firstResize = false;
        return;
      }
      if (timer !== undefined) return;
      scrollToActive(true);
    });
    resizeObserver.observe(list);
    const cardsObserver = new ResizeObserver(() => updateTail());
    Array.from(list.children).forEach((card) => cardsObserver.observe(card));

    const cancelTimer = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };
    list.addEventListener("wheel", cancelTimer, { passive: true });
    return () => {
      cancelTimer();
      resizeObserver.disconnect();
      cardsObserver.disconnect();
      list.removeEventListener("wheel", cancelTimer);
    };
  }, [activePosition, groupKey]);

  return <div
    ref={listRef}
    key={groupKey}
    className={className + " vertical-slide-list"}
    aria-label={label}
    onClickCapture={(event) => {
      const target = event.target as HTMLElement;
      if (event.detail > 0 && target.closest(".stanza-card, .illustrated-slide-card")) {
        pointerClick.current = true;
        window.setTimeout(() => { pointerClick.current = false; }, 0);
      }
    }}
  >{children}</div>;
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
    songTitle: null, songMode: "text", illustratedImageUrl: null, slidePosition: null, slideCount: null, bibleBookId: null,
    bibleChapter: null, bibleStartVerse: null, bibleEndVerse: null, bibleVerseNumbers: [],
    personalPresentationId: null, personalPresentationName: null, personalPresentationFormat: null, backgroundDataUrl: null,
    backgroundSource: null, slideBackgroundDataUrl: null, slideBackgroundSource: "blue-night", projectionTemplate: "red-title-strip", bibleTheme: "icm-red", standbyMode: "wallpaper", standbyNoticeId: null, standbyNoticeName: null, standbyNoticeFormat: null, standbyNoticeSource: null, standbyNoticeImageDataUrl: null, standbyNoticeText: null, standbyNoticePosition: 1, standbyNoticeSlideCount: 1, projectionFont: "Segoe UI", projectionTransition: "push", bibleFontSize: "balanced", songFontSize: "balanced",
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
  const [songViewMode, setSongViewMode] = useState<"text" | "illustrated">("text");
  const [illustratedStatus, setIllustratedStatus] = useState<IllustratedCacheStatusInfo | null>(null);
  const [libraryMode, setLibraryMode] = useState<"songs" | "bible" | "personal" | "templates">("songs");
  const [personalPresentation, setPersonalPresentation] = useState<PersonalPresentation | null>(null);
  const [personalSlidePosition, setPersonalSlidePosition] = useState(1);
  const [personalSlideCount, setPersonalSlideCount] = useState(0);
  const [personalPlaylist, setPersonalPlaylist] = useState<PersonalPlaylistPanelItem[]>([]);
  const personalPlaylistRef = useRef<PersonalPlaylistPanelItem[]>([]);
  const personalPresentationRef = useRef<PersonalPresentation | null>(null);
  const personalSlidePositionRef = useRef(1);
  const pendingPersonalProjectRef = useRef<string | null>(null);
  const [selectedBookId, setSelectedBookId] = useState("");
  const [bookQuery, setBookQuery] = useState("");
  const [bookFilterFocused, setBookFilterFocused] = useState(false);
  const [bookDropdownOpen, setBookDropdownOpen] = useState(false);
  const [highlightedBookId, setHighlightedBookId] = useState<string | null>(null);
  const [chapterNumber, setChapterNumber] = useState(1);
  const [draftChapterNumber, setDraftChapterNumber] = useState("1");
  const [bibleChapter, setBibleChapter] = useState<BibleChapter | null>(null);
  const [selectedVerse, setSelectedVerse] = useState(1);
  const [draftVerse, setDraftVerse] = useState("1");
  const [multiSelectionEnabled, setMultiSelectionEnabled] = useState(false);
  const [selectedMultiVerses, setSelectedMultiVerses] = useState<number[]>([]);
  const [biblePlaylist, setBiblePlaylist] = useState<BiblePlaylistItem[]>([]);
  const [selectedBiblePlaylistId, setSelectedBiblePlaylistId] = useState<string | null>(null);
  const [savedPlaylistsHydrated, setSavedPlaylistsHydrated] = useState(0);
  const [liveBibleItemId, setLiveBibleItemId] = useState<string | null>(null);
  const liveBibleItemIdRef = useRef<string | null>(null);
  const biblePanelFollowsLiveRef = useRef(true);
  const lastLiveBibleKeyRef = useRef("");
  const [error, setError] = useState("");
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo | null>(null);
  const [dataRevision, setDataRevision] = useState(0);
  const [standbyNotices, setStandbyNotices] = useState<StandbyNoticeItem[]>([]);
  const [retryingSync, setRetryingSync] = useState(false);
  const bookFilterRef = useRef<HTMLInputElement>(null);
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
    // Defensivo: se a ponte do preload não expuser a API de ilustrados, a tela não pode ficar preta.
    if (typeof window.projectionApp.getIllustratedCacheStatus === "function") {
      window.projectionApp.getIllustratedCacheStatus().then(setIllustratedStatus).catch(() => undefined);
    }
    const unsubscribeSync = window.projectionApp.onSyncStatus(setSyncStatus);
    const unsubscribeIllustrated = typeof window.projectionApp.onIllustratedStatus === "function"
      ? window.projectionApp.onIllustratedStatus(setIllustratedStatus)
      : () => {};
    const unsubscribeData = window.projectionApp.onDataChanged(() => setDataRevision((value) => value + 1));
    return () => { unsubscribe(); unsubscribeSync(); unsubscribeIllustrated(); unsubscribeData(); };
  }, [projectionView]);

  const songPlaylistHydratedRef = useRef(false);
  const biblePlaylistHydratedRef = useRef(false);

  useEffect(() => {
    if (projectionView) return;
    let cancelled = false;
    const readLocal = (key: string) => {
      try { return JSON.parse(window.localStorage.getItem(key) || "null"); } catch { return null; }
    };
    const songLoad = typeof window.projectionApp.getSavedSongPlaylist === "function"
      ? window.projectionApp.getSavedSongPlaylist()
      : Promise.resolve(readLocal("song-playlist"));
    const bibleLoad = typeof window.projectionApp.getSavedBiblePlaylist === "function"
      ? window.projectionApp.getSavedBiblePlaylist()
      : Promise.resolve(readLocal("bible-playlist"));
    Promise.allSettled([songLoad, bibleLoad]).then(([songsResult, bibleResult]) => {
      if (cancelled) return;
      if (songsResult.status === "fulfilled" && songsResult.value && Array.isArray(songsResult.value.items)) {
        const items = songsResult.value.items.filter((song: SongSummary) => song && typeof song.id === "string" && typeof song.title === "string");
        if (items.length > 0) {
          setPlaylist((current) => (current.length > 0 ? current : items));
          const selectedId = songsResult.value.selectedId;
          if (selectedId && items.some((song: SongSummary) => song.id === selectedId)) {
            setSelectedPlaylistSongId((current) => current ?? selectedId);
          }
        }
      }
      songPlaylistHydratedRef.current = songsResult.status === "fulfilled";
      if (bibleResult.status === "fulfilled" && bibleResult.value && Array.isArray(bibleResult.value.items)) {
        const items = bibleResult.value.items.filter((item: BiblePlaylistItem) => item && typeof item.id === "string" && Array.isArray(item.verseNumbers));
        if (items.length > 0) {
          setBiblePlaylist((current) => (current.length > 0 ? current : items));
          const selectedId = bibleResult.value.selectedId;
          if (selectedId && items.some((item: BiblePlaylistItem) => item.id === selectedId)) {
            setSelectedBiblePlaylistId((current) => current ?? selectedId);
          }
        }
      }
      biblePlaylistHydratedRef.current = bibleResult.status === "fulfilled";
      setSavedPlaylistsHydrated((value) => value + 1);
    });
    return () => { cancelled = true; };
  }, [projectionView]);

  useEffect(() => {
    if (projectionView || !songPlaylistHydratedRef.current) return;
    const payload = { items: playlist, selectedId: selectedPlaylistSongId };
    if (typeof window.projectionApp.saveSongPlaylist === "function") {
      void window.projectionApp.saveSongPlaylist(payload).catch(() => undefined);
      return;
    }
    try { window.localStorage.setItem("song-playlist", JSON.stringify(payload)); } catch { /* Sem armazenamento local disponivel. */ }
  }, [projectionView, playlist, selectedPlaylistSongId, savedPlaylistsHydrated]);

  useEffect(() => {
    if (projectionView || !biblePlaylistHydratedRef.current) return;
    const payload = { items: biblePlaylist, selectedId: selectedBiblePlaylistId };
    if (typeof window.projectionApp.saveBiblePlaylist === "function") {
      void window.projectionApp.saveBiblePlaylist(payload).catch(() => undefined);
      return;
    }
    try { window.localStorage.setItem("bible-playlist", JSON.stringify(payload)); } catch { /* Sem armazenamento local disponivel. */ }
  }, [projectionView, biblePlaylist, selectedBiblePlaylistId, savedPlaylistsHydrated]);

  useEffect(() => {
    if (projectionView || typeof window.projectionApp.getPersonalPlaylist !== "function") return;
    window.projectionApp.getPersonalPlaylist()
      .then((stored) => {
        applyPersonalPlaylist(stored);
      })
      .catch(() => undefined);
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
      setSongViewMode(state.songMode);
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
        setBookQuery(data.books[0]?.name ?? "");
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
    if (projectionView) return;
    if (state.mode !== "CONTENT" || state.contentType !== "bible" || !state.bibleBookId || state.bibleChapter == null || state.bibleStartVerse == null) {
      lastLiveBibleKeyRef.current = "";
      return;
    }
    const key = `${state.bibleBookId}:${state.bibleChapter}:${state.bibleVerseNumbers.join(",")}`;
    if (lastLiveBibleKeyRef.current === key) return;
    lastLiveBibleKeyRef.current = key;
    const liveItemId = liveBibleItemIdRef.current;
    if (liveItemId) setBiblePlaylist((current) => rememberBiblePosition(current, liveItemId, state.bibleVerseNumbers));
    if (!biblePanelFollowsLiveRef.current) return;
    if (selectedBookId !== state.bibleBookId) {
      setSelectedBookId(state.bibleBookId);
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
  }, [projectionView, state.mode, state.contentType, state.bibleBookId, state.bibleChapter, state.bibleStartVerse, state.bibleVerseNumbers.join(",")]);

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
          setSelectedVerse((prev) => Math.max(1, Math.min(data.verses.length, prev)));
          setDraftVerse((prev) => {
            if (!prev) return prev;
            const parsed = Number.parseInt(prev, 10);
            if (!Number.isFinite(parsed) || parsed < 1) return "1";
            return String(Math.min(data.verses.length, parsed));
          });
          setMultiSelectionEnabled(false);
          setSelectedMultiVerses([]);
          setError("");
        }
      })
      .catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  }, [projectionView, syncStatus?.lastSyncAt, selectedBookId, chapterNumber, dataRevision, bibleChapter]);

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  useEffect(() => {
    if (projectionView || libraryMode !== "bible" || !bibleChapter) return;
    const list = bibleVerseListRef.current;
    const verse = list?.querySelector<HTMLElement>(`[data-verse="${selectedVerse}"]`);
    if (!list || !verse) return;
    const top = list.scrollTop + verse.getBoundingClientRect().top - list.getBoundingClientRect().top
      - list.clientTop - Number.parseFloat(getComputedStyle(list).paddingTop);
    list.scrollTo({
      top: Math.max(0, top),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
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
  const bibleFiltersLocked = false;
  const bibleLiveActive = projectionLocked && state.contentType === "bible";
  const biblePanelShowsLiveChapter = isLiveBibleChapter(state, bibleChapter?.book.id, bibleChapter?.chapter);
  const bibleBooks = bootstrap?.books ?? [];
  const selectedBook = bibleBooks.find((book) => book.id === selectedBookId) ?? null;
  const selectedBookName = selectedBook?.name ?? "";
  const trimmedBookQuery = bookQuery.trim();
  const normBookQuery = normalizeFilterText(trimmedBookQuery);
  const filteredBibleBooks = !bookFilterFocused || !normBookQuery || normBookQuery === normalizeFilterText(selectedBookName)
    ? bibleBooks
    : bibleBooks
        .map((book) => ({
          book,
          score: Math.max(
            scoreTargetCompatibility(normBookQuery, normalizeFilterText(book.name)),
            scoreTargetCompatibility(normBookQuery, normalizeFilterText(book.abbreviation)),
          ),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.book.canonical_order - b.book.canonical_order)
        .map((entry) => entry.book);
  const visibleBibleBooks = filteredBibleBooks.length > 0 ? filteredBibleBooks : bibleBooks;
  const commitBookChoice = (explicitBookId?: string) => {
    const matchedByQuery = findBestBookMatch(bookQuery, bibleBooks)?.book.id;
    const targetId = explicitBookId ?? matchedByQuery ?? highlightedBookId ?? selectedBookId;
    const targetBook = bibleBooks.find((book) => book.id === targetId) ?? selectedBook;
    if (targetBook) {
      if (targetBook.id !== selectedBookId) {
        applyBibleBook(targetBook.id);
      }
      setBookQuery(targetBook.name);
    } else {
      setBookQuery(selectedBookName);
    }
    setHighlightedBookId(null);
    setBookFilterFocused(false);
    setBookDropdownOpen(false);
  };
  const operatorPanelLocked = songScreenLocked;
  const personalSelectionBlocked = false;
  const personalPresentationMissing = Boolean(personalPresentation && personalPlaylist.some((item) => item.id === personalPresentation.id && !item.available));
  personalPresentationRef.current = personalPresentation;
  personalSlidePositionRef.current = personalSlidePosition;
  const personalProjectionBlocked = projectionLocked && !personalProjectionActive;
  const showingIllustrated = Boolean(
    selectedSong && songViewMode === "illustrated" && selectedSong.illustratedSlides && selectedSong.illustratedSlides.length > 0,
  );
  const activeSlideCount = showingIllustrated
    ? (selectedSong?.illustratedSlides?.length ?? 0)
    : (selectedSong?.slides.length ?? 0);
  const selectedSlideIndex = selectedSong
    ? Math.max(0, showingIllustrated
      ? (selectedSong.illustratedSlides ?? []).findIndex((slide) => slide.position === selectedPosition)
      : selectedSong.slides.findIndex((slide) => slide.position === selectedPosition))
    : 0;
  const visibleSlides = selectedSong?.slides ?? [];
  const visibleIllustratedSlides = selectedSong?.illustratedSlides ?? [];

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
      if (bibleMultiSelectionStatic && !bibleLiveActive && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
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
  }, [selectedSong, selectedPosition, songViewMode, state.mode, state.contentType, state.songId, state.bibleVerseNumbers.join(","), libraryMode, multiSelectionEnabled, bibleMultiSelectionStatic, bibleLiveActive, fontModalOpen, closeConfirmationOpen]);

  async function prepareSongMode(song: SongDetails): Promise<{ song: SongDetails; mode: "text" | "illustrated" }> {
    if (!song.isIllustrated || !song.illustratedSlides?.length) {
      setSongViewMode("text");
      return { song, mode: "text" };
    }
    if (song.illustratedSlides.every((item) => item.cached)) {
      setSongViewMode("illustrated");
      return { song, mode: "illustrated" };
    }
    try {
      const ensured = await window.projectionApp.ensureSongIllustrated(song.id);
      const updatedSong: SongDetails = { ...song, illustratedSlides: ensured.illustratedSlides };
      if (ensured.ready) {
        setSongViewMode("illustrated");
        return { song: updatedSong, mode: "illustrated" };
      }
      setSongViewMode("text");
      showToast("Slides ilustrados não baixados (offline) — exibindo modo texto.");
      return { song: updatedSong, mode: "text" };
    } catch {
      setSongViewMode("text");
      showToast("Slides ilustrados indisponíveis offline — exibindo modo texto.");
      return { song, mode: "text" };
    }
  }

  async function toggleSongViewMode() {
    if (!selectedSong || !selectedSong.isIllustrated) return;
    const nextMode: "text" | "illustrated" = songViewMode === "illustrated" ? "text" : "illustrated";
    if (nextMode === "illustrated") {
      const { song: updated, mode } = await prepareSongMode(selectedSong);
      setSelectedSong(updated);
      if (mode !== "illustrated") return;
      const maxPos = updated.illustratedSlides?.length ?? 1;
      const clamped = Math.min(selectedPosition, maxPos);
      setSelectedPosition(clamped);
      if (state.mode === "CONTENT" && state.contentType === "song" && state.songId === updated.id) {
        await window.projectionApp.showSongSlide(updated.id, clamped, "illustrated");
      }
      return;
    }
    setSongViewMode("text");
    const maxPos = selectedSong.slides.length || 1;
    const clamped = Math.min(selectedPosition, maxPos);
    setSelectedPosition(clamped);
    if (state.mode === "CONTENT" && state.contentType === "song" && state.songId === selectedSong.id) {
      await window.projectionApp.showSongSlide(selectedSong.id, clamped, "text");
    }
  }

  async function selectSong(id: string) {
    try {
      const song = await window.projectionApp.getSong(id);
      if (!song) {
        setSelectedSong(null);
        setSelectedPosition(1);
        setSongViewMode("text");
        setError("Este louvor não foi encontrado na base local.");
        return;
      }
      setSelectedSong(song);
      setSelectedPosition(1);
      setError("");
      const { song: prepared } = await prepareSongMode(song);
      setSelectedSong(prepared);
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

  function bibleSelectionVerses(startVerse: number) {
    return multiSelectionEnabled && selectedMultiVerses.length > 0
      ? [...selectedMultiVerses].sort((a, b) => a - b)
      : [startVerse];
  }

  function addBibleReferenceToPlaylist(startVerse: number) {
    if (!bibleChapter) return;
    const verses = bibleSelectionVerses(startVerse);
    if (verses.some((verse) => verse < 1 || verse > bibleChapter.verses.length)) return;
    const item = createBiblePlaylistItem(bibleChapter.book.id, bibleChapter.book.name, bibleChapter.chapter, verses);
    setBiblePlaylist((current) => addBiblePlaylistItem(current, item));
    setSelectedBiblePlaylistId(item.id);
    showToast(`${formatBibleReference(item.bookName, item.chapter, item.verseNumbers)} adicionado à lista.`);
  }

  function previewBiblePlaylistItem(item: BiblePlaylistItem) {
    biblePanelFollowsLiveRef.current = false;
    setSelectedBiblePlaylistId(item.id);
    const verses = versesToProject(item);
    if (selectedBookId !== item.bookId) setSelectedBookId(item.bookId);
    setBookQuery(item.bookName);
    if (chapterNumber !== item.chapter) {
      setChapterNumber(item.chapter);
      setDraftChapterNumber(String(item.chapter));
    }
    setSelectedVerse(verses[0] ?? 1);
    setDraftVerse(String(verses[0] ?? 1));
    setMultiSelectionEnabled(verses.length > 1);
    setSelectedMultiVerses(verses.length > 1 ? verses : []);
  }

  async function projectBiblePlaylistItem(item: BiblePlaylistItem) {
    if (!canProjectBibleFromPlaylist(state)) {
      showToast(state.contentType === "song"
        ? "Há um louvor projetado. Volte ao lobby (Esc) para projetar a Bíblia."
        : "Há outra projeção ativa. Pressione Esc para voltar ao lobby.");
      return;
    }
    biblePanelFollowsLiveRef.current = true;
    liveBibleItemIdRef.current = item.id;
    setLiveBibleItemId(item.id);
    setSelectedBiblePlaylistId(item.id);
    const verses = versesToProject(item);
    if (selectedBookId !== item.bookId) setSelectedBookId(item.bookId);
    setBookQuery(item.bookName);
    if (chapterNumber !== item.chapter) {
      setChapterNumber(item.chapter);
      setDraftChapterNumber(String(item.chapter));
    }
    setSelectedVerse(verses[0] ?? 1);
    setDraftVerse(String(verses[0] ?? 1));
    setMultiSelectionEnabled(verses.length > 1);
    setSelectedMultiVerses(verses.length > 1 ? verses : []);
    try {
      await window.projectionApp.showBibleVerses(item.bookId, item.chapter, verses);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível projetar esta passagem.");
    }
  }

  function removeBiblePlaylistEntry(id: string) {
    setBiblePlaylist((current) => removeBiblePlaylistItem(current, id));
    if (selectedBiblePlaylistId === id) setSelectedBiblePlaylistId(null);
    if (liveBibleItemIdRef.current === id) {
      liveBibleItemIdRef.current = null;
      setLiveBibleItemId(null);
    }
  }

  function clearBiblePlaylist() {
    setBiblePlaylist([]);
    setSelectedBiblePlaylistId(null);
    liveBibleItemIdRef.current = null;
    setLiveBibleItemId(null);
  }

  async function goToLiveBibleVerse(verse: number) {
    if (!bibleChapter || !biblePanelShowsLiveChapter) return;
    if (verse < 1 || verse > bibleChapter.verses.length) return;
    chooseBibleVerse(verse);
    try {
      await window.projectionApp.showBibleVerses(bibleChapter.book.id, bibleChapter.chapter, [verse]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível trocar o versículo.");
    }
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

  async function projectSlide(position: number, modeOverride?: "text" | "illustrated") {
    if (state.mode === "CONTENT") {
      showToast("Já existe uma projeção ativa. Pressione Esc para voltar ao lobby.");
      return;
    }
    if (!selectedSong) return;
    const mode = modeOverride ?? (showingIllustrated ? "illustrated" : "text");
    if (mode === "illustrated") {
      const ill = selectedSong.illustratedSlides?.find((item) => item.position === position);
      if (!ill) return;
    } else {
      const slide = selectedSong.slides.find((item) => item.position === position);
      if (!slide) return;
    }
    try {
      await window.projectionApp.showSongSlide(selectedSong.id, position, mode);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível projetar este slide.");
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
      const rawSong = selectedSong?.id === songId ? selectedSong : await window.projectionApp.getSong(songId);
      if (!rawSong) return;
      const prepared = await prepareSongMode(rawSong);
      let { song, mode } = prepared;
      // O botão de play respeita o "Modo texto" escolhido pelo operador para o louvor aberto (CIAs inclusive).
      if (selectedSong?.id === song.id && songViewMode === "text" && song.slides.length > 0 && mode !== "text") {
        mode = "text";
        setSongViewMode("text");
      }
      setSelectedSong(song);
      setSelectedPosition(1);
      await window.projectionApp.showSongSlide(song.id, 1, mode);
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
      navigatePersonalPreview(direction);
      return;
    }
    if (!selectedSong) return;
    const positions = showingIllustrated
      ? (selectedSong.illustratedSlides ?? []).map((item) => item.position)
      : selectedSong.slides.map((item) => item.position);
    if (!positions.length) return;
    const currentIndex = Math.max(0, positions.indexOf(selectedPosition));
    const nextIndex = Math.max(0, Math.min(positions.length - 1, currentIndex + direction));
    setSelectedPosition(positions[nextIndex] ?? 1);
  }

  function storePersonalPlaylistItems(items: PersonalPlaylistPanelItem[]) {
    personalPlaylistRef.current = items;
    setPersonalPlaylist(items);
  }

  function showPersonalPlaylistItem(item: PersonalPlaylistPanelItem | null) {
    pendingPersonalProjectRef.current = null;
    if (!item) {
      setPersonalPresentation(null);
      setPersonalSlidePosition(1);
      setPersonalSlideCount(0);
      return;
    }
    const sameItem = personalPresentationRef.current?.id === item.id;
    setPersonalPresentation({ id: item.id, name: item.name, format: item.format });
    if (sameItem) return;
    setPersonalSlideCount(item.slideCount);
    setPersonalSlidePosition(item.slideCount > 0 ? Math.min(Math.max(1, item.lastSlidePosition), item.slideCount) : Math.max(1, item.lastSlidePosition));
  }

  function applyPersonalPlaylist(next: { items: PersonalPlaylistPanelItem[]; selectedId: string | null }, previewSelected = true) {
    storePersonalPlaylistItems(next.items);
    if (!previewSelected) return;
    const selected = next.items.find((item) => item.id === next.selectedId) ?? null;
    showPersonalPlaylistItem(selected);
  }

  async function projectPersonalPlaylistItem(item: PersonalPlaylistPanelItem, slideCount: number, slidePosition: number) {
    const position = Math.max(1, Math.min(slideCount, slidePosition));
    setState(await window.projectionApp.showPersonalSlide(item.id, position, slideCount));
  }

  async function choosePersonalPresentation() {
    try {
      const added = await window.projectionApp.choosePersonalPresentation();
      if (!added) return;
      const liveId = state.contentType === "personal" ? state.personalPresentationId : null;
      applyPersonalPlaylist(added, !liveId);
      if (added.rejected > 0) showToast(added.rejected + " arquivo(s) ignorado(s): use PDF ou PPTX válido de até 120 MB.");
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir o arquivo.");
    }
  }

  async function clearPersonalPresentation() {
    try {
      const cleared = await window.projectionApp.clearPersonalPresentation();
      applyPersonalPlaylist(cleared);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível limpar a lista de Estudos.");
    }
  }

  async function openPersonalPlaylistItem(id: string, project: boolean) {
    const item = personalPlaylistRef.current.find((entry) => entry.id === id);
    if (!item) return;
    if (!item.available) {
      showToast("O arquivo \"" + item.name + "\" não foi encontrado. Ele pode ter sido movido ou apagado.");
      return;
    }
    const livePersonal = state.mode === "CONTENT" && state.contentType === "personal";
    if (livePersonal && state.personalPresentationId === id) return;
    if (project && personalProjectionBlocked) {
      showToast("Há outra projeção ativa. Pressione Esc para voltar ao lobby.");
      return;
    }
    try {
      const next = await window.projectionApp.selectPersonalPresentation(id);
      storePersonalPlaylistItems(next.items);
      const fresh = next.items.find((entry) => entry.id === id) ?? item;
      showPersonalPlaylistItem(fresh);
      setError("");
      if (!project) return;
      if (fresh.slideCount > 0) {
        await projectPersonalPlaylistItem(fresh, fresh.slideCount, fresh.lastSlidePosition);
      } else {
        pendingPersonalProjectRef.current = id;
      }
    } catch (reason) {
      pendingPersonalProjectRef.current = null;
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir este arquivo da lista.");
    }
  }

  function stepPersonalPlaylistDeck(direction: -1 | 1) {
    const items = personalPlaylistRef.current;
    const livePersonal = state.mode === "CONTENT" && state.contentType === "personal";
    const baseId = livePersonal ? state.personalPresentationId : personalPresentationRef.current?.id ?? null;
    const index = baseId ? items.findIndex((item) => item.id === baseId) : -1;
    if (index < 0) return;
    const target = items[index + direction];
    if (!target) return;
    void openPersonalPlaylistItem(target.id, false);
  }

  async function movePersonalPlaylistItem(id: string, direction: -1 | 1) {
    try {
      const next = await window.projectionApp.movePersonalPresentation(id, direction);
      storePersonalPlaylistItems(next.items);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível reordenar a lista.");
    }
  }

  async function removePersonalPlaylistItem(id: string) {
    try {
      const wasPreviewed = personalPresentationRef.current?.id === id;
      const next = await window.projectionApp.removePersonalPresentation(id);
      const livePersonal = state.mode === "CONTENT" && state.contentType === "personal";
      applyPersonalPlaylist(next, wasPreviewed && !livePersonal);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível remover o arquivo da lista.");
    }
  }

  function navigatePersonalPreview(direction: -1 | 1) {
    const nextPosition = Math.max(1, Math.min(personalSlideCount || 1, personalSlidePosition + direction));
    setPersonalSlidePosition(nextPosition);
    const current = personalPresentationRef.current;
    if (current && personalSlideCount > 0 && nextPosition !== personalSlidePosition) {
      window.projectionApp.rememberPersonalSlide(current.id, nextPosition, personalSlideCount)
        .then((next) => storePersonalPlaylistItems(next.items))
        .catch(() => undefined);
    }
  }

  function handlePersonalSlideCount(count: number) {
    setPersonalSlideCount(count);
    const current = personalPresentationRef.current;
    if (!current || count < 1) return;
    const item = personalPlaylistRef.current.find((entry) => entry.id === current.id);
    const pending = pendingPersonalProjectRef.current === current.id;
    const position = Math.max(1, Math.min(count, pending ? item?.lastSlidePosition ?? 1 : personalSlidePositionRef.current));
    if (pending) {
      pendingPersonalProjectRef.current = null;
      setPersonalSlidePosition(position);
      projectPersonalPlaylistItem(item ?? { ...current, available: true, lastSlidePosition: position, slideCount: count }, count, position)
        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Não foi possível projetar este slide."));
      return;
    }
    if (personalSlidePositionRef.current > count) setPersonalSlidePosition(count);
    if (item && (item.slideCount !== count || item.lastSlidePosition !== position)) {
      window.projectionApp.rememberPersonalSlide(current.id, position, count)
        .then((next) => storePersonalPlaylistItems(next.items))
        .catch(() => undefined);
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

  function applyBibleBook(bookId: string) {
    biblePanelFollowsLiveRef.current = false;
    setSelectedBookId(bookId);
    setChapterNumber(1);
    setDraftChapterNumber("1");
    setSelectedVerse(1);
    setDraftVerse("1");
    setMultiSelectionEnabled(false);
    setSelectedMultiVerses([]);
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

  async function selectBibleTheme(theme: ProjectionState["bibleTheme"]) {
    try {
      setState(await window.projectionApp.setBibleTheme(theme));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar o tema da Bíblia.");
    }
  }

  async function selectStandbyMode(mode: ProjectionState["standbyMode"]) {
    try { setState(await window.projectionApp.setStandbyMode(mode)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível alterar a tela de espera."); }
  }

  useEffect(() => {
    if (projectionView) return;
    let active = true;
    void window.projectionApp.listStandbyNotices()
      .then((items) => { if (active) setStandbyNotices(items); })
      .catch(() => { if (active) setStandbyNotices([]); });
    return () => { active = false; };
  }, [projectionView, dataRevision]);

  async function selectDbStandbyNotice(id: string) {
    try { setState(await window.projectionApp.selectDbStandbyNotice(id)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Não foi possível selecionar o aviso."); }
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

  async function selectBibleFontSize(size: BibleFontSize) {
    try {
      setState(await window.projectionApp.setBibleFontSize(size));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar o tamanho da fonte da Bíblia.");
    }
  }

  async function selectSongFontSize(size: SongFontSize) {
    try {
      setState(await window.projectionApp.setSongFontSize(size));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar o tamanho da fonte dos Louvores.");
    }
  }

  async function selectProjectionTransition(transition: ProjectionTransition) {
    try {
      setState(await window.projectionApp.setProjectionTransition(transition));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível alterar a transição dos slides.");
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
        <ProjectionStage state={state} />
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
          <button className={`nav-item${libraryMode === "personal" ? " active" : ""}`} onClick={() => setLibraryMode("personal")}><span className="nav-icon studies-nav-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 4.5h16v12H4zM9 20h6M12 16.5V20"/><path d="m10 8.2 5 2.3-5 2.3z"/></svg></span> Estudos</button>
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
          {libraryMode === "personal" && <PersonalPlaylistSidebar
            presentation={personalPresentation}
            playlist={personalPlaylist}
            livePresentationId={personalProjectionActive ? state.personalPresentationId : null}
            projectionActive={personalProjectionActive}
            otherProjectionActive={personalProjectionBlocked}
            selectionBlocked={personalSelectionBlocked}
            onChoose={() => void choosePersonalPresentation()}
            onClear={() => void clearPersonalPresentation()}
            onSelectItem={(id) => void openPersonalPlaylistItem(id, false)}
            onProjectItem={(id) => void openPersonalPlaylistItem(id, true)}
            onRemoveItem={(id) => void removePersonalPlaylistItem(id)}
            onStepDeck={stepPersonalPlaylistDeck}
          />}
          {libraryMode === "bible" && <>
          <div className="playlist-heading"><div><p className="section-label">SEQUÊNCIA</p><h2>Lista de reprodução</h2></div><span className="playlist-heading-trailing"><button className="playlist-clear" disabled={biblePlaylist.length === 0} onClick={clearBiblePlaylist} title="Apagar todas as referências da lista (a projeção continua no ar)">Limpar</button><span className="playlist-count">{biblePlaylist.length}</span></span></div>
          <div className="playlist-list" aria-label="Lista de reprodução de versículos">
              {biblePlaylist.map((item, index) => {
                const isLiveItem = bibleLiveActive && liveBibleItemId === item.id;
                const remembered = versesToProject(item);
                const moved = remembered.join(",") !== item.verseNumbers.join(",");
                return <div className={`playlist-item bible-playlist-item${selectedBiblePlaylistId === item.id ? " selected" : ""}${isLiveItem ? " is-live" : ""}`} key={item.id} onClick={() => previewBiblePlaylistItem(item)} onDoubleClick={() => { if (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains("bible-queue-project")) document.activeElement.blur(); void projectBiblePlaylistItem(item); }} title="Um clique mostra no painel · dois cliques projetam">
                  <span className="playlist-index">{String(index + 1).padStart(2, "0")}</span>
                  <span className="playlist-copy"><strong>{formatBibleReference(item.bookName, item.chapter, item.verseNumbers)}</strong><small>{isLiveItem ? "No ar" : moved ? `Parou em ${item.chapter}:${remembered.join(",")}` : "Dois cliques ou ▶ para projetar"}</small></span>
                  <button className={`song-queue-project bible-queue-project${isLiveItem ? " is-live" : ""}`} aria-pressed={isLiveItem} aria-label={`Projetar ${formatBibleReference(item.bookName, item.chapter, remembered)}`} title="Projetar esta referência" onClick={(event) => { event.stopPropagation(); if (event.detail > 0) event.currentTarget.blur(); void projectBiblePlaylistItem(item); }}><span className="play-pulse">▶</span></button>
                  <button className="playlist-remove" aria-label={`Remover ${formatBibleReference(item.bookName, item.chapter, item.verseNumbers)} da lista`} title="Remover da lista" onClick={(event) => { event.stopPropagation(); removeBiblePlaylistEntry(item.id); }}>×</button>
                </div>;
              })}
              {biblePlaylist.length === 0 && <p className="playlist-empty">Pesquise uma referência e use “Adicionar à lista”. Só vai para a tela o item que você projetar aqui.</p>}
          </div>
          <div className="sidebar-bottom"><span className="connection-dot" />BASE LOCAL CONECTADA</div>
          </>}
          {libraryMode === "songs" && <>
          <div className="playlist-heading"><div><p className="section-label">SEQUÊNCIA</p><h2>Lista de reprodução</h2></div><span className="playlist-heading-trailing">{songScreenLocked && <span className="lock-indicator" title="Lista de louvores bloqueada durante a projeção">🔒</span>}<button className="playlist-clear" disabled={playlist.length === 0 || songScreenLocked} onClick={clearPlaylist} title={songScreenLocked ? "Volte ao lobby para alterar a lista" : "Apagar todos os louvores da lista"}>Limpar</button><span className="playlist-count">{playlist.length}</span></span></div>
          <div className="playlist-list" aria-label="Lista de reprodução">
              {playlist.map((song, index) => <div className={`playlist-item${selectedPlaylistSongId === song.id ? " selected" : ""}${songScreenLocked ? " locked" : ""}`} key={song.id} aria-disabled={songScreenLocked} onClick={() => { if (songScreenLocked) return; setSelectedPlaylistSongId(song.id); void selectSong(song.id); }} onDoubleClick={() => { if (songScreenLocked) showToast("Não é possível trocar a lista durante a projeção de um louvor. Pressione Esc para voltar ao lobby."); }} title={songScreenLocked ? "Lista bloqueada até voltar ao lobby (Esc)" : "Clique para abrir as estrofes"}>
                <span className="playlist-index">{String(index + 1).padStart(2, "0")}</span>
                <span className="playlist-copy"><strong>{song.title}{song.is_illustrated ? " (ilustrado)" : ""}</strong><small>{`Louvor ${String(song.number).padStart(2, "0")}`}</small></span>
                <button className={`song-queue-project${songProjectionBlockedByBible ? " is-locked" : ""}`} disabled={projectionLocked} aria-label={songProjectionBlockedByBible ? "Projeção de louvor bloqueada enquanto um versículo está ao vivo" : "Projetar este louvor desde a estrofe 1"} title={songProjectionBlockedByBible ? "Versículo em projeção · volte ao lobby para projetar um louvor" : "Projetar este louvor desde a estrofe 1"} onClick={(event) => { event.stopPropagation(); if (projectionLocked) return; void startSongProjection(song.id); }}>{songProjectionBlockedByBible ? <span aria-hidden="true">🔒</span> : <span className="play-pulse">▶</span>}</button>
                <button className="playlist-remove" aria-label={`Remover ${song.title} da lista`} disabled={songScreenLocked} onClick={(event) => { event.stopPropagation(); removeSongFromPlaylist(song.id); }}>×</button>
              </div>)}
              {playlist.length === 0 && <p className="playlist-empty">Selecione louvores na biblioteca para montar a sequência.</p>}
          </div>
          {illustratedStatus && illustratedStatus.totalFiles > 0 && (
            <div className="illustrated-pack-box">
              {illustratedStatus.running ? (
                <>
                  <div className="illustrated-pack-label">
                    <span>Baixando pacote infantil…</span>
                    <strong>{illustratedStatus.cachedFiles}/{illustratedStatus.totalFiles}</strong>
                  </div>
                  <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={illustratedStatus.totalFiles} aria-valuenow={illustratedStatus.cachedFiles}>
                    <span style={{ width: `${Math.round((illustratedStatus.cachedFiles / Math.max(1, illustratedStatus.totalFiles)) * 100)}%` }} />
                  </div>
                </>
              ) : illustratedStatus.missingFiles > 0 ? (
                <button className="illustrated-pack-btn" onClick={() => void window.projectionApp.syncIllustratedPack()}>
                  <strong>Baixar pacote infantil (offline)</strong>
                  <span>{illustratedStatus.cachedFiles}/{illustratedStatus.totalFiles} · ~{Math.max(1, Math.round(illustratedStatus.missingBytes / 1024 / 1024))} MB</span>
                </button>
              ) : (
                <div className="illustrated-pack-ready">✓ Pacote infantil offline ({illustratedStatus.totalFiles} slides)</div>
              )}
            </div>
          )}
          <div className="sidebar-bottom"><span className="connection-dot" />BASE LOCAL CONECTADA</div>
          </>}
        </aside>

        <section className={`library-panel${libraryMode === "bible" ? " bible-panel" : ""}`}>
          <div className="operator-panel-heading">
          <div className="eyebrow">PAINEL DO OPERADOR</div>
          <h1>{libraryMode === "songs" ? "Louvores" : libraryMode === "bible" ? "Bíblia" : libraryMode === "personal" ? "Estudos" : "Templates"}</h1>
          <p className="intro">{libraryMode === "songs" ? "Busque um louvor e escolha uma sugestão para ver a prévia das estrofes." : libraryMode === "bible" ? "Escolha livro, capítulo e versículo e adicione à lista. Projete pela lista com ▶ ou dois cliques." : libraryMode === "personal" ? "Adicione PDFs e PPTX à lista de reprodução, escolha o arquivo e projete. Só o ▶ de cada item coloca aquele arquivo na tela." : "Escolha os temas dos slides e o aviso que aparece durante a espera."}</p>
          </div>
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
                    <span className="song-number">{String(song.number).padStart(2, "0")}</span>
                    <span className="song-result-copy"><span className="song-result-title">{song.title}{song.is_illustrated ? " (ilustrado)" : ""}</span>{song.matchSource === "lyrics" && song.matchedExcerpt && <span className="song-result-excerpt" title={song.matchedExcerpt}>{song.matchedExcerpt}</span>}<span className="song-slide-count">{song.slide_count} estrofes</span></span>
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
                      <div className="song-detail-meta"><div className="eyebrow">{`LOUVOR ${String(selectedSong.number).padStart(2, "0")}`}</div></div>
                      <h2 title={selectedSong.title}>{selectedSong.title}</h2>
                    </div>
                    {selectedSong.isIllustrated && (
                      <button
                        className={`song-mode-toggle${showingIllustrated ? " is-illustrated" : ""}`}
                        onClick={() => void toggleSongViewMode()}
                        title={showingIllustrated ? "Alternar para projeção em texto" : "Alternar para slides ilustrados"}
                      >
                        {showingIllustrated ? "Modo texto" : "Modo ilustrado"}
                      </button>
                    )}
                    {!showingIllustrated && <SongFontSizePicker compact state={state} onSelect={(size) => { void selectSongFontSize(size); }} />}
                  </div>
                  {showingIllustrated && selectedSong.illustratedSlides ? (
                    <VerticalSlideList key={"illustrated:" + selectedSong.id} className="illustrated-slide-grid illustrated-slide-cascade" activePosition={selectedPosition} groupKey={"illustrated:" + selectedSong.id} label="Prévia dos slides ilustrados">
                      {visibleIllustratedSlides.map((slide) => {
                        const isSelected = selectedPosition === slide.position;
                        const isLive = state.mode === "CONTENT" && state.contentType === "song" && state.songId === selectedSong.id && state.songMode === "illustrated" && state.slidePosition === slide.position;
                        return (
                          <div
                            key={slide.position}
                            data-active-slide={isSelected}
                            aria-current={isSelected ? "true" : undefined}
                            className={`illustrated-slide-card illustrated-cascade-${slide.position === selectedPosition ? "current" : slide.position < selectedPosition ? "previous" : "next"}${isSelected ? " selected" : ""}${isLive ? " is-live" : ""}`}
                            onClick={() => setSelectedPosition(slide.position)}
                            onDoubleClick={() => void projectSlide(slide.position, "illustrated")}
                          >
                            <div className="illustrated-slide-thumb">
                              <img src={slide.url} loading={isSelected ? "eager" : "lazy"} alt={`Slide ${slide.position}`} />
                              <span className="illustrated-slide-badge">Slide {slide.position}</span>
                              {(isSelected || isLive) && <span className={"slide-state-badge illustrated-state-badge" + (isLive ? " is-live" : "")}>{isLive ? "AO VIVO" : "SELECIONADO"}</span>}
                              {isSelected && <button
                                  className="illustrated-slide-play"
                                  aria-label={`Projetar slide ${slide.position}`}
                                  onClick={(event) => { event.stopPropagation(); setSelectedPosition(slide.position); void projectSlide(slide.position, "illustrated"); }}
                                >▶</button>}
                            </div>
                          </div>
                        );
                      })}
                    </VerticalSlideList>
                  ) : (
                    <VerticalSlideList key={"text:" + selectedSong.id} className="stanza-list" activePosition={selectedPosition} groupKey={"text:" + selectedSong.id} label="Prévia das estrofes">
                      {visibleSlides.map((slide) => <StanzaPreviewCard key={slide.position} slide={slide} selected={selectedPosition === slide.position} cascadePosition={slide.position === selectedPosition ? "current" : slide.position < selectedPosition ? "previous" : "next"} live={state.mode === "CONTENT" && state.contentType === "song" && state.songId === selectedSong.id && state.songMode !== "illustrated" && state.slidePosition === slide.position} songLive={state.mode === "CONTENT" && state.contentType === "song" && state.songId === selectedSong.id} onSelect={() => setSelectedPosition(slide.position)} onProject={() => void projectSlide(slide.position, "text")} />)}
                    </VerticalSlideList>
                  )}
                  <div className="stanza-pager" aria-label="Navegação dos slides">
                    <button className="stanza-arrow" aria-label="Slide anterior" disabled={selectedSlideIndex === 0} onClick={() => moveStanza(-1)}>‹</button>
                    <span className="stanza-counter" aria-live="polite"><strong>{selectedSlideIndex + 1}</strong><span>de</span><strong>{activeSlideCount}</strong></span>
                    <button className="stanza-arrow" aria-label="Próximo slide" disabled={selectedSlideIndex >= activeSlideCount - 1} onClick={() => moveStanza(1)}>›</button>
                  </div>
                </>
              ) : (
                <div className="choose-song"><div className="empty-icon">♫</div><h2>Selecione um louvor</h2><p>As divisões de estrofe seguem os slides da coletânea oficial.</p></div>
              )}
            </section>
          </div>
          </> : libraryMode === "bible" ? <div className="bible-browser">
            <div className="bible-controls">
              <div className="bible-filter-card">
                <span>Livro {bibleFiltersLocked && <span className="bible-filter-lock" title="Filtro bloqueado durante a projeção">🔒</span>}</span>
                <div className="bible-book-combobox">
                  <input
                    ref={bookFilterRef}
                    type="text"
                    role="combobox"
                    aria-label="Livro"
                    aria-expanded={bookDropdownOpen}
                    aria-autocomplete="list"
                    disabled={bibleFiltersLocked}
                    value={bookFilterFocused ? bookQuery : selectedBookName}
                    placeholder="Digite ou escolha o livro..."
                    onFocus={(event) => {
                      setBookFilterFocused(true);
                      setBookDropdownOpen(true);
                      setHighlightedBookId(selectedBookId || null);
                      setBookQuery(selectedBookName);
                      event.currentTarget.select();
                    }}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setBookQuery(nextValue);
                      setBookDropdownOpen(true);
                      const match = findBestBookMatch(nextValue, bibleBooks);
                      if (match) {
                        setHighlightedBookId(match.book.id);
                        if (match.book.id !== selectedBookId) {
                          applyBibleBook(match.book.id);
                        }
                      } else {
                        const normNext = normalizeFilterText(nextValue);
                        const firstCandidate = normNext
                          ? bibleBooks.find((book) => normalizeFilterText(book.name).startsWith(normNext) || normalizeFilterText(book.abbreviation).startsWith(normNext))
                          : null;
                        setHighlightedBookId(firstCandidate?.id ?? null);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        return;
                      }
                      if (event.key === "Tab") {
                        commitBookChoice();
                        return;
                      }
                      if (event.key === "Escape") {
                        commitBookChoice();
                        return;
                      }
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        if (visibleBibleBooks.length === 0) return;
                        setBookDropdownOpen(true);
                        const activeId = highlightedBookId ?? selectedBookId;
                        const currentIndex = visibleBibleBooks.findIndex((book) => book.id === activeId);
                        const delta = event.key === "ArrowDown" ? 1 : -1;
                        const nextIndex = currentIndex < 0
                          ? (delta > 0 ? 0 : visibleBibleBooks.length - 1)
                          : (currentIndex + delta + visibleBibleBooks.length) % visibleBibleBooks.length;
                        const nextBook = visibleBibleBooks[nextIndex];
                        if (nextBook) {
                          setHighlightedBookId(nextBook.id);
                          applyBibleBook(nextBook.id);
                          setBookQuery(nextBook.name);
                        }
                      }
                    }}
                    onBlur={() => {
                      commitBookChoice();
                    }}
                  />
                  <button
                    type="button"
                    className="bible-book-chevron"
                    tabIndex={-1}
                    aria-label="Abrir lista de livros"
                    disabled={bibleFiltersLocked}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      if (bibleFiltersLocked) return;
                      if (bookDropdownOpen) {
                        commitBookChoice();
                      } else {
                        bookFilterRef.current?.focus();
                        setBookDropdownOpen(true);
                      }
                    }}
                  >⌄</button>
                  {bookDropdownOpen && !bibleFiltersLocked && (
                    <div className="bible-book-dropdown" role="listbox" aria-label="Livros da Bíblia">
                      {visibleBibleBooks.map((book) => {
                        const isActive = book.id === (highlightedBookId ?? selectedBookId);
                        return (
                          <button
                            type="button"
                            role="option"
                            tabIndex={-1}
                            aria-selected={isActive}
                            key={book.id}
                            className={`bible-book-option${isActive ? " selected" : ""}`}
                            onMouseEnter={() => setHighlightedBookId(book.id)}
                            onMouseDown={(event) => {
                              event.preventDefault();
                              commitBookChoice(book.id);
                              bookFilterRef.current?.blur();
                            }}
                          >
                            <span>{book.name}</span>
                            <small>{book.abbreviation}</small>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              <label className="bible-filter-card"><span>Capítulo {bibleFiltersLocked && <span className="bible-filter-lock" title="Filtro bloqueado durante a projeção">🔒</span>}</span><input disabled={bibleFiltersLocked} ref={chapterFilterRef} inputMode="numeric" value={draftChapterNumber} onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "");
                setDraftChapterNumber(digits);
                if (!digits) return;
                const parsed = Number.parseInt(digits, 10);
                if (!Number.isFinite(parsed) || parsed < 1) return;
                const maxChapters = bibleChapter?.book.id === selectedBookId ? bibleChapter.chapterCount : 150;
                const chapter = Math.min(maxChapters, parsed);
                if (chapter !== chapterNumber) {
                  biblePanelFollowsLiveRef.current = false;
                  setChapterNumber(chapter);
                  setSelectedVerse(1);
                  setDraftVerse("1");
                  setMultiSelectionEnabled(false);
                  setSelectedMultiVerses([]);
                }
              }} onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }} onBlur={() => setDraftChapterNumber(String(chapterNumber))} onFocus={(event) => event.currentTarget.select()} /></label>
              <label className="bible-filter-card"><span>Versículo {bibleFiltersLocked && <span className="bible-filter-lock" title="Filtro bloqueado durante a projeção">🔒</span>}</span><input disabled={bibleFiltersLocked} ref={verseFilterRef} inputMode="numeric" value={draftVerse} onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "");
                setDraftVerse(digits);
                if (!digits) return;
                const parsed = Number.parseInt(digits, 10);
                if (!Number.isFinite(parsed) || parsed < 1) return;
                const maxVerses = bibleChapter?.book.id === selectedBookId && bibleChapter.chapter === chapterNumber ? bibleChapter.verses.length : 176;
                const verse = Math.min(maxVerses, parsed);
                setSelectedVerse(verse);
              }} onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }} onBlur={() => setDraftVerse(String(selectedVerse))} onFocus={(event) => event.currentTarget.select()} /></label>
            </div>
            <div className="bible-selection-tools">
              <span className="bible-live-nav" role="group" aria-label="Navegar no capítulo projetado">
                <button className="stanza-arrow" aria-label="Versículo anterior do capítulo projetado" disabled={!bibleLiveActive} onClick={() => moveStanza(-1)}>‹</button>
                <span>{bibleLiveActive ? `${state.bibleChapter}:${state.bibleVerseNumbers.join(",")}` : "—"}</span>
                <button className="stanza-arrow" aria-label="Próximo versículo do capítulo projetado" disabled={!bibleLiveActive} onClick={() => moveStanza(1)}>›</button>
              </span>
              <button className="bible-add-to-playlist" disabled={!bibleChapter} onClick={() => addBibleReferenceToPlaylist(selectedVerse)} title="Adicionar a referência escolhida à lista de reprodução, sem mudar o que está no ar">+ Adicionar à lista</button>
              <button className={multiSelectionEnabled ? "selected" : ""} disabled={bibleFiltersLocked} onClick={() => { setMultiSelectionEnabled(!multiSelectionEnabled); setSelectedMultiVerses([]); }}>
                {multiSelectionEnabled ? "Fechar multisseleção" : "Ativar multisseleção"}
              </button>
              {multiSelectionEnabled && <>
                <span className="bible-multi-guidance" aria-live="polite">Selecione até 3 versículos <strong>({selectedMultiVerses.length} selecionados)</strong></span>
              </>}
              <BibleFontSizePicker compact state={state} onSelect={(size) => { void selectBibleFontSize(size); }} />
            </div>
            <div className="bible-verse-list" aria-label="Versículos do capítulo" ref={bibleVerseListRef}>
              {(bibleChapter?.verses ?? []).map((verse) => <article className={`bible-verse${multiSelectionEnabled && selectedMultiVerses.length > 0 ? (selectedMultiVerses.includes(verse.verse) ? " selected" : "") : (verse.verse === selectedVerse ? " selected" : "")}`} data-verse={verse.verse} key={verse.verse} onClick={() => multiSelectionEnabled ? toggleMultiVerse(verse.verse) : biblePanelShowsLiveChapter && !multiSelectionEnabled ? void goToLiveBibleVerse(verse.verse) : chooseBibleVerse(verse.verse)} title={biblePanelShowsLiveChapter ? "Clique para mostrar este versículo do capítulo atual no telão" : "Clique para escolher este versículo e adicioná-lo à lista"}>
                <span className="bible-verse-number">{verse.verse}</span><p>{verse.text}</p>
                {multiSelectionEnabled ? <input className="bible-verse-checkbox" type="checkbox" checked={selectedMultiVerses.includes(verse.verse)} aria-label={`Selecionar versículo ${verse.verse}`} onClick={(event) => event.stopPropagation()} onChange={() => toggleMultiVerse(verse.verse)} /> : <span className="bible-verse-select-placeholder" aria-hidden="true" />}
              </article>)}
            </div>
          </div> : libraryMode === "personal" ? <PersonalSlidesPanel
            presentation={personalPresentation}
            presentationMissing={personalPresentationMissing}
            playlist={personalPlaylist}
            livePresentationId={personalProjectionActive ? state.personalPresentationId : null}
            slidePosition={personalSlidePosition}
            slideCount={personalSlideCount}
            projectionActive={personalProjectionActive}
            otherProjectionActive={personalProjectionBlocked}
            selectionBlocked={personalSelectionBlocked}
            onChoose={() => void choosePersonalPresentation()}
            onNavigate={(direction) => {
              if (personalProjectionActive) void window.projectionApp.navigateLive(direction);
              else navigatePersonalPreview(direction);
            }}
            onProject={() => void startPersonalProjection()}
            onSlideCount={handlePersonalSlideCount}
            SlideRenderer={PersonalSlideRenderer}
          /> : <TemplatesPanel state={state}
            notices={standbyNotices}
            onSelectTheme={(source) => { void selectSlideBackground(source); }}
            onSelectBibleTheme={(theme) => { void selectBibleTheme(theme); }}
            onSelectDbNotice={(id) => { void selectDbStandbyNotice(id); }}
            onChooseNotice={() => void chooseStandbyNotice()}
            onSetStandbyMode={(mode) => { void selectStandbyMode(mode); }}
            onSetNoticePosition={(position, count) => { void setNoticePosition(position, count); }}
            onSelectTransition={(transition) => { void selectProjectionTransition(transition); }}
            onSelectBibleFontSize={(size) => { void selectBibleFontSize(size); }}
            onSelectSongFontSize={(size) => { void selectSongFontSize(size); }}
          />}
          {error && <p className="error-banner">{error}</p>}
        </section>

        <aside className="live-panel">
          <div className="panel-heading"><div><div className="eyebrow">SAÍDA</div><h2>Projeção ao vivo</h2></div></div>
          <div className="preview-frame">
            <ProjectionStage state={state} />
            {projectionLocked && <div className="preview-lock-message"><span>🔒</span> {state.contentType === "song" ? "Louvor ativo · Bíblia bloqueada" : state.contentType === "personal" ? "Estudos ativo · outras abas bloqueadas" : "Versículo ativo · troque pela lista de reprodução"}</div>}
          </div>
          <div className="projection-status-card">
            <div className="background-status">
              <span>Tema dos Louvores: {slideBackgroundLabel(state.slideBackgroundSource)}</span>
              <span>Tema da Bíblia: {state.bibleTheme === "blue" ? "Padrão azul" : "ICM Vermelho"}</span>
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
