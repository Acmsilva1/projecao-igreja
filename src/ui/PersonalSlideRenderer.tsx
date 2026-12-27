import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { unzipSync, zipSync } from "fflate";
import { PptxViewer as PptxViewerComponent, type PptxViewer as PptxViewerInstance } from "@meshesha/pptxjs/react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "@meshesha/pptxjs/style.css";
import { applyPowerPointTextLayout, readPptxTextLayouts, type SlideTextLayouts } from "./pptxTextLayout";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PersonalPresentation = {
  id: string;
  name: string;
  format: "pdf" | "pptx";
};

type PersonalPresentationBytes = PersonalPresentation & { bytes: Uint8Array };

const DRAWINGML_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const PRESENTATIONML_NS = "http://schemas.openxmlformats.org/presentationml/2006/main";

function directChildByLocalName(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.localName === localName) return child;
  }
  return null;
}

function findShapeXfrm(node: Element): Element | null {
  const spPr = directChildByLocalName(node, "spPr")
    ?? directChildByLocalName(node, "grpSpPr");
  if (spPr) return directChildByLocalName(spPr, "xfrm");
  return directChildByLocalName(node, "xfrm");
}

function normalizeGroupElement(grpSp: Element): boolean {
  let modified = false;
  // Normalize nested groups first (bottom-up) so outer transform scales them cleanly.
  for (let i = 0; i < grpSp.children.length; i += 1) {
    const child = grpSp.children[i];
    if (child.localName === "grpSp" && normalizeGroupElement(child)) {
      modified = true;
    }
  }

  const grpSpPr = directChildByLocalName(grpSp, "grpSpPr");
  const xfrm = grpSpPr ? directChildByLocalName(grpSpPr, "xfrm") : null;
  if (!xfrm) return modified;

  const offEl = directChildByLocalName(xfrm, "off");
  const extEl = directChildByLocalName(xfrm, "ext");
  const chOffEl = directChildByLocalName(xfrm, "chOff");
  const chExtEl = directChildByLocalName(xfrm, "chExt");
  if (!offEl || !extEl || !chOffEl || !chExtEl) return modified;

  const offX = Number.parseInt(offEl.getAttribute("x") ?? "0", 10);
  const offY = Number.parseInt(offEl.getAttribute("y") ?? "0", 10);
  const extCx = Number.parseInt(extEl.getAttribute("cx") ?? "0", 10);
  const extCy = Number.parseInt(extEl.getAttribute("cy") ?? "0", 10);
  const chOffX = Number.parseInt(chOffEl.getAttribute("x") ?? "0", 10);
  const chOffY = Number.parseInt(chOffEl.getAttribute("y") ?? "0", 10);
  const chExtCx = Number.parseInt(chExtEl.getAttribute("cx") ?? "0", 10);
  const chExtCy = Number.parseInt(chExtEl.getAttribute("cy") ?? "0", 10);

  if (!Number.isFinite(chExtCx) || !Number.isFinite(chExtCy) || chExtCx <= 0 || chExtCy <= 0) return modified;
  if (extCx === chExtCx && extCy === chExtCy && offX === chOffX && offY === chOffY) return modified;

  const scaleX = extCx / chExtCx;
  const scaleY = extCy / chExtCy;

  for (let i = 0; i < grpSp.children.length; i += 1) {
    const child = grpSp.children[i];
    if (child.namespaceURI !== PRESENTATIONML_NS) continue;
    if (child.localName !== "sp" && child.localName !== "pic" && child.localName !== "cxnSp" && child.localName !== "graphicFrame" && child.localName !== "grpSp") continue;
    const childXfrm = findShapeXfrm(child);
    if (!childXfrm) continue;
    const cOff = directChildByLocalName(childXfrm, "off");
    const cExt = directChildByLocalName(childXfrm, "ext");
    if (!cOff || !cExt) continue;
    const cx = Number.parseInt(cOff.getAttribute("x") ?? "0", 10);
    const cy = Number.parseInt(cOff.getAttribute("y") ?? "0", 10);
    const cw = Number.parseInt(cExt.getAttribute("cx") ?? "0", 10);
    const ch = Number.parseInt(cExt.getAttribute("cy") ?? "0", 10);
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cw) || !Number.isFinite(ch)) continue;

    const newX = Math.round(offX + (cx - chOffX) * scaleX);
    const newY = Math.round(offY + (cy - chOffY) * scaleY);
    const newW = Math.round(cw * scaleX);
    const newH = Math.round(ch * scaleY);
    cOff.setAttribute("x", String(newX));
    cOff.setAttribute("y", String(newY));
    cExt.setAttribute("cx", String(newW));
    cExt.setAttribute("cy", String(newH));

    // For nested groups already normalized (chOff == off, chExt == ext), keep identity transform in sync
    if (child.localName === "grpSp") {
      const nestedChOff = directChildByLocalName(childXfrm, "chOff");
      const nestedChExt = directChildByLocalName(childXfrm, "chExt");
      if (nestedChOff && nestedChExt) {
        nestedChOff.setAttribute("x", String(newX));
        nestedChOff.setAttribute("y", String(newY));
        nestedChExt.setAttribute("cx", String(newW));
        nestedChExt.setAttribute("cy", String(newH));
      }
    }
  }

  chOffEl.setAttribute("x", String(offX));
  chOffEl.setAttribute("y", String(offY));
  chExtEl.setAttribute("cx", String(extCx));
  chExtEl.setAttribute("cy", String(extCy));
  void DRAWINGML_NS;
  return true;
}

function normalizePptxBytes(bytes: Uint8Array): Uint8Array {
  try {
    const entries = unzipSync(bytes);
    const decoder = new TextDecoder("utf-8");
    const encoder = new TextEncoder();
    const parser = new DOMParser();
    const serializer = new XMLSerializer();
    let anyChanged = false;

    for (const [entryName, entryData] of Object.entries(entries)) {
      if (!/^ppt\/(slides\/slide|slideLayouts\/slideLayout|slideMasters\/slideMaster)\d+\.xml$/i.test(entryName)) continue;
      const xmlText = decoder.decode(entryData);
      if (!xmlText.includes("grpSp")) continue;
      const doc = parser.parseFromString(xmlText, "application/xml");
      if (doc.querySelector("parsererror")) continue;
      const spTree = doc.getElementsByTagNameNS(PRESENTATIONML_NS, "spTree")[0];
      if (!spTree) continue;
      let slideChanged = false;
      for (let i = 0; i < spTree.children.length; i += 1) {
        const node = spTree.children[i];
        if (node.localName === "grpSp" && normalizeGroupElement(node)) {
          slideChanged = true;
        }
      }
      if (slideChanged) {
        entries[entryName] = encoder.encode(serializer.serializeToString(doc));
        anyChanged = true;
      }
    }

    return anyChanged ? zipSync(entries) : bytes;
  } catch {
    return bytes;
  }
}

const SLIDE_PUSH_MS = 400;
const SLIDE_PUSH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

type PushDirection = 1 | -1;

function nextFrame() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

async function waitForImages(root: ParentNode | null) {
  if (!root) return;
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(images.map(async (image) => {
    try {
      if (!image.complete) {
        await new Promise<void>((resolve) => {
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        });
      }
      if (typeof image.decode === "function") await image.decode();
    } catch {
      // Imagem quebrada nao deve travar a troca de slide.
    }
  }));
}

function copyCanvasBitmaps(source: HTMLElement, target: HTMLElement) {
  const sourceCanvases = source.querySelectorAll("canvas");
  const targetCanvases = target.querySelectorAll("canvas");
  sourceCanvases.forEach((canvas, index) => {
    const destination = targetCanvases[index];
    if (!destination) return;
    destination.width = canvas.width;
    destination.height = canvas.height;
    destination.getContext("2d")?.drawImage(canvas, 0, 0);
  });
}

function pushAnimations(outgoing: HTMLElement, incoming: HTMLElement, direction: PushDirection) {
  const options: KeyframeAnimationOptions = { duration: SLIDE_PUSH_MS, easing: SLIDE_PUSH_EASING, fill: "both" };
  const exitTo = direction === 1 ? "-100%" : "100%";
  const enterFrom = direction === 1 ? "100%" : "-100%";
  return [
    outgoing.animate([{ transform: "translate3d(0, 0, 0)" }, { transform: `translate3d(${exitTo}, 0, 0)` }], options),
    incoming.animate([{ transform: `translate3d(${enterFrom}, 0, 0)` }, { transform: "translate3d(0, 0, 0)" }], options),
  ];
}

export function PersonalSlideRenderer({
  presentation,
  slidePosition,
  onSlideCount,
  transition = "push",
}: {
  presentation: PersonalPresentation;
  slidePosition: number;
  onSlideCount?: (count: number) => void;
  transition?: "push" | "fade" | "zoom" | "wipe" | "none";
}) {
  const [file, setFile] = useState<PersonalPresentationBytes | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const pptxViewerRef = useRef<PptxViewerInstance | null>(null);
  const pptxDimensionsRef = useRef<{ width: number; height: number } | null>(null);
  const pptxLastScaleRef = useRef<number | null>(null);
  const pdfRenderTaskRef = useRef<RenderTask | null>(null);
  const backCanvasRef = useRef<HTMLCanvasElement>(null);
  const pptxOutgoingRef = useRef<HTMLDivElement>(null);
  const pptxIncomingRef = useRef<HTMLDivElement>(null);
  const transitionRef = useRef(transition);
  transitionRef.current = transition;
  const pdfShownPositionRef = useRef<number | null>(null);
  const pdfFrontIsBackRef = useRef(false);
  const pdfQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pdfAnimationsRef = useRef<Animation[]>([]);
  const pdfGenerationRef = useRef(0);
  const pptxShownPositionRef = useRef<number | null>(null);
  const pptxPendingPositionRef = useRef<number | null>(null);
  const pptxBusyRef = useRef(false);
  const pptxAnimationsRef = useRef<Animation[]>([]);
  const pptxLoadedRef = useRef(false);
  const pptxTextLayoutsRef = useRef<SlideTextLayouts[]>([]);

  const applyTextLayout = () => {
    applyPowerPointTextLayout(pptxIncomingRef.current, pptxTextLayoutsRef.current);
  };

  const fitPptxSlide = () => {
    const viewer = pptxViewerRef.current;
    const dimensions = pptxDimensionsRef.current;
    if (!viewer || !dimensions || dimensions.width <= 0 || dimensions.height <= 0) return;
    const { width, height } = viewer.element.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const scale = Math.min((width - 4) / dimensions.width, (height - 4) / dimensions.height);
    if (!Number.isFinite(scale) || scale <= 0 || Math.abs(scale - (pptxLastScaleRef.current ?? 0)) < 0.0001) return;
    pptxLastScaleRef.current = scale;
    viewer.setOptions({ scale });
  };

  useEffect(() => {
    let cancelled = false;
    pptxDimensionsRef.current = null;
    pptxLastScaleRef.current = null;
    setFile(null);
    setPdf(null);
    setError("");
    window.projectionApp.readPersonalPresentation(presentation.id)
      .then(async (selectedFile) => {
        if (cancelled) return;
        if (selectedFile.format === "pptx") {
          const normalized = normalizePptxBytes(selectedFile.bytes);
          pptxTextLayoutsRef.current = readPptxTextLayouts(normalized);
          setFile({ ...selectedFile, bytes: normalized });
        } else {
          setFile(selectedFile);
        }
        if (selectedFile.format === "pdf") {
          const document = await getDocument({ data: selectedFile.bytes }).promise;
          if (cancelled) {
            if (typeof document.destroy === "function") await document.destroy();
            return;
          }
          setPdf(document);
          onSlideCount?.(document.numPages);
        }
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : "Não foi possível abrir este arquivo.");
      });
    return () => {
      cancelled = true;
      pdfRenderTaskRef.current?.cancel();
      pdfRenderTaskRef.current = null;
    };
  }, [presentation.id]);

  useEffect(() => {
    if (file?.format !== "pptx") return;
    const viewer = pptxViewerRef.current;
    const container = viewer?.element;
    if (!container) return;
    let frame = 0;
    const fitWhenLaidOut = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fitPptxSlide);
    };
    const observer = new ResizeObserver(fitWhenLaidOut);
    observer.observe(container);
    const mutations = new MutationObserver(() => applyTextLayout());
    mutations.observe(container, { childList: true, subtree: true });
    applyTextLayout();
    window.addEventListener("resize", fitWhenLaidOut);
    window.visualViewport?.addEventListener("resize", fitWhenLaidOut);
    fitWhenLaidOut();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", fitWhenLaidOut);
      window.visualViewport?.removeEventListener("resize", fitWhenLaidOut);
    };
  }, [file?.id, file?.format]);

  useEffect(() => () => {
    // HMR can preserve a stale state value across renderer updates; guard cleanup
    // so an obsolete proxy cannot break the whole Studies screen on unmount.
    if (typeof pdf?.destroy === "function") void pdf.destroy();
  }, [pdf]);

  const frontPdfCanvas = () => (pdfFrontIsBackRef.current ? backCanvasRef.current : canvasRef.current);
  const backPdfCanvas = () => (pdfFrontIsBackRef.current ? canvasRef.current : backCanvasRef.current);

  const renderPdfPage = async (canvas: HTMLCanvasElement, position: number) => {
    if (!pdf || !viewportRef.current) return;
    const pageNumber = Math.max(1, Math.min(pdf.numPages, position));
    const page = await pdf.getPage(pageNumber);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Não foi possível preparar a prévia do PDF.");
    const container = viewportRef.current.getBoundingClientRect();
    const originalViewport = page.getViewport({ scale: 1 });
    const scale = Math.max(0.05, Math.min(container.width / originalViewport.width, container.height / originalViewport.height));
    const viewport = page.getViewport({ scale });
    const outputScale = Math.min(window.devicePixelRatio || 1, 2);
    const buffer = document.createElement("canvas");
    buffer.width = Math.max(1, Math.floor(viewport.width * outputScale));
    buffer.height = Math.max(1, Math.floor(viewport.height * outputScale));
    const bufferContext = buffer.getContext("2d");
    if (!bufferContext) throw new Error("Não foi possível preparar a prévia do PDF.");
    const task = page.render({
      canvas: buffer,
      canvasContext: bufferContext,
      viewport,
      transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
    });
    pdfRenderTaskRef.current = task;
    try {
      await task.promise;
    } finally {
      if (pdfRenderTaskRef.current === task) pdfRenderTaskRef.current = null;
    }
    canvas.width = buffer.width;
    canvas.height = buffer.height;
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    canvas.getContext("2d")?.drawImage(buffer, 0, 0);
  };

  const finishPdfAnimations = () => {
    for (const animation of pdfAnimationsRef.current) {
      try { animation.finish(); } catch { /* Animação já encerrada. */ }
    }
  };

  const showPdfPosition = async (position: number, generation: number) => {
    const front = frontPdfCanvas();
    const back = backPdfCanvas();
    if (!pdf || !front || !back) return;
    const shown = pdfShownPositionRef.current;
    if (shown === position) return;
    await renderPdfPage(back, position);
    if (generation !== pdfGenerationRef.current) return;
    const animate = shown !== null && transitionRef.current !== "none"
      && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!animate) {
      back.style.visibility = "visible";
      back.style.transform = "";
      front.style.visibility = "hidden";
      pdfFrontIsBackRef.current = !pdfFrontIsBackRef.current;
      pdfShownPositionRef.current = position;
      return;
    }
    const direction: PushDirection = position < (shown ?? position) ? -1 : 1;
    back.style.visibility = "visible";
    const animations = pushAnimations(front, back, direction);
    pdfAnimationsRef.current = animations;
    await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
    back.style.transform = "";
    front.style.visibility = "hidden";
    front.style.transform = "";
    for (const animation of animations) animation.cancel();
    if (pdfAnimationsRef.current === animations) pdfAnimationsRef.current = [];
    pdfFrontIsBackRef.current = !pdfFrontIsBackRef.current;
    pdfShownPositionRef.current = position;
  };

  const queuePdfPosition = (position: number) => {
    const generation = pdfGenerationRef.current;
    finishPdfAnimations();
    pdfQueueRef.current = pdfQueueRef.current
      .catch(() => undefined)
      .then(() => showPdfPosition(position, generation))
      .catch((reason: unknown) => {
        if (generation !== pdfGenerationRef.current || (reason instanceof Error && reason.name === "RenderingCancelledException")) return;
        setError(reason instanceof Error ? reason.message : "Não foi possível renderizar esta página.");
      });
  };

  const slidePositionRef = useRef(slidePosition);
  slidePositionRef.current = slidePosition;

  useEffect(() => {
    if (!pdf || !canvasRef.current || !backCanvasRef.current || !viewportRef.current) return;
    setError("");
    pdfShownPositionRef.current = null;
    pdfFrontIsBackRef.current = false;
    canvasRef.current.style.visibility = "visible";
    backCanvasRef.current.style.visibility = "hidden";
    queuePdfPosition(slidePositionRef.current);
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const generation = pdfGenerationRef.current;
        finishPdfAnimations();
        pdfQueueRef.current = pdfQueueRef.current.catch(() => undefined).then(async () => {
          if (generation !== pdfGenerationRef.current) return;
          const front = frontPdfCanvas();
          const shown = pdfShownPositionRef.current;
          if (front && shown !== null) await renderPdfPage(front, shown);
          const target = slidePositionRef.current;
          if (pdfShownPositionRef.current !== target) await showPdfPosition(target, generation);
        }).catch(() => undefined);
      });
    });
    observer.observe(viewportRef.current);
    return () => {
      pdfGenerationRef.current += 1;
      cancelAnimationFrame(frame);
      observer.disconnect();
      pdfRenderTaskRef.current?.cancel();
      finishPdfAnimations();
    };
  }, [pdf]);

  useEffect(() => {
    if (!pdf) return;
    queuePdfPosition(slidePosition);
  }, [pdf, slidePosition]);

  const clearPptxOutgoing = () => {
    const outgoing = pptxOutgoingRef.current;
    if (!outgoing) return;
    outgoing.replaceChildren();
    outgoing.style.visibility = "hidden";
    outgoing.style.transform = "";
  };

  const finishPptxAnimations = () => {
    for (const animation of pptxAnimationsRef.current) {
      try { animation.finish(); } catch { /* Animação já encerrada. */ }
    }
  };

  const capturePptxOutgoing = () => {
    const outgoing = pptxOutgoingRef.current;
    const viewerElement = pptxViewerRef.current?.element;
    if (!outgoing || !viewerElement) return;
    const clone = viewerElement.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".pptxjs-slide-wrap:not(.pptxjs-active)").forEach((wrap) => wrap.remove());
    copyCanvasBitmaps(viewerElement.querySelector(".pptxjs-slide-wrap.pptxjs-active") ?? viewerElement, clone);
    clone.removeAttribute("id");
    clone.style.width = "100%";
    clone.style.height = "100%";
    outgoing.replaceChildren(clone);
    outgoing.style.visibility = "visible";
    outgoing.style.transform = "";
  };

  const processPptxQueue = async () => {
    if (pptxBusyRef.current) return;
    pptxBusyRef.current = true;
    try {
      while (pptxPendingPositionRef.current !== null && pptxPendingPositionRef.current !== pptxShownPositionRef.current) {
        const target = pptxPendingPositionRef.current;
        const shown = pptxShownPositionRef.current;
        const viewer = pptxViewerRef.current;
        const incoming = pptxIncomingRef.current;
        const outgoing = pptxOutgoingRef.current;
        if (!viewer || !incoming || !outgoing || !pptxLoadedRef.current || shown === null) {
          return;
        }
        const animate = transitionRef.current !== "none"
          && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        if (animate) capturePptxOutgoing();
        viewer.goTo(target - 1);
        fitPptxSlide();
        applyTextLayout();
        const activeSlide = incoming.querySelector(".pptxjs-slide-wrap.pptxjs-active") ?? incoming;
        await waitForImages(activeSlide);
        await nextFrame();
        await nextFrame();
        if (!animate) {
          clearPptxOutgoing();
          pptxShownPositionRef.current = target;
          continue;
        }
        const direction: PushDirection = target < shown ? -1 : 1;
        const animations = pushAnimations(outgoing, incoming, direction);
        pptxAnimationsRef.current = animations;
        await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
        incoming.style.transform = "";
        for (const animation of animations) animation.cancel();
        pptxAnimationsRef.current = [];
        clearPptxOutgoing();
        pptxShownPositionRef.current = target;
      }
    } finally {
      pptxBusyRef.current = false;
    }
  };

  useLayoutEffect(() => {
    if (file?.format !== "pptx") return;
    pptxPendingPositionRef.current = slidePosition;
    if (pptxBusyRef.current) finishPptxAnimations();
    void processPptxQueue();
  }, [file?.id, file?.format, slidePosition]);

  useEffect(() => () => {
    for (const animation of pptxAnimationsRef.current) animation.cancel();
  }, []);

  if (error) return <div className="personal-slide-message personal-slide-error" role="status">{error}</div>;
  if (!file) return <div className="personal-slide-message" role="status">Abrindo apresentação…</div>;

  return <div className="personal-slide-renderer">
    {file.format === "pdf"
      ? <div ref={viewportRef} className="personal-pdf-stage personal-slide-push-stage">
          <canvas ref={canvasRef} className="personal-slide-push-layer" />
          <canvas ref={backCanvasRef} className="personal-slide-push-layer" style={{ visibility: "hidden" }} />
        </div>
      : <div className="personal-pptx-stage personal-slide-push-stage">
          <div ref={pptxIncomingRef} className="personal-slide-push-layer personal-slide-push-incoming">
            <PptxViewerComponent
              ref={pptxViewerRef}
              src={file.bytes}
              className="personal-pptx-viewer"
              style={{ width: "100%", height: "100%" }}
              options={{
                mode: "slideshow",
                scale: "contain",
                keyboard: false,
                showProgress: true,
                incremental: true,
                mediaProcess: false,
                externalMedia: false,
                limits: { maxUncompressedSize: 256 * 1024 * 1024, maxEntries: 12_000 },
                slideshow: { first: slidePosition, nav: false, showSlideNumber: false, autoplay: false, loop: false, transition: "none" },
              }}
              onLoad={(presentationData) => {
                pptxDimensionsRef.current = { width: presentationData.width, height: presentationData.height };
                pptxLoadedRef.current = true;
                const currentIndex = (pptxViewerRef.current as unknown as { currentIndex?: number } | null)?.currentIndex;
                pptxShownPositionRef.current = typeof currentIndex === "number" ? currentIndex + 1 : slidePositionRef.current;
                onSlideCount?.(presentationData.slides.length);
                requestAnimationFrame(() => {
                  fitPptxSlide();
                  applyTextLayout();
                });
                const pending = pptxPendingPositionRef.current;
                if (pending !== null && pending !== pptxShownPositionRef.current) void processPptxQueue();
              }}
              onError={(reason) => setError(reason.message)}
            />
          </div>
          <div ref={pptxOutgoingRef} className="personal-slide-push-layer personal-slide-push-outgoing" style={{ visibility: "hidden" }} aria-hidden="true" />
        </div>}
  </div>;
}
