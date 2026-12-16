import { useEffect, useRef, useState } from "react";
import { PptxViewer as PptxViewerComponent, type PptxViewer as PptxViewerInstance } from "@meshesha/pptxjs/react";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "@meshesha/pptxjs/style.css";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PersonalPresentation = {
  id: string;
  name: string;
  format: "pdf" | "pptx";
};

type PersonalPresentationBytes = PersonalPresentation & { bytes: Uint8Array };

export function PersonalSlideRenderer({
  presentation,
  slidePosition,
  onSlideCount,
}: {
  presentation: PersonalPresentation;
  slidePosition: number;
  onSlideCount?: (count: number) => void;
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
        setFile(selectedFile);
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
    window.addEventListener("resize", fitWhenLaidOut);
    window.visualViewport?.addEventListener("resize", fitWhenLaidOut);
    fitWhenLaidOut();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", fitWhenLaidOut);
      window.visualViewport?.removeEventListener("resize", fitWhenLaidOut);
    };
  }, [file?.id, file?.format]);

  useEffect(() => () => {
    // HMR can preserve a stale state value across renderer updates; guard cleanup
    // so an obsolete proxy cannot break the whole Studies screen on unmount.
    if (typeof pdf?.destroy === "function") void pdf.destroy();
  }, [pdf]);

  useEffect(() => {
    if (file?.format !== "pptx") return;
    pptxViewerRef.current?.goTo(slidePosition - 1);
  }, [file?.id, file?.format, slidePosition]);

  useEffect(() => {
    if (!pdf || !canvasRef.current || !viewportRef.current) return;
    let cancelled = false;
    let renderGeneration = 0;
    setError("");
    const renderPage = () => {
      const generation = ++renderGeneration;
      const previousTask = pdfRenderTaskRef.current;
      if (previousTask) previousTask.cancel();
      void (async () => {
        if (previousTask) {
          try { await previousTask.promise; } catch { /* A tarefa anterior foi cancelada para liberar o canvas. */ }
        }
        if (cancelled || generation !== renderGeneration || !canvasRef.current || !viewportRef.current) return;
        const page = await pdf.getPage(slidePosition);
        if (cancelled || generation !== renderGeneration || !canvasRef.current || !viewportRef.current) return;
        const canvas = canvasRef.current;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Não foi possível preparar a prévia do PDF.");
        const container = viewportRef.current.getBoundingClientRect();
        const originalViewport = page.getViewport({ scale: 1 });
        const scale = Math.max(0.05, Math.min(container.width / originalViewport.width, container.height / originalViewport.height));
        const viewport = page.getViewport({ scale });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const task = page.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
        });
        pdfRenderTaskRef.current = task;
        try {
          await task.promise;
        } finally {
          if (pdfRenderTaskRef.current === task) pdfRenderTaskRef.current = null;
        }
      })().catch((reason: unknown) => {
        if (cancelled || (reason instanceof Error && reason.name === "RenderingCancelledException")) return;
        setError(reason instanceof Error ? reason.message : "Não foi possível renderizar esta página.");
      });
    };
    const observer = new ResizeObserver(renderPage);
    observer.observe(viewportRef.current);
    renderPage();
    return () => { cancelled = true; renderGeneration += 1; observer.disconnect(); pdfRenderTaskRef.current?.cancel(); };
  }, [pdf, slidePosition]);

  if (error) return <div className="personal-slide-message personal-slide-error" role="status">{error}</div>;
  if (!file) return <div className="personal-slide-message" role="status">Abrindo apresentação…</div>;

  return <div className="personal-slide-renderer">
    {file.format === "pdf"
      ? <div ref={viewportRef} className="personal-pdf-stage"><canvas ref={canvasRef} /></div>
      : <PptxViewerComponent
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
            onSlideCount?.(presentationData.slides.length);
            requestAnimationFrame(fitPptxSlide);
          }}
          onError={(reason) => setError(reason.message)}
        />}
  </div>;
}
