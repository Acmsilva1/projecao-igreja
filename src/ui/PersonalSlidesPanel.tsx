import type { ComponentType } from "react";
import type { PersonalPresentation } from "./PersonalSlideRenderer";

export function PersonalSlidesPanel({
  presentation,
  slidePosition,
  slideCount,
  projectionActive,
  otherProjectionActive,
  selectionBlocked,
  onChoose,
  onClear,
  onNavigate,
  onProject,
  onSlideCount,
  SlideRenderer,
}: {
  presentation: PersonalPresentation | null;
  slidePosition: number;
  slideCount: number;
  projectionActive: boolean;
  otherProjectionActive: boolean;
  selectionBlocked: boolean;
  onChoose: () => void;
  onClear: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onProject: () => void;
  onSlideCount: (count: number) => void;
  SlideRenderer: ComponentType<{ presentation: PersonalPresentation; slidePosition: number; onSlideCount?: (count: number) => void }>;
}) {
  return <section className="personal-browser" aria-label="Estudos pessoais">
    <header className="personal-browser-heading">
      <div><div className="eyebrow">ESTUDOS PESSOAIS</div><h2>Apresentação local</h2></div>
      <div className="personal-file-actions">
        {presentation && <button className="personal-clear-button" disabled={selectionBlocked} onClick={onClear}>Limpar</button>}
      </div>
    </header>
    {presentation ? <>
      <div className="personal-file-summary">
        <span className="personal-file-icon" aria-hidden="true">{presentation.format === "pdf" ? "PDF" : "PPTX"}</span>
        <span><strong title={presentation.name}>{presentation.name}</strong><small>{slideCount ? `${slideCount} slides` : "Lendo apresentação…"}</small></span>
      </div>
      <div className="personal-preview-stage" aria-label={`Prévia do slide ${slidePosition}`}>
        <SlideRenderer key={`${presentation.id}:${presentation.format}`} presentation={presentation} slidePosition={slidePosition} onSlideCount={onSlideCount} />
      </div>
      <div className="personal-slide-controls" aria-label="Navegação dos slides pessoais">
        <button className="stanza-arrow" aria-label="Slide anterior" disabled={slidePosition <= 1 || !slideCount} onClick={() => onNavigate(-1)}>‹</button>
        <span className="stanza-counter" aria-live="polite"><strong>{slideCount ? slidePosition : "—"}</strong><span>de</span><strong>{slideCount || "—"}</strong></span>
        <button className="stanza-arrow" aria-label="Próximo slide" disabled={!slideCount || slidePosition >= slideCount} onClick={() => onNavigate(1)}>›</button>
        <button className={`personal-project-button${projectionActive ? " is-live" : ""}`} disabled={!slideCount || projectionActive || otherProjectionActive} onClick={onProject}>
          {projectionActive ? "● Projetando" : otherProjectionActive ? "🔒 Outra projeção ativa" : <><span className="play-pulse">▶</span> Projetar</>}
        </button>
      </div>
      {projectionActive && <p className="personal-live-hint">Use as setas para avançar nos slides também na TV. Esc encerra a projeção.</p>}
      {otherProjectionActive && <p className="personal-live-hint">Encerre a projeção atual com Esc para iniciar Estudos.</p>}
    </> : <div className="personal-empty-state">
      <span aria-hidden="true">▣</span><h3>Abra um arquivo para começar</h3>
      <p>Escolha um PDF ou PPTX baixado no computador. Os slides serão exibidos um por vez, sem enviar o arquivo para a internet.</p>
      <button className="personal-select-button" disabled={selectionBlocked} onClick={onChoose}>Pesquisar</button>
    </div>}
  </section>;
}
