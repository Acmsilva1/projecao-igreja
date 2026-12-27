import type { ComponentType } from "react";
import type { PersonalPresentation } from "./PersonalSlideRenderer";

export type PersonalPlaylistPanelItem = PersonalPresentation & {
  available: boolean;
  lastSlidePosition: number;
  slideCount: number;
};

export function PersonalPlaylistSidebar({
  presentation,
  projectionActive,
  otherProjectionActive,
  selectionBlocked,
  playlist,
  livePresentationId,
  onChoose,
  onClear,
  onSelectItem,
  onProjectItem,
  onRemoveItem,
  onStepDeck,
}: {
  presentation: PersonalPresentation | null;
  projectionActive: boolean;
  otherProjectionActive: boolean;
  selectionBlocked: boolean;
  playlist: PersonalPlaylistPanelItem[];
  livePresentationId: string | null;
  onChoose: () => void;
  onClear: () => void;
  onSelectItem: (id: string) => void;
  onProjectItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onStepDeck: (direction: -1 | 1) => void;
}) {
  const currentIndex = presentation ? playlist.findIndex((item) => item.id === presentation.id) : -1;
  const liveIndex = livePresentationId ? playlist.findIndex((item) => item.id === livePresentationId) : -1;
  const deckIndex = projectionActive && liveIndex >= 0 ? liveIndex : currentIndex;
  return <>
    <div className="playlist-heading personal-playlist-heading">
      <div><p className="section-label">SEQUÊNCIA</p><h2>Lista de reprodução</h2></div>
      <span className="playlist-count personal-playlist-count">{playlist.length}</span>
    </div>
    <div className="personal-file-actions personal-sidebar-actions">
      <button className="personal-select-button" disabled={selectionBlocked} onClick={onChoose} title="Escolher um ou vários arquivos PDF ou PPTX para a lista de reprodução">+ Adicionar arquivos</button>
      {playlist.length > 0 && <button className="personal-clear-button" disabled={selectionBlocked || projectionActive} onClick={onClear} title={projectionActive ? "Encerre a projeção com Esc antes de limpar a lista" : "Tirar todos os arquivos da lista"}>Limpar lista</button>}
    </div>
    {playlist.length > 1 && <div className="personal-deck-steps" aria-label="Navegar entre apresentações da lista">
      <button className="personal-deck-step" aria-label="Apresentação anterior da lista" title="Apresentação anterior da lista (só na prévia)" disabled={deckIndex <= 0 || otherProjectionActive} onClick={() => onStepDeck(-1)}>‹ Anterior</button>
      <button className="personal-deck-step" aria-label="Próxima apresentação da lista" title="Próxima apresentação da lista (só na prévia)" disabled={deckIndex < 0 || deckIndex >= playlist.length - 1 || otherProjectionActive} onClick={() => onStepDeck(1)}>Próxima ›</button>
    </div>}
    <div className="playlist-list personal-playlist-list" aria-label="Arquivos da lista de reprodução de Estudos">
      {playlist.map((item, index) => {
        const isLiveItem = projectionActive && livePresentationId === item.id;
        const isSelected = presentation?.id === item.id;
        const remembered = item.slideCount > 0 && item.lastSlidePosition > 1 ? ` · parou no slide ${item.lastSlidePosition}` : "";
        return <div
          className={`playlist-item personal-playlist-item${isSelected ? " selected" : ""}${isLiveItem ? " is-live" : ""}${item.available ? "" : " is-missing"}`}
          key={item.id}
          onClick={() => onSelectItem(item.id)}
          title="Um clique mostra na prévia · só o ▶ projeta este arquivo"
        >
          <span className="playlist-index">{String(index + 1).padStart(2, "0")}</span>
          <span className="playlist-copy">
            <strong title={item.name}>{item.name}</strong>
            <small>{!item.available ? "Arquivo não encontrado" : isLiveItem ? "● Em projeção" : `${item.format.toUpperCase()}${item.slideCount ? ` · ${item.slideCount} slides` : ""}${remembered}`}</small>
          </span>
          <button className={`song-queue-project personal-queue-project${isLiveItem ? " is-live" : ""}`} aria-pressed={isLiveItem} disabled={!item.available || otherProjectionActive} aria-label={`Projetar ${item.name}`} title="Projetar este arquivo" onClick={(event) => { event.stopPropagation(); onProjectItem(item.id); }}><span className="play-pulse">▶</span></button>
          <button className="playlist-remove" aria-label={`Remover ${item.name} da lista`} title={isLiveItem ? "O arquivo em projeção só sai da lista depois de encerrar com Esc" : "Remover da lista"} disabled={isLiveItem} onClick={(event) => { event.stopPropagation(); onRemoveItem(item.id); }}>×</button>
        </div>;
      })}
      {playlist.length === 0 && <p className="playlist-empty">Use “Adicionar arquivos” para montar a lista. Dá para escolher vários PDFs e PPTX de uma vez.</p>}
    </div>
    <div className="sidebar-bottom"><span className="connection-dot" />ARQUIVOS LOCAIS · SEM INTERNET</div>
  </>;
}

export function PersonalSlidesPanel({
  presentation,
  presentationMissing,
  slidePosition,
  slideCount,
  projectionActive,
  otherProjectionActive,
  selectionBlocked,
  playlist,
  livePresentationId,
  onChoose,
  onNavigate,
  onProject,
  onSlideCount,
  SlideRenderer,
}: {
  presentation: PersonalPresentation | null;
  presentationMissing: boolean;
  slidePosition: number;
  slideCount: number;
  projectionActive: boolean;
  otherProjectionActive: boolean;
  selectionBlocked: boolean;
  playlist: PersonalPlaylistPanelItem[];
  livePresentationId: string | null;
  onChoose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onProject: () => void;
  onSlideCount: (count: number) => void;
  SlideRenderer: ComponentType<{ presentation: PersonalPresentation; slidePosition: number; onSlideCount?: (count: number) => void }>;
}) {
  const currentIndex = presentation ? playlist.findIndex((item) => item.id === presentation.id) : -1;
  const currentIsLive = Boolean(presentation && projectionActive && livePresentationId === presentation.id);
  return <section className="personal-browser" aria-label="Prévia de Estudos">
    <header className="personal-browser-heading">
      <div><div className="eyebrow">ESTUDOS PESSOAIS</div><h2>Prévia</h2></div>
      {presentation && currentIndex >= 0 && <span className="personal-preview-position">Item {currentIndex + 1} de {playlist.length}</span>}
    </header>
    {presentation && !presentationMissing ? <>
      <div className="personal-file-summary">
        <span className="personal-file-icon" aria-hidden="true">{presentation.format === "pdf" ? "PDF" : "PPTX"}</span>
        <span><strong title={presentation.name}>{presentation.name}</strong><small>{slideCount ? `${slideCount} slides` : "Lendo apresentação…"}{currentIndex >= 0 ? ` · item ${currentIndex + 1} de ${playlist.length} da lista` : ""}</small></span>
      </div>
      <div className="personal-preview-stage" aria-label={`Prévia do slide ${slidePosition}`}>
        <div className="personal-preview-fit">
          <SlideRenderer key={`${presentation.id}:${presentation.format}`} presentation={presentation} slidePosition={slidePosition} onSlideCount={onSlideCount} />
        </div>
      </div>
      <div className="personal-slide-controls" aria-label="Navegação dos slides pessoais">
        <button className="stanza-arrow" aria-label="Slide anterior" disabled={slidePosition <= 1 || !slideCount} onClick={() => onNavigate(-1)}>‹</button>
        <span className="stanza-counter" aria-live="polite"><strong>{slideCount ? slidePosition : "—"}</strong><span>de</span><strong>{slideCount || "—"}</strong></span>
        <button className="stanza-arrow" aria-label="Próximo slide" disabled={!slideCount || slidePosition >= slideCount} onClick={() => onNavigate(1)}>›</button>
        <button className={`personal-project-button${currentIsLive ? " is-live" : ""}`} disabled={!slideCount || currentIsLive || otherProjectionActive} onClick={onProject}>
          {currentIsLive ? "● Projetando" : otherProjectionActive ? "🔒 Outra projeção ativa" : <><span className="play-pulse">▶</span> Projetar</>}
        </button>
      </div>
      {projectionActive && <p className="personal-live-hint">Use as setas para avançar nos slides também na TV. Para trocar de arquivo, use o ▶ do item na lista. Esc encerra a projeção.</p>}
      {otherProjectionActive && <p className="personal-live-hint">Encerre a projeção atual com Esc para iniciar Estudos.</p>}
    </> : presentation && presentationMissing ? <div className="personal-empty-state personal-missing-state">
      <span aria-hidden="true">⚠</span><h3>Arquivo não encontrado</h3>
      <p>“{presentation.name}” foi movido ou apagado do computador. Remova da lista ou adicione o arquivo de novo.</p>
    </div> : <div className="personal-empty-state">
      <span aria-hidden="true">▣</span><h3>Abra um arquivo para começar</h3>
      <p>Escolha um ou vários PDFs e PPTX baixados no computador. Os slides serão exibidos um por vez, sem enviar o arquivo para a internet.</p>
      <button className="personal-select-button" disabled={selectionBlocked} onClick={onChoose}>Adicionar arquivos</button>
    </div>}
  </section>;
}
