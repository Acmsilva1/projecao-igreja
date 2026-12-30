import { STANZA_SEPARATOR } from "./repositories/songs.js";

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

// Mantido por compatibilidade: hoje todos os louvores mostram o número (os infantis usam "CIAS - ").
function isGroupSong(title) {
  return false;
}

const styles = `
:root{color-scheme:dark;font-family:"Segoe UI",system-ui,sans-serif;background:#10131b;color:#e9eaf1}
body{margin:0}main{max-width:960px;margin:0 auto;padding:24px}
header{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid #282c39;padding:14px 24px;background:#12151d;flex-wrap:wrap}
header strong{letter-spacing:.08em}a{color:#aaa5ff}h1{font-size:24px;margin:8px 0 16px}
nav{display:flex;gap:12px;align-items:center}nav a{text-decoration:none;padding:6px 10px;border-radius:6px;color:#b8bdd0}nav a.active{background:#232838;color:#fff}
input,textarea,select{width:100%;box-sizing:border-box;border:1px solid #333846;border-radius:8px;background:#171a24;color:#e9eaf1;padding:10px;font:inherit}
textarea{min-height:420px;font-family:Consolas,monospace;font-size:14px;line-height:1.5}
textarea.notice-text{min-height:180px}
label{display:grid;gap:6px;margin-bottom:14px;color:#9da3b0;font-size:13px}
button,.button{display:inline-block;border:1px solid #7770ec;border-radius:8px;background:#7770ec;color:#fff;padding:9px 14px;font:inherit;cursor:pointer;text-decoration:none}
button.secondary,.button.secondary{background:#1b1e28;border-color:#393e4c;color:#d2d3de}button.danger{background:#a33d4f;border-color:#a33d4f}
table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #262a36;text-align:left;font-size:14px;vertical-align:middle}
th{color:#858b9c;font-size:11px;letter-spacing:.1em}.num{width:60px;color:#aaa5ff;font-variant-numeric:tabular-nums}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.grid{display:grid;grid-template-columns:140px 1fr;gap:12px}
.notice{border:1px solid #2f7a5a;border-radius:8px;padding:10px;color:#9ee0c0;margin-bottom:14px}
.error{border:1px solid #8d4d59;border-radius:8px;padding:10px;color:#ffb7c0;margin-bottom:14px}
.muted{color:#858b9c;font-size:13px}.login{max-width:360px;margin:12vh auto}
.thumb{width:112px;height:63px;object-fit:contain;background:#000;border:1px solid #2f3546;border-radius:6px;display:block}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;background:#232838;color:#c5c2ff;text-transform:uppercase}
.excerpt{max-width:360px;white-space:pre-line;color:#c5c9d6;font-size:12px;line-height:1.4}
.card{border:1px solid #262a36;border-radius:10px;padding:16px;background:#141822;margin-bottom:16px}
/* ===== Modal de confirmação estilizado (todas as páginas do /admin) ===== */
.confirm-overlay{position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;padding:16px;background:#05070cd9;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);animation:confirm-fade .16s ease-out}
.confirm-overlay[hidden]{display:none}
.confirm-card{width:min(440px,100%);box-sizing:border-box;background:#161a25;border:1px solid #2c3142;border-radius:16px;padding:22px 22px 18px;box-shadow:0 24px 70px #000c;text-align:center;animation:confirm-pop .18s ease-out}
.confirm-card.is-danger{border-color:#6e3340}
.confirm-card.is-warning{border-color:#5a4f9e}
.confirm-icon{width:52px;height:52px;margin:0 auto 12px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:24px;line-height:1}
.confirm-card.is-danger .confirm-icon{background:#3a1d26;border:1px solid #8d4d59}
.confirm-card.is-warning .confirm-icon{background:#2c2748;border:1px solid #7770ec}
.confirm-title{margin:0 0 8px;font-size:20px;color:#f1f2f8}
.confirm-message{margin:0 0 18px;color:#b8bdd0;font-size:15px;line-height:1.5;white-space:pre-line;overflow-wrap:anywhere}
.confirm-actions{display:flex;gap:10px;justify-content:center}
.confirm-actions button{flex:1 1 0;min-height:44px;font-size:15px;font-weight:600}
.confirm-actions button.warning{background:#c98a12;border-color:#e0a02a;color:#fff}
.confirm-actions button.danger{background:#b23a4d;border-color:#d1506a}
.confirm-actions button:focus-visible{outline:3px solid #aaa5ff;outline-offset:2px}
@keyframes confirm-fade{from{opacity:0}to{opacity:1}}
@keyframes confirm-pop{from{opacity:0;transform:translateY(8px) scale(.97)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.confirm-overlay,.confirm-card{animation:none}}
@media (max-width:640px){
  .confirm-overlay{padding:12px}
  .confirm-card{width:calc(100% - 24px);max-width:calc(100vw - 24px);padding:20px 16px 16px}
  .confirm-title{font-size:19px}
  .confirm-actions{flex-direction:column-reverse}
  .confirm-actions button{min-height:48px;font-size:16px;width:100%}
}
`;

function layout(title, body, { authenticated = false, version = null, section = "songs" } = {}) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)} · Projeção Igreja</title><style>${styles}</style></head><body>
${authenticated ? `<script src="/admin/assets/confirm.js" defer></script><header><div class="row"><strong>PROJEÇÃO IGREJA · PAINEL</strong><nav><a href="/admin" class="${section === "songs" ? "active" : ""}">Louvores</a><a href="/admin/illustrated" class="${section === "illustrated" ? "active" : ""}">Ilustrados</a><a href="/admin/notices" class="${section === "notices" ? "active" : ""}">Avisos</a></nav></div><div class="row">${version !== null ? `<span class="muted" id="header-version">Versão dos dados: ${version}</span>` : ""}<form method="post" action="/logout"><button class="secondary">Sair</button></form></div></header>` : ""}
<main>${body}</main></body></html>`;
}

export function loginPage({ error = "" } = {}) {
  return layout("Entrar", `<section class="login"><h1>Painel de louvores</h1>
${error ? `<p class="error">${escapeHtml(error)}</p>` : ""}
<form method="post" action="/login"><label>Senha de administrador<input type="password" name="password" autocomplete="current-password" required autofocus></label>
<button>Entrar</button></form></section>`);
}

export function songListPage({ songs, query, notice, version }) {
  const rows = songs.map((song) => `<tr><td class="num">${isGroupSong(song.title) ? "GL" : String(song.number).padStart(2, "0")}</td>
<td><a href="/admin/songs/${song.number}">${escapeHtml(song.title)}</a></td><td class="muted">${song.slide_count} estrofes</td></tr>`).join("");
  return layout("Louvores", `<div class="row" style="justify-content:space-between"><h1>Louvores</h1><a class="button" href="/admin/songs/new">Novo louvor</a></div>
${notice ? `<p class="notice">${escapeHtml(notice)}</p>` : ""}
<form method="get" action="/admin" class="row" style="margin-bottom:14px"><input name="q" value="${escapeHtml(query)}" placeholder="Buscar por número ou título" style="flex:1"><button class="secondary">Buscar</button></form>
<p class="muted">${songs.length} louvores</p>
<table><thead><tr><th>Nº</th><th>TÍTULO</th><th></th></tr></thead><tbody>${rows}</tbody></table>`, { authenticated: true, version, section: "songs" });
}

export function songFormPage({ mode, originalNumber = null, values, errors = [], version }) {
  const action = mode === "create" ? "/admin/songs" : `/admin/songs/${originalNumber}`;
  const groupSong = isGroupSong(values.title);
  const numberControl = groupSong && mode === "edit"
    ? `<input type="hidden" name="number" value=""><span class="muted">Avulso GL · sem número</span>`
    : `<input name="number" inputmode="numeric" value="${escapeHtml(values.number)}" placeholder="Vazio para GL - ...">`;
  return layout(mode === "create" ? "Novo louvor" : "Editar louvor", `<p><a href="/admin">← Voltar à lista</a></p>
<h1>${mode === "create" ? "Novo louvor" : `Editar louvor ${groupSong ? "GL" : String(originalNumber).padStart(2, "0")}`}</h1>
${errors.length ? `<div class="error">${errors.map(escapeHtml).join("<br>")}</div>` : ""}
<form method="post" action="${action}">
<div class="grid"><label>Número ${groupSong ? "(não exibido para GL)" : "(deixe vazio para GL - ...)"}${numberControl}</label>
<label>Título<input name="title" value="${escapeHtml(values.title)}" maxlength="200" required></label></div>
<label>Estrofes, na ordem de projeção. Separe uma estrofe da outra com uma linha contendo apenas <code>${STANZA_SEPARATOR}</code>.
<textarea name="stanzas" required>${escapeHtml(values.stanzas)}</textarea></label>
<div class="row"><button>Salvar</button>${mode === "edit" ? `<a class="button secondary" href="/admin/songs/${originalNumber}/delete">Excluir</a>` : ""}</div>
</form>`, { authenticated: true, version, section: "songs" });
}

export function deleteConfirmPage({ song, version }) {
  return layout("Excluir louvor", `<p><a href="/admin/songs/${song.number}">← Voltar</a></p>
<h1>Excluir o louvor ${String(song.number).padStart(2, "0")}?</h1>
<p>${escapeHtml(song.title)} · ${song.stanzas.length} estrofes. Ele some de todas as máquinas na próxima sincronização.</p>
<form method="post" action="/admin/songs/${song.number}/delete" class="row"><button class="danger">Excluir definitivamente</button><a class="button secondary" href="/admin/songs/${song.number}">Cancelar</a></form>`, { authenticated: true, version, section: "songs" });
}

export function stanzasToText(stanzas) {
  return stanzas.join(`\n${STANZA_SEPARATOR}\n`);
}

const homeStyles = `
.home-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin:22px 0}
.big-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:190px;border-radius:18px;border:1px solid #7770ec;background:linear-gradient(160deg,#4b45c6,#2f2b86);color:#fff;font-size:28px;font-weight:700;cursor:pointer;box-shadow:0 10px 30px #0006;transition:transform .12s ease,filter .12s ease}
.big-btn.alt{border-color:#2f9d78;background:linear-gradient(160deg,#237a5c,#15503c)}
.big-btn:hover{transform:translateY(-2px);filter:brightness(1.1)}
.big-btn .big-icon{font-size:46px;line-height:1}
.big-btn small{font-size:14px;font-weight:400;color:#dfe1f5;opacity:.85}
.flash[hidden]{display:none}
.overlay{position:fixed;inset:0;background:#05070ccc;display:flex;align-items:center;justify-content:center;padding:18px;z-index:50;overflow:auto}
.overlay[hidden]{display:none}
.overlay.preview-overlay{z-index:80;background:#020308e6}
body.modal-open{overflow:hidden}
.modal{width:min(980px,100%);max-height:calc(100vh - 36px);display:flex;flex-direction:column;background:#141822;border:1px solid #2c3142;border-radius:14px;box-shadow:0 20px 60px #000a}
.modal-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid #262a36}
.modal-head h2{margin:0;font-size:20px}
.modal-body{padding:16px 18px;overflow:auto}
.modal-foot{display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px 18px;border-top:1px solid #262a36;background:#12151d;border-radius:0 0 14px 14px}
.modal-foot .spacer{flex:1}
.close-x{background:transparent;border-color:transparent;color:#b8bdd0;font-size:22px;padding:2px 10px}
button.preview-btn{background:#1f5fa8;border-color:#2f78c9}
.editor-top{display:grid;grid-template-columns:150px 1fr;gap:12px;align-items:end}
.editor-top label{margin-bottom:8px}
.cias-toggle{display:flex;align-items:center;gap:8px;color:#c5c2ff;font-size:14px;margin:0 0 14px;cursor:pointer}
.cias-toggle input{width:18px;height:18px;accent-color:#7770ec}
.chips-bar{position:sticky;top:-16px;z-index:5;background:#141822;border:1px solid #262a36;border-radius:10px;padding:8px 10px;margin:6px 0 12px;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center}
.chip-group{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.chip-group .chip-title{font-size:11px;letter-spacing:.08em;color:#858b9c;text-transform:uppercase;margin-right:2px}
.chip{padding:5px 10px;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;background:#1b1e28}
.chip.voice{border:1px solid #2f7a5a;color:#68df99}
.chip.voice:hover{background:#1d3a2e}
.chip.repeat,.chip.block{border:1px solid #8a6a12;color:#ffbb00}
.chip.repeat:hover,.chip.block:hover{background:#3a3116}
.chips-hint{flex-basis:100%;font-size:12px;color:#858b9c}
.stanza{border:1px solid #2c3142;border-radius:10px;padding:10px;margin-bottom:10px;background:#11141c;transition:border-color .12s,box-shadow .12s}
.stanza.is-active{border-color:#7770ec;box-shadow:0 0 0 2px #7770ec44}
.stanza-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
.stanza-label{font-weight:700;color:#c5c2ff;font-size:14px}
.stanza-tools{display:flex;gap:6px;flex-wrap:wrap}
.icon-btn{padding:4px 9px;font-size:13px;background:#1b1e28;border-color:#393e4c;color:#d2d3de}
.icon-btn:disabled{opacity:.4;cursor:not-allowed}
textarea.stanza-text{min-height:96px;resize:vertical;font-family:Consolas,monospace;font-size:15px;line-height:1.45;background:#171a24}
.stanza-actions{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px}
.paste-panel{border:1px dashed #393e4c;border-radius:10px;padding:10px;margin-bottom:10px}
.paste-panel textarea{min-height:150px}
.search-results{display:grid;gap:6px;margin-top:10px}
.result{display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:#171a24;border:1px solid #2c3142;color:#e9eaf1;padding:10px 12px}
.result:hover,.result:focus{border-color:#7770ec;background:#1d2130;outline:none}
.result-num{min-width:52px;color:#aaa5ff;font-variant-numeric:tabular-nums;font-weight:700}
.result-title{flex:1}
.result-badge{color:#9ee0c0;font-size:12px}
.result-count{color:#858b9c;font-size:12px}
input.search-big{font-size:18px;padding:14px}
.preview-modal{width:min(1100px,96vw);display:flex;flex-direction:column;gap:12px}
.preview-stage{position:relative;width:100%;aspect-ratio:16/9;container-type:size;display:flex;flex-direction:column;padding:5% 4%;box-sizing:border-box;overflow:hidden;border-radius:10px;border:1px solid #1d3f6e;background-color:#062c61;background-image:radial-gradient(ellipse at 50% 110%,#147fc055,transparent 48%),linear-gradient(120deg,#031c49 0%,#064f87 50%,#052959 100%);color:#fff;font-family:"Segoe UI",system-ui,sans-serif}
.preview-title-strip{width:calc(100% + 8%);min-height:12.5%;flex:0 0 12.5%;display:grid;grid-template-columns:11% minmax(0,1fr) 11%;align-items:center;margin:-5% -4% 2%;padding:0 1.5%;box-sizing:border-box;background:linear-gradient(180deg,#a21c20,#720c12);color:#fff;box-shadow:0 2px 10px #0005;text-align:center}
.preview-title-strip>span{color:#ffe5e5;font:700 clamp(7px,2.4cqh,36px)/1 "Segoe UI",sans-serif;text-align:left}
.preview-title-strip>strong{grid-column:2;min-width:0;color:#fff;font:800 clamp(11px,5.75cqh,125px)/1.12 "Segoe UI",sans-serif;letter-spacing:.025em;text-shadow:0 1px 4px #0008;white-space:nowrap;overflow:hidden}
.preview-text{width:100%;max-width:96%;min-height:0;flex:1;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;align-self:center;overflow:hidden;margin:0;color:#fff;white-space:pre-wrap;font-weight:600;font-size:7.5cqh;line-height:1.2;text-align:center;text-shadow:0 2px 18px #001a2c}
.song-text-lines{display:block;width:100%;text-align:center}
.song-text-lines.song-columns{display:inline-grid;width:auto;max-width:100%;grid-template-columns:max-content max-content;column-gap:1.1em;justify-content:center;text-align:left;white-space:pre}
.song-columns>.song-column-span{grid-column:1 / -1;text-align:center}
.song-columns>span{min-width:0}
.stanza-readonly{display:block;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;font-family:"Segoe UI",system-ui,sans-serif;font-size:15px;font-weight:600;line-height:1.45;color:#e9eaf1;background:#151925;border:1px solid #2a2f3d;border-radius:8px;padding:12px 14px;min-height:48px;cursor:pointer;text-align:center;transition:border-color .12s,background .12s}
.stanza-readonly:hover,.stanza-readonly:focus{border-color:#7770ec;background:#191e2e;outline:none}
.stanza-readonly.is-empty{color:#858b9c;font-style:italic;font-weight:400}
.stanza-readonly .song-text-lines{font-size:15px;line-height:1.45}
.stanza-readonly .song-text-lines.song-columns{font-family:Consolas,monospace;font-size:14px}
.stanza-badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:#23214a;border:1px solid #4d48a8;color:#c5c2ff;margin-left:8px}
.stanza-edit-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:5px 12px;font-size:13px;font-weight:700;background:#5b54d6;border-color:#7770ec;color:#fff}
.stanza-edit-btn:hover{filter:brightness(1.1)}
.icon-btn.center-btn{display:inline-flex;align-items:center;gap:5px}
.icon-btn.center-btn.is-active{border-color:#7770ec;color:#c5c2ff;background:#23214a}
.icon-btn.undo-btn{border-color:#8a6a12;color:#ffdb70;background:#2a2414}
.icon-btn.danger-btn{background:#261820;border-color:#693044;color:#ff9fb5}
.icon-btn.danger-btn:hover:not(:disabled){background:#381f2c}
.icon-btn svg{width:14px;height:14px;display:block;flex:0 0 auto}
.stanzas-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:4px 0 10px}
.stanzas-toolbar-group{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.two-cols-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:8px;border:1px solid #393e4c;background:#1b1e28;font-size:13px;font-weight:600;color:#d2d3de;cursor:pointer;margin:0;white-space:nowrap}
.two-cols-pill:has(input:checked){border-color:#7770ec;background:#23214a;color:#c5c2ff}
.two-cols-pill input{width:15px;height:15px;accent-color:#7770ec;margin:0;flex:0 0 auto}
.stanza-modal-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.song-text-lines.is-chorus{color:#ffe36a}
.song-final-label,.projected-song-final-label{color:#ffe36a}
.song-repeat-marker{color:#ffbb00;font-weight:800}
.song-parenthetical-highlight{color:#ffad55}
.song-voice-marker{color:#68df99;font-weight:700}
.projected-song-marker{color:#ffbb00;font-weight:800}
.projected-instrument-note{display:inline-block;margin:0 .45em;color:#ffd34a;font-size:.68em;opacity:.72;vertical-align:.12em}
.song-end-marker{width:100%;flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;gap:1cqh;margin-top:auto;padding:1cqh 0 1.2cqh;color:#ffbb00;font-size:clamp(9px,2.5cqh,56px);font-weight:800;line-height:1;text-shadow:0 2px 12px #001a2c}
.song-end-marker[hidden]{display:none}
.song-end-marker>span{margin-right:1.5%}
.song-end-rule{width:100%;border-top:2px dotted #ffe36aa6}
.preview-controls{display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:wrap}
.preview-controls .indicator{min-width:150px;text-align:center;color:#d2d3de}
@media (max-width:640px){.home-actions{grid-template-columns:1fr}.editor-top{grid-template-columns:1fr}.big-btn{min-height:140px;font-size:24px}}

/* ===== Ajustes mobile (<= 640px) ===== */
@media (max-width: 640px) {
  html, body { max-width: 100%; overflow-x: hidden; }
  input, textarea, select { font-size: 16px; }
  button, .button, .chip, .icon-btn, .result, a { touch-action: manipulation; }
  header { padding: max(10px, env(safe-area-inset-top)) 12px 10px; gap: 8px; }
  header .row { gap: 8px; }
  header strong { font-size: 13px; letter-spacing: .05em; }
  header nav { gap: 4px; }
  header nav a { padding: 8px 9px; font-size: 14px; }
  header form button { padding: 8px 12px; min-height: 40px; }
  main { padding: 16px 12px max(20px, env(safe-area-inset-bottom)); }
  h1 { font-size: 22px; }

  .home-actions { grid-template-columns: 1fr; gap: 14px; margin: 16px 0; }
  .big-btn { min-height: 132px; width: 100%; font-size: 26px; border-radius: 16px; }
  .big-btn .big-icon { font-size: 40px; }
  #home-summary { line-height: 1.5; }

  /* Modais de Adicionar/Editar em tela cheia */
  .overlay:not(.preview-overlay) { padding: 0; align-items: stretch; justify-content: stretch; overflow: hidden; }
  .overlay:not(.preview-overlay) .modal { width: 100vw; max-width: 100vw; height: 100vh; height: 100dvh; max-height: 100vh; max-height: 100dvh; border-radius: 0; border: 0; }
  .modal-head { flex: 0 0 auto; position: sticky; top: 0; z-index: 6; padding: max(10px, env(safe-area-inset-top)) 14px 10px; background: #141822; }
  .modal-head h2 { font-size: 18px; }
  .close-x { min-width: 44px; min-height: 44px; }
  .modal-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; padding: 12px; }
  .modal-foot { flex: 0 0 auto; position: sticky; bottom: 0; z-index: 6; gap: 8px; padding: 10px 12px; padding-bottom: max(12px, env(safe-area-inset-bottom)); }
  .modal-foot .spacer { display: none; }
  .modal-foot button { flex: 1 1 calc(50% - 8px); min-height: 46px; padding: 10px 8px; font-size: 15px; }
  .modal-foot button[hidden] { display: none; }

  .editor-top { grid-template-columns: 1fr; gap: 4px; }
  .editor-top label { margin-bottom: 8px; }
  .editor-top input[data-field=number] { max-width: 160px; }
  .cias-toggle { font-size: 15px; align-items: flex-start; line-height: 1.35; }
  .cias-toggle input { flex: 0 0 auto; width: 22px; height: 22px; margin-top: 1px; }
  .cias-toggle code { white-space: nowrap; }
  .cias-toggle { display: block; }
  .cias-toggle input { vertical-align: -5px; margin-right: 6px; }

  /* Barra de itens especiais compacta: 2 faixas horizontais roláveis */
  .chips-bar { top: -12px; flex-direction: column; align-items: stretch; flex-wrap: nowrap; gap: 6px; padding: 6px 8px; margin: 4px 0 10px; }
  .chip-group { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; white-space: nowrap; scrollbar-width: none; padding-bottom: 2px; }
  .chip-group::-webkit-scrollbar { display: none; }
  .chip-group .chip-title { flex: 0 0 auto; font-size: 10px; }
  .chip { flex: 0 0 auto; min-height: 38px; padding: 7px 12px; font-size: 14px; white-space: nowrap; }
  .chips-hint { display: none; }

  /* Estrofes */
  .stanza { padding: 8px; }
  .stanza-head { gap: 6px; }
  .stanza-label { font-size: 14px; white-space: nowrap; }
  .stanza-tools { gap: 5px; flex-wrap: nowrap; }
  .icon-btn { min-width: 40px; min-height: 40px; padding: 6px 9px; font-size: 14px; }
  textarea.stanza-text { font-size: 16px; min-height: 88px; }
  .stanza-actions button { flex: 1 1 auto; min-height: 44px; }
  .paste-panel textarea { font-size: 16px; }

  /* Busca do Editar */
  input.search-big { font-size: 16px; padding: 13px 12px; }
  .result { min-height: 52px; padding: 12px; gap: 10px; flex-wrap: nowrap; }
  .result-num { min-width: 44px; }
  .result-title { min-width: 0; overflow-wrap: anywhere; }
  .result-badge { flex: 0 0 auto; white-space: nowrap; font-size: 12px; }
  .result-count { flex: 0 0 auto; white-space: nowrap; }

  /* Prévia */
  .overlay.preview-overlay { padding: 10px; align-items: center; }
  .preview-modal { width: 100%; max-width: 100%; gap: 10px; }
  .preview-text { font-size: clamp(9px, 7.5cqh, 60px); }
  .preview-controls { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; width: 100%; padding-bottom: env(safe-area-inset-bottom); }
  .preview-controls button { min-height: 46px; font-size: 15px; padding: 10px 8px; }
  .preview-controls .indicator { min-width: 0; font-size: 14px; white-space: nowrap; }
  .preview-controls #preview-close { grid-column: 1 / -1; }
}
@media (max-width: 380px) {
  .icon-btn { min-width: 36px; padding: 6px 7px; font-size: 13px; }
  .stanza-tools { gap: 4px; }
}
/* ===== Modal centralizado de edição de estrofe (Desktop e Celular) ===== */
.stanza-overlay{z-index:70;padding:20px;align-items:center;justify-content:center;overflow:auto;background:#05070cd9;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
.stanza-modal{width:min(94vw,960px);max-width:960px;max-height:90vh;display:flex;flex-direction:column;background:#121621;border:1px solid #2e3447;border-radius:14px;box-shadow:0 24px 70px #000c;overflow:hidden}
.stanza-modal-head{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 18px;border-bottom:1px solid #262a36;background:#161b28}
.stanza-modal-head strong{font-size:18px;color:#fff;white-space:nowrap}
.stanza-modal-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:10px;padding:14px 18px;overflow:auto}
.stanza-modal-foot{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:12px 18px;border-top:1px solid #262a36;background:#12151d}
.stanza-modal-foot .spacer{flex:1}
.stanza-modal-foot button{min-height:40px;padding:8px 18px;font-size:15px}
.sublines-columns-head{display:grid;grid-template-columns:30px minmax(0,1fr) 36px minmax(0,1fr) 34px;gap:8px;padding:0 2px 2px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#8c95b0}
.sublines-columns-head span:first-child{grid-column:2}
.sublines-columns-head span:last-child{grid-column:4}
.sublines-list{display:flex;flex-direction:column;gap:8px}
.subline-row{display:grid;grid-template-columns:30px minmax(0,1fr) 36px minmax(0,1fr) 34px;gap:8px;align-items:start}
.subline-num{display:flex;align-items:center;justify-content:center;height:38px;border-radius:7px;background:#1a1f2e;border:1px solid #252b3d;color:#7e87a1;font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;user-select:none}
.subline-input{width:100%;box-sizing:border-box;height:38px;padding:7px 11px;border-radius:8px;background:#0e121c;border:1px solid #2b3145;color:#eef0f7;font-family:Consolas,monospace;font-size:15px;line-height:1.3}
.subline-input:focus{border-color:#7770ec;outline:none;box-shadow:0 0 0 2px #7770ec33}
.subline-input.is-centered{text-align:center}
.subline-plus-btn{width:36px;height:38px;padding:0;border-radius:8px;border:1px solid #4966a8;background:#18233a;color:#9ec0ff;font-size:20px;font-weight:700;line-height:1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background .12s,border-color .12s}
.subline-plus-btn:hover{background:#233357;border-color:#6e94e8}
.subline-plus-btn.is-open{background:#2e4473;border-color:#8cb0ff;color:#fff}
.subline-extras-cell{display:flex;flex-direction:column;gap:6px;min-width:0}
.subline-extra-item{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:nowrap}
.subline-extra-input{flex:1 1 0;min-width:0;height:38px;box-sizing:border-box;padding:7px 10px;border-radius:8px;font-family:Consolas,monospace;font-size:14px;font-weight:700;background:#151926;border:1px solid #30374c;color:#e9eaf1}
.subline-extra-input:focus{outline:none;box-shadow:0 0 0 2px #ffffff22}
.subline-extra-item.extra-kind-text .subline-extra-input{color:#ffad55;border-color:#9e6224;background:#1e160d}
.subline-extra-item.extra-kind-repeat .subline-extra-input,.subline-extra-item.extra-kind-block .subline-extra-input{color:#ffbb00;border-color:#8a6a12;background:#1e1a0b}
.subline-extra-item.extra-kind-voice .subline-extra-input{color:#68df99;border-color:#2f7a5a;background:#0e1d16}
.subline-extra-badge{flex:0 0 auto;height:34px;padding:0 9px;border-radius:7px;font-size:12px;font-weight:700;white-space:nowrap;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.subline-extra-item.extra-kind-text .subline-extra-badge{color:#ffad55;border:1px solid #9e6224;background:#261a0e}
.subline-extra-item.extra-kind-repeat .subline-extra-badge,.subline-extra-item.extra-kind-block .subline-extra-badge{color:#ffbb00;border:1px solid #8a6a12;background:#26200c}
.subline-extra-item.extra-kind-voice .subline-extra-badge{color:#68df99;border:1px solid #2f7a5a;background:#13291f}
.subline-extra-pos-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:5px 8px;border-radius:7px;background:#101420;border:1px solid #2a3146;font-size:12px;color:#b2b8cb}
.subline-extra-pos-row select,.subline-extra-pos-row input{width:auto;padding:4px 7px;font-size:12px;border-radius:6px;background:#171c2b;border:1px solid #343d57;color:#e9eaf1}
.subline-extra-pos-row input{width:130px}
.subline-extra-del{flex:0 0 auto;width:34px;height:34px;padding:0;border-radius:7px;background:#261820;border:1px solid #693044;color:#ff9fb5;font-size:16px;line-height:1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
.subline-extra-del:hover{background:#3a202e}
.subline-row>.subline-num{grid-column:1;grid-row:1}
.subline-row>.subline-input{grid-column:2;grid-row:1;min-width:0}
.subline-row>.subline-plus-btn{grid-column:3;grid-row:1}
.subline-remove-btn{grid-column:5;grid-row:1;width:34px;height:38px;box-sizing:border-box;padding:0;border-radius:8px;border:1px solid transparent;background:transparent;color:#8c95b0;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background .12s,border-color .12s,color .12s}
.subline-remove-btn:hover{background:#3a202e;border-color:#693044;color:#ff9fb5}
.subline-remove-btn:focus-visible{outline:2px solid #ff9fb5;outline-offset:1px}
#stanza-edit-undo[hidden]{display:none}
.subline-remove-btn svg{display:block;pointer-events:none}
.subline-popover{background:#151c2d;border:1px solid #4966a8;border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;box-shadow:0 12px 28px #0009}
.subline-popover-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:700;color:#dce4ff}
.subline-popover-close{width:24px;height:24px;padding:0;border-radius:6px;background:#1f273d;border:1px solid #364366;color:#b8c4e6;font-size:14px;line-height:1;cursor:pointer}
.subline-popover-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.pop-btn{padding:5px 10px;border-radius:7px;font-size:12.5px;font-weight:700;cursor:pointer;line-height:1.2;white-space:nowrap}
.pop-btn.kind-text{color:#ffad55;border:1px solid #9e6224;background:#261a0e}
.pop-btn.kind-text:hover{background:#382513}
.pop-btn.kind-repeat{color:#ffbb00;border:1px solid #8a6a12;background:#26200c}
.pop-btn.kind-repeat:hover{background:#382f12}
.pop-btn.kind-voice{color:#68df99;border:1px solid #2f7a5a;background:#13291f}
.pop-btn.kind-voice:hover{background:#1b3b2c}
.pop-pos-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-top:4px;border-top:1px solid #25304d;font-size:12px;color:#9ea9c7}
.pop-pos-btn{padding:3px 9px;border-radius:6px;font-size:12px;font-weight:600;background:#1a2134;border:1px solid #313d5d;color:#c3cde8;cursor:pointer}
.pop-pos-btn.is-active{background:#2c3b66;border-color:#7770ec;color:#fff}
.pop-word-input{width:130px;padding:4px 7px;font-size:12px;border-radius:6px;background:#0e121c;border:1px solid #343f5e;color:#e9eaf1}
.subline-block-row{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:9px;background:#1d190c;border:1px solid #6b5314}
.subline-block-tag{flex:0 0 auto;padding:3px 8px;border-radius:6px;background:#2e260f;border:1px solid #8a6a12;color:#ffbb00;font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase}
.subline-block-input{flex:1 1 0;min-width:0;height:34px;box-sizing:border-box;padding:5px 10px;border-radius:7px;background:#12100a;border:1px solid #6b5314;color:#ffbb00;font-family:Consolas,monospace;font-size:14px;font-weight:700}
.subline-block-row.block-kind-voice{background:#0e1d16;border-color:#2f7a5a}
.subline-block-row.block-kind-voice .subline-block-tag,.subline-block-row.block-kind-voice .subline-block-input{color:#68df99;border-color:#2f7a5a;background:#13291f}
.subline-block-row.block-kind-text{background:#1e160d;border-color:#9e6224}
.subline-block-row.block-kind-text .subline-block-tag,.subline-block-row.block-kind-text .subline-block-input{color:#ffad55;border-color:#9e6224;background:#261a0e}
.sublines-footer{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;padding-top:10px;border-top:1px solid #222736}
.sublines-footer button{padding:7px 13px;font-size:13px;font-weight:700}
.sublines-tip{font-size:12px;color:#7e87a1;margin-left:auto}
.block-picker-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 10px;border-radius:9px;background:#18160d;border:1px solid #6b5314}
.block-picker-bar[hidden]{display:none}
.block-picker-label{font-size:12px;font-weight:700;color:#e6c45c;margin-right:4px}
@media (max-width:700px){
  .sublines-columns-head{display:none}
  .subline-row{grid-template-columns:28px minmax(0,1fr) 38px 36px;gap:6px}
  .subline-extras-cell{grid-column:1 / -1;grid-row:2;padding-left:34px}
  .subline-extras-cell:empty{display:none}
  .subline-remove-btn{grid-column:4;grid-row:1;width:36px;border-color:#2b3145}
  .sublines-tip{margin-left:0;flex-basis:100%}
}
@media (max-width:640px){
  .stanza-overlay{padding:0;align-items:stretch;justify-content:stretch;overflow:hidden;background:#10131b}
  .stanza-modal{width:100vw;max-width:100vw;height:100vh;height:100dvh;max-height:100dvh;border-radius:0;border:0}
  .stanza-modal-head{padding:max(10px,env(safe-area-inset-top)) 12px 10px;gap:8px}
  .stanza-modal-body{padding:12px}
  .stanza-modal-foot{padding:10px 12px;padding-bottom:max(12px,env(safe-area-inset-bottom))}
  .stanza-modal-foot .spacer{display:none}
  .stanza-modal-foot button{flex:1 1 0;min-height:46px;font-size:16px}
  .stanza-head{flex-wrap:wrap}
  .stanza-tools{flex-wrap:wrap;justify-content:flex-end}
  .stanza-edit-btn{min-height:38px;padding:6px 12px;font-size:14px}
  textarea{resize:none}
}
`;

const CHIP_GROUPS = [
  { title: "Vozes", cls: "voice", kind: "voice", items: [["(T)", "Todos"], ["(H)", "Homens"], ["(M)", "Mulheres"], ["(S)", "Servas / soprano"], ["(V)", "Varões"], ["(SERVAS)", "Servas"], ["(VARÕES)", "Varões"]] },
  { title: "Repetições", cls: "repeat", kind: "repeat", items: [["(2X)", "Repetir 2 vezes"], ["(3X)", "Repetir 3 vezes"], ["(4X)", "Repetir 4 vezes"], ["(5X)", "Repetir 5 vezes"], ["(2X NO FINAL)", "Repetir 2 vezes no final"], ["(2X NO INÍCIO)", "Repetir 2 vezes no início"]] },
  { title: "Blocos", cls: "block", kind: "block", items: [["CORO", "Marca a linha de coro (amarela)"], ["CORO (2X)", "Coro repetido 2 vezes"], ["BIS", "Indicação de bis"], ["INSTRUMENTOS", "Parte instrumental (ganha ♪)"], ["FINAL:", "Indicação de final"]] },
];

function chipsBar() {
  const groups = CHIP_GROUPS.map((group) => {
    const chips = group.items.map(([marker, tip]) =>
      '<button type="button" class="chip ' + group.cls + '" data-marker="' + escapeHtml(marker) + '" data-kind="' + group.kind + '" title="' + escapeHtml(tip + " — insere onde o cursor está parado") + '">' + escapeHtml(marker) + "</button>",
    ).join("");
    return '<span class="chip-title">' + group.title + "</span>" + chips;
  });
  return '<div class="chips-bar" data-chips><div class="chip-group chip-row-voices">' + groups[0] + '</div><div class="chip-group chip-row-marks">' + groups[1] + groups[2] + "</div>" + '<span class="chips-hint">Clique para adicionar em "Extras e indicações" da estrofe ativa; texto livre no campo extra entra em laranja.</span></div>';
  //
  return '<div class="chips-bar" data-chips>' + groups + '<span class="chips-hint">Clique para adicionar em "Extras e indicações" da estrofe ativa; texto livre no campo extra entra em laranja.</span></div>';
}

function editorMarkup(id) {
  return '<div class="editor" id="editor-' + id + '">' +
    '<div class="flash" data-flash hidden></div>' +
    '<div class="editor-top">' +
    '<label>Número<input data-field="number" inputmode="numeric" maxlength="4" autocomplete="off"></label>' +
    '<label>Título<input data-field="title" maxlength="200" autocomplete="off" placeholder="Ex.: TEU POVO CLAMA"></label>' +
    "</div>" +
    '<label class="cias-toggle"><input type="checkbox" data-field="cias"> Infantil (<code>CIAS&nbsp;-&nbsp;</code>) — coloca o prefixo no título; na projeção o número fica oculto</label>' +
    '<div class="stanzas-toolbar"><span class="muted" style="font-size:13px">Clique em <strong>Editar estrofe</strong> (ou no card) para editar sublinhas e extras.</span>' +
    '<div class="stanzas-toolbar-group">' +
    '<button type="button" class="icon-btn center-btn" data-act="center-all" title="Centralizar todas as estrofes, limpar espaços avulsos e desativar duas colunas">' +
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12M4 6.5h8M2.5 10h11M4.5 13.5h7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>Centralizar todas</button>' +
    '<button type="button" class="icon-btn undo-btn" data-act="undo-center-all" hidden>Desfazer</button>' +
    '</div></div>' +
    '<div class="stanzas" data-stanzas></div>' +
    '<div class="stanza-actions"><button type="button" class="secondary" data-act="add-stanza">+ Nova estrofe</button>' +
    '<button type="button" class="secondary" data-act="paste-toggle">Colar letra inteira e dividir</button></div>' +
    '<div class="paste-panel" data-paste-panel hidden><label>Cole a letra inteira. Separe as estrofes com uma linha em branco (ou uma linha com <code>---</code>).</label>' +
    '<textarea data-paste-text spellcheck="false"></textarea>' +
    '<div class="row" style="margin-top:8px"><button type="button" data-act="paste-apply">Dividir em estrofes</button><button type="button" class="secondary" data-act="paste-cancel">Cancelar</button></div></div>' +
    "</div>";
}

export function songHomePage({ notice = "", version, total = null, nextNumber = null }) {
  const body = '<h1>Central de louvores</h1>' +
    '<div class="flash notice" id="home-flash"' + (notice ? "" : " hidden") + ">" + escapeHtml(notice) + "</div>" +
    '<p class="muted" id="home-summary">' + (total !== null ? total + " louvores cadastrados · " : "") + (nextNumber !== null ? "próximo número livre: " + nextNumber + " · " : "") + "versão dos dados: " + escapeHtml(version) + "</p>" +
    '<div class="home-actions">' +
    '<button type="button" class="big-btn" id="btn-add"><span class="big-icon">＋</span>Adicionar letra<small>Novo louvor com estrofes separadas</small></button>' +
    '<button type="button" class="big-btn alt" id="btn-edit"><span class="big-icon">✎</span>Editar letra<small>Buscar por número ou título e editar</small></button>' +
    "</div>" +
    '<noscript><p class="error">Ative o JavaScript para usar a central de louvores.</p></noscript>' +
    '<div class="overlay" id="overlay-add" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="add-heading">' +
    '<div class="modal-head"><h2 id="add-heading">Adicionar letra</h2><button type="button" class="close-x" data-close-add aria-label="Fechar">×</button></div>' +
    '<div class="modal-body">' + editorMarkup("add") + "</div>" +
    '<div class="modal-foot"><button type="button" class="preview-btn" data-act="preview">👁 Visualizar prévia</button><span class="spacer"></span>' +
    '<button type="button" class="secondary" data-close-add>Cancelar</button><button type="button" data-act="save">Salvar louvor</button></div>' +
    "</div></div>" +
    '<div class="overlay" id="overlay-edit" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="edit-modal-heading">' +
    '<div class="modal-head"><h2 id="edit-modal-heading">Editar letra</h2><button type="button" class="close-x" data-close-edit aria-label="Fechar">×</button></div>' +
    '<div class="modal-body">' +
    '<div id="edit-search-panel"><label>Buscar por número ou título<input class="search-big" id="edit-search" autocomplete="off" placeholder="Ex.: 847 ou teu povo"></label>' +
    '<p class="muted" id="edit-search-status"></p><div class="search-results" id="edit-results"></div></div>' +
    '<div id="edit-editor-panel" hidden><p class="muted" id="edit-heading" style="margin-top:0"></p>' + editorMarkup("edit") + "</div>" +
    "</div>" +
    '<div class="modal-foot"><button type="button" class="preview-btn" data-act="preview">👁 Visualizar prévia</button><span class="spacer"></span>' +
    '<button type="button" class="danger" id="edit-delete">Excluir louvor</button><button type="button" class="secondary" id="edit-switch">Trocar louvor</button>' +
    '<button type="button" class="secondary" data-close-edit>Fechar</button><button type="button" data-act="save">Salvar alterações</button></div>' +
    "</div></div>" +
    '<div class="overlay preview-overlay" id="overlay-preview" hidden><div class="preview-modal" role="dialog" aria-modal="true" aria-label="Prévia da projeção">' +
    '<div class="preview-stage" id="preview-stage">' +
    '<div class="preview-title-strip"><span>LOUVOR</span><strong id="preview-title"></strong></div>' +
    '<p class="preview-text" id="preview-body"></p>' +
    '<div class="song-end-marker" id="preview-end" aria-label="Fim do louvor"><span>Fim</span><div class="song-end-rule"></div></div>' +
    "</div>" +
    '<div class="preview-controls"><button type="button" class="secondary" id="preview-prev">← Anterior</button><span class="indicator" id="preview-indicator"></span>' +
    '<button type="button" class="secondary" id="preview-next">Próxima →</button><button type="button" id="preview-close">Fechar prévia (Esc)</button></div>' +
    "</div></div>" +
    '<div class="overlay stanza-overlay" id="overlay-stanza" hidden><div class="stanza-modal" role="dialog" aria-modal="true" aria-labelledby="stanza-edit-title">' +
    '<div class="stanza-modal-head"><strong id="stanza-edit-title">Estrofe 1</strong>' +
    '<div class="stanza-modal-head-actions">' +
    '<button type="button" class="icon-btn center-btn" id="stanza-edit-center" title="Centralizar estrofe, limpar espaços avulsos e desativar duas colunas">' +
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12M4 6.5h8M2.5 10h11M4.5 13.5h7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>Centralizar</button>' +
    '<button type="button" class="icon-btn undo-btn" id="stanza-edit-undo" hidden>Desfazer</button>' +
    '<label class="two-cols-pill"><input type="checkbox" id="stanza-edit-two-cols"><span>Duas colunas</span></label>' +
    '<button type="button" class="close-x" id="stanza-edit-close" aria-label="Cancelar edição da estrofe">×</button>' +
    '</div></div>' +
    '<div class="stanza-modal-body">' +
    '<div class="sublines-columns-head"><span>Sublinha da letra</span><span>Extra / 2ª voz à frente (clique no "+")</span></div>' +
    '<div class="sublines-list" id="stanza-sublines"></div>' +
    '<div class="sublines-footer">' +
    '<button type="button" class="secondary" id="stanza-add-subline">+ Nova sublinha</button>' +
    '<button type="button" class="secondary" id="stanza-add-block-toggle">+ Linha de bloco (CORO / BIS / FINAL)</button>' +
    '<span class="sublines-tip">Dica: Enter na sublinha cria a próxima linha embaixo.</span>' +
    '</div>' +
    '<div class="block-picker-bar" id="stanza-block-picker" hidden>' +
    '<span class="block-picker-label">Inserir bloco:</span>' +
    '<button type="button" class="pop-btn kind-repeat" data-block-marker="CORO">CORO</button>' +
    '<button type="button" class="pop-btn kind-repeat" data-block-marker="CORO (2X)">CORO (2X)</button>' +
    '<button type="button" class="pop-btn kind-repeat" data-block-marker="BIS">BIS</button>' +
    '<button type="button" class="pop-btn kind-repeat" data-block-marker="FINAL:">FINAL:</button>' +
    '<button type="button" class="pop-btn kind-repeat" data-block-marker="INSTRUMENTOS">INSTRUMENTOS</button>' +
    '</div></div>' +
    '<div class="stanza-modal-foot"><span class="spacer"></span><button type="button" class="secondary" id="stanza-edit-cancel">Cancelar</button><button type="button" id="stanza-edit-done">Concluir</button></div>' +
    "</div></div>" +
    '<script src="/admin/assets/songs.js" defer><\/script>';
  return layout("Louvores", "<style>" + homeStyles + "</style>" + body, { authenticated: true, version, section: "songs" });
}

const panelCss = `
/* ===== Padrão visual compartilhado: Ilustrados e Avisos ===== */
.panel-top{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin:4px 0 6px}
.panel-top h1{margin:0 0 6px}
.panel-summary{margin:0;line-height:1.5}
.panel-action{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:52px;padding:12px 22px;border-radius:14px;font-size:17px;font-weight:700;border:1px solid #7770ec;background:linear-gradient(160deg,#4b45c6,#2f2b86);color:#fff;cursor:pointer;box-shadow:0 8px 24px #0005}
.panel-action.alt{border-color:#2f9d78;background:linear-gradient(160deg,#237a5c,#15503c)}
.panel-action:hover{filter:brightness(1.1)}
.panel-search{position:relative;margin:16px 0 10px}
.panel-search input{font-size:16px;padding:13px 14px}
.panel-count{margin:0 0 12px}
.media-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
.media-card{display:flex;flex-direction:column;border:1px solid #262a36;border-radius:14px;background:#141822;overflow:hidden;transition:border-color .12s}
.media-card:hover{border-color:#4a4f8a}
.media-card[hidden]{display:none}
.media-thumb{position:relative;display:block;width:100%;aspect-ratio:16/9;background:#05070c;border:0;padding:0;cursor:pointer;overflow:hidden}
.media-thumb img{width:100%;height:100%;object-fit:contain;display:block}
.media-thumb .thumb-hint{position:absolute;right:8px;bottom:8px;background:#000a;color:#fff;font-size:12px;padding:3px 8px;border-radius:999px;opacity:0;transition:opacity .12s}
.media-thumb:hover .thumb-hint,.media-thumb:focus .thumb-hint{opacity:1}
.text-thumb{width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding:10px 14px;box-sizing:border-box;text-align:center;color:#fff;white-space:pre-line;font-size:14px;line-height:1.3;background-color:#062c61;background-image:radial-gradient(ellipse at 50% 110%,#147fc055,transparent 48%),linear-gradient(120deg,#031c49 0%,#064f87 50%,#052959 100%);overflow:hidden}
.media-body{padding:10px 12px 4px;display:flex;flex-direction:column;gap:4px}
.media-title{display:flex;gap:8px;align-items:baseline;font-weight:700;line-height:1.3}
.media-title .n{color:#aaa5ff;font-variant-numeric:tabular-nums;flex:0 0 auto}
.media-title .t{min-width:0;overflow-wrap:anywhere}
.media-meta{display:flex;gap:6px;flex-wrap:wrap;align-items:center;color:#858b9c;font-size:12px}
.media-actions{display:flex;gap:8px;flex-wrap:nowrap;padding:10px 12px 12px;margin-top:auto}
.media-actions>*{flex:1 1 0;min-width:0}
.media-actions button,.media-actions .button{width:100%;text-align:center;padding:8px 6px;font-size:14px;white-space:nowrap}
.media-actions form{display:flex;margin:0}
.badge.kind-image{background:#1d3a4a;color:#9fd3f0}
.badge.kind-text{background:#3a3116;color:#ffd766}
.empty-state{border:1px dashed #393e4c;border-radius:14px;padding:28px 16px;text-align:center;color:#858b9c}
.modal-foot .spacer{flex:1}
.viewer-modal{width:min(1100px,96vw);display:flex;flex-direction:column;gap:12px}
.viewer-stage{position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:10px;overflow:hidden;border:1px solid #1d3f6e;display:flex;align-items:center;justify-content:center;container-type:size}
.viewer-stage img{width:100%;height:100%;object-fit:contain;display:block}
.viewer-stage .text-thumb{font-size:clamp(12px,6cqh,64px);padding:6% 8%}
.viewer-head{display:flex;justify-content:space-between;align-items:center;gap:10px;color:#e9eaf1}
.viewer-head strong{font-size:17px;min-width:0;overflow-wrap:anywhere}
.kind-tabs{display:flex;gap:8px;margin-bottom:14px}
.kind-tabs button{flex:1;min-height:44px;background:#1b1e28;border-color:#393e4c;color:#d2d3de}
.kind-tabs button.active{background:#7770ec;border-color:#7770ec;color:#fff}
.file-preview{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;margin:4px 0 12px}
.file-preview figure{margin:0;border:1px solid #2c3142;border-radius:8px;overflow:hidden;background:#000}
.file-preview img{width:100%;aspect-ratio:16/9;object-fit:contain;display:block}
.file-preview figcaption{font-size:11px;color:#858b9c;padding:3px 6px;background:#141822}
.manage-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.viewer-modal .preview-controls{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap}
.viewer-modal .preview-controls .indicator{min-width:120px;text-align:center;color:#d2d3de}
.viewer-modal .preview-controls [hidden]{display:none}
.manage-grid .media-card .media-body{padding-bottom:10px}
@media (max-width:640px){
  .panel-top{align-items:stretch;flex-direction:column;gap:10px}
  .panel-action{width:100%;min-height:56px}
  .media-grid{grid-template-columns:1fr;gap:12px}
  .media-thumb .thumb-hint{opacity:1}
  .media-actions button,.media-actions .button{min-height:44px;font-size:15px}
  .panel-search input{font-size:16px}
  .overlay.preview-overlay#overlay-viewer{padding:0;align-items:stretch;justify-content:stretch;overflow:hidden}
  #overlay-viewer .viewer-modal{width:100vw;max-width:100vw;height:100vh;height:100dvh;max-height:100dvh;border-radius:0;border:0;padding:12px;box-sizing:border-box;background:#0b0d14;overflow:auto}
  #overlay-viewer .viewer-stage{flex:0 0 auto;margin:auto 0}
  #overlay-viewer .viewer-head{margin-bottom:auto}
  #overlay-viewer .preview-controls{margin-top:auto}
  .manage-grid{grid-template-columns:1fr}
  .viewer-modal .preview-controls{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;width:100%}
  .viewer-modal .preview-controls button{min-height:46px}
  .viewer-modal .preview-controls #viewer-close-2{grid-column:1 / -1}
}
`;

function panelStyles() {
  return "<style>" + homeStyles + panelCss + "</style>";
}

function normalizeSearchText(value) {
  return String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function illustratedUploadForm(idPrefix, { number = "", lockNumber = false } = {}) {
  const action = lockNumber ? "/admin/illustrated/" + Number(number) : "/admin/illustrated";
  return '<form method="post" action="' + action + '" enctype="multipart/form-data" data-upload-form>' +
    (lockNumber
      ? '<input type="hidden" name="number" value="' + Number(number) + '">'
      : '<label>Número do louvor<input name="number" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" required placeholder="Ex.: 828" value="' + escapeHtml(number) + '"></label>') +
    '<label>Imagens dos slides na ordem de projeção (PNG, JPG ou WebP)<input type="file" name="images" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" multiple required data-preview-input></label>' +
    '<div class="file-preview" data-file-preview hidden></div>' +
    '<button type="submit">' + (lockNumber ? "Salvar novos slides" : "Enviar slides ilustrados") + "</button>" +
    "</form>";
}

export function illustratedListPage({ songs, query = "", notice = "", errors = [], version }) {
  const totalSlides = songs.reduce((sum, song) => sum + Number(song.slide_count ?? 0), 0);
  const cards = songs.map((song) => {
    const hashes = String(song.slide_hashes ?? song.first_sha256 ?? "").split(",").filter((h) => /^[a-f0-9]{64}$/.test(h));
    const thumb = song.first_sha256
      ? '<img src="/media/illustrated/' + escapeHtml(song.first_sha256) + '.webp" alt="Slide 1 de ' + escapeHtml(song.title) + '" loading="lazy" decoding="async">'
      : "";
    const kb = Math.max(1, Math.round((song.total_bytes ?? 0) / 1024));
    const search = normalizeSearchText(song.number + " " + String(song.number).padStart(2, "0") + " " + song.title);
    return '<article class="media-card" data-ill-card data-search="' + escapeHtml(search) + '" data-number="' + Number(song.number) + '" data-title="' + escapeHtml(song.title) + '" data-slides="' + hashes.join(",") + '">' +
      '<button type="button" class="media-thumb" data-view-ill aria-label="Ver slides de ' + escapeHtml(song.title) + '">' + thumb + '<span class="thumb-hint">Ver slides</span></button>' +
      '<div class="media-body"><div class="media-title"><span class="n">' + String(song.number).padStart(2, "0") + '</span><span class="t">' + escapeHtml(song.title) + "</span></div>" +
      '<div class="media-meta"><span>' + song.slide_count + " slides</span><span>·</span><span>" + kb + " KB</span></div></div>" +
      '<div class="media-actions"><button type="button" class="secondary" data-view-ill>Ver slides</button>' +
      '<a class="button secondary" href="/admin/illustrated/' + Number(song.number) + '">Gerenciar</a>' +
      '<form method="post" action="/admin/illustrated/' + Number(song.number) + '/delete" data-confirm="As imagens ilustradas do louvor ' + Number(song.number) + ' · ' + escapeHtml(song.title) + ' serão removidas e somem do app na próxima sincronização." data-confirm-title="Remover ilustrados?" data-confirm-ok="Remover ilustrados" data-confirm-variant="danger"><button class="secondary">Remover</button></form></div>' +
      "</article>";
  }).join("");
  const body = panelStyles() +
    '<div class="panel-top"><div><h1>Louvores ilustrados</h1>' +
    '<p class="muted panel-summary">' + songs.length + (songs.length === 1 ? " louvor ilustrado" : " louvores ilustrados") + (query ? " encontrados" : "") + " · " + totalSlides + " slides · versão dos dados: " + escapeHtml(version) + "</p></div>" +
    '<button type="button" class="panel-action alt" id="btn-ill-upload">＋ Enviar / substituir ilustrados</button></div>' +
    '<p class="muted">As imagens são sincronizadas automaticamente para o app da igreja.</p>' +
    (notice ? '<p class="notice">' + escapeHtml(notice) + "</p>" : "") +
    (errors.length ? '<div class="error">' + errors.map(escapeHtml).join("<br>") + "</div>" : "") +
    '<form method="get" action="/admin/illustrated" class="panel-search" role="search"><input name="q" id="ill-search" value="' + escapeHtml(query) + '" autocomplete="off" placeholder="Buscar ilustrado por número ou título" aria-label="Buscar louvor ilustrado"></form>' +
    '<p class="muted panel-count" id="ill-count"></p>' +
    (songs.length
      ? '<div class="media-grid" id="ill-grid">' + cards + '</div><p class="empty-state" id="ill-empty" hidden>Nenhum louvor ilustrado encontrado para essa busca.</p>'
      : '<p class="empty-state">' + (query ? "Nenhum louvor ilustrado encontrado para essa busca. " : "Nenhum louvor ilustrado cadastrado ainda. ") + '<a href="/admin/illustrated">Ver todos</a></p>') +
    '<noscript><p class="muted">Sem JavaScript, use a busca enviando o formulário com Enter.</p></noscript>' +
    // Modal upload
    '<div class="overlay" id="overlay-ill-upload"' + (errors.length ? '' : ' hidden') + '><div class="modal" role="dialog" aria-modal="true" aria-labelledby="ill-upload-heading">' +
    '<div class="modal-head"><h2 id="ill-upload-heading">Enviar / substituir ilustrados</h2><button type="button" class="close-x" data-close-ill-upload aria-label="Fechar">×</button></div>' +
    '<div class="modal-body"><p class="muted" style="margin-top:0">Informe o número do louvor e selecione todas as imagens na ordem. Se o louvor já tiver slides ilustrados, eles serão substituídos.</p>' +
    illustratedUploadForm("new") + "</div>" +
    '<div class="modal-foot"><span class="spacer"></span><button type="button" class="secondary" data-close-ill-upload>Cancelar</button></div>' +
    "</div></div>" +
    viewerModalHtml() +
    '<script src="/admin/assets/panel.js" defer><\/script>';
  return layout("Louvores ilustrados", body, { authenticated: true, version, section: "illustrated" });
}

function viewerModalHtml() {
  return '<div class="overlay preview-overlay" id="overlay-viewer" hidden><div class="viewer-modal" role="dialog" aria-modal="true" aria-label="Visualização">' +
    '<div class="viewer-head"><strong id="viewer-title"></strong><button type="button" class="close-x" id="viewer-close" aria-label="Fechar">×</button></div>' +
    '<div class="viewer-stage" id="viewer-stage"></div>' +
    '<div class="preview-controls" id="viewer-controls"><button type="button" class="secondary" id="viewer-prev">← Anterior</button><span class="indicator" id="viewer-indicator"></span>' +
    '<button type="button" class="secondary" id="viewer-next">Próxima →</button><button type="button" id="viewer-close-2">Fechar (Esc)</button></div>' +
    "</div></div>";
}

export function illustratedManagePage({ song, notice = "", errors = [], version }) {
  const hashes = song.slides.map((slide) => slide.sha256).filter((h) => /^[a-f0-9]{64}$/.test(h));
  const thumbs = song.slides.map((slide, index) => '<article class="media-card">' +
    '<button type="button" class="media-thumb" data-view-slide="' + index + '" aria-label="Ver slide ' + slide.position + '">' +
    '<img src="/media/illustrated/' + escapeHtml(slide.sha256) + '.webp" alt="Slide ' + slide.position + '" loading="lazy" decoding="async"><span class="thumb-hint">Ampliar</span></button>' +
    '<div class="media-body"><div class="media-meta"><span>Slide ' + slide.position + "</span><span>·</span><span>" + Math.max(1, Math.round(slide.size_bytes / 1024)) + " KB</span></div></div></article>").join("");
  const body = panelStyles() +
    '<p style="margin-top:0"><a href="/admin/illustrated">← Voltar aos ilustrados</a></p>' +
    '<div class="panel-top"><div><h1>' + escapeHtml(song.title) + "</h1>" +
    '<p class="muted panel-summary">Louvor ' + String(song.number).padStart(2, "0") + " · " + song.slides.length + " slides ilustrados · versão dos dados: " + escapeHtml(version) + "</p></div>" +
    '<div class="row"><button type="button" class="panel-action alt" id="btn-ill-replace">Substituir slides</button>' +
    (song.slides.length ? '<form method="post" action="/admin/illustrated/' + Number(song.number) + '/delete" data-confirm="Todos os slides ilustrados do louvor ' + Number(song.number) + ' · ' + escapeHtml(song.title) + ' serão removidos e somem do app na próxima sincronização." data-confirm-title="Remover ilustrados?" data-confirm-ok="Remover ilustrados" data-confirm-variant="danger" style="margin:0"><button class="danger" style="min-height:52px">Remover ilustrações</button></form>' : "") +
    "</div></div>" +
    (notice ? '<p class="notice">' + escapeHtml(notice) + "</p>" : "") +
    (errors.length ? '<div class="error">' + errors.map(escapeHtml).join("<br>") + "</div>" : "") +
    '<div data-ill-card data-number="' + Number(song.number) + '" data-title="' + escapeHtml(song.title) + '" data-slides="' + hashes.join(",") + '" hidden></div>' +
    (song.slides.length ? '<div class="manage-grid">' + thumbs + "</div>" : '<p class="empty-state">Este louvor ainda não possui slides ilustrados.</p>') +
    '<div class="overlay" id="overlay-ill-upload" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="ill-upload-heading">' +
    '<div class="modal-head"><h2 id="ill-upload-heading">Substituir slides · ' + escapeHtml(song.title) + '</h2><button type="button" class="close-x" data-close-ill-upload aria-label="Fechar">×</button></div>' +
    '<div class="modal-body"><p class="muted" style="margin-top:0">Selecione todas as imagens na ordem de projeção. Os slides atuais serão substituídos.</p>' +
    illustratedUploadForm("replace", { number: song.number, lockNumber: true }) + "</div>" +
    '<div class="modal-foot"><span class="spacer"></span><button type="button" class="secondary" data-close-ill-upload>Cancelar</button></div>' +
    "</div></div>" +
    viewerModalHtml() +
    '<script src="/admin/assets/panel.js" defer><\/script>';
  return layout("Ilustrações · " + song.title, body, { authenticated: true, version, section: "illustrated" });
}

function noticeFormsHtml(values = {}) {
  const imageTitle = values.kind === "image" ? values.title ?? "" : "";
  const textTitle = values.kind === "text" ? values.title ?? "" : "";
  const textContent = values.kind === "text" ? values.contentText ?? "" : "";
  return '<div class="kind-tabs" role="tablist"><button type="button" class="' + (values.kind === "text" ? "" : "active") + '" data-kind-tab="image">Imagem (PNG ou JPG)</button>' +
    '<button type="button" class="' + (values.kind === "text" ? "active" : "") + '" data-kind-tab="text">Texto</button></div>' +
    '<form method="post" action="/admin/notices" enctype="multipart/form-data" data-kind-form="image"' + (values.kind === "text" ? " hidden" : "") + ">" +
    '<input type="hidden" name="kind" value="image">' +
    '<label>Título do aviso<input name="title" value="' + escapeHtml(imageTitle) + '" maxlength="120" autocomplete="off" required placeholder="Ex.: Culto de Ceia"></label>' +
    '<label>Arquivo PNG ou JPG (até 5 MB)<input type="file" name="image" accept="image/png,image/jpeg,.png,.jpg,.jpeg" required data-preview-input></label>' +
    '<div class="file-preview" data-file-preview hidden></div>' +
    "<button>Salvar imagem</button></form>" +
    '<form method="post" action="/admin/notices" enctype="multipart/form-data" data-kind-form="text"' + (values.kind === "text" ? "" : " hidden") + ">" +
    '<input type="hidden" name="kind" value="text">' +
    '<label>Título do aviso<input name="title" value="' + escapeHtml(textTitle) + '" maxlength="120" autocomplete="off" required placeholder="Ex.: AVISO PRINCIPAL"></label>' +
    '<label>Texto exibido na tela de espera<textarea class="notice-text" name="contentText" required>' + escapeHtml(textContent) + "</textarea></label>" +
    "<button>Salvar texto</button></form>" +
    '<noscript><style>.kind-tabs{display:none}form[data-kind-form][hidden]{display:block}</style></noscript>';
}

export function noticeListPage({ notices, notice = "", version }) {
  const images = notices.filter((n) => n.kind === "image").length;
  const texts = notices.length - images;
  const cards = notices.map((item) => {
    const id = encodeURIComponent(item.id);
    const isImage = item.kind === "image";
    const preview = isImage
      ? '<img src="/admin/notices/' + id + '/image" alt="' + escapeHtml(item.title) + '" loading="lazy" decoding="async">'
      : '<span class="text-thumb">' + escapeHtml(item.content_text ?? "") + "</span>";
    const meta = isImage ? Math.max(1, Math.round((item.image_bytes ?? 0) / 1024)) + " KB" : (item.content_text ?? "").length + " caracteres";
    return '<article class="media-card" data-notice-card data-id="' + escapeHtml(item.id) + '" data-kind="' + (isImage ? "image" : "text") + '" data-title="' + escapeHtml(item.title) + '">' +
      (isImage ? "" : '<template data-notice-text>' + escapeHtml(item.content_text ?? "") + "</template>") +
      '<button type="button" class="media-thumb" data-view-notice aria-label="Visualizar aviso ' + escapeHtml(item.title) + '">' + preview + '<span class="thumb-hint">Visualizar</span></button>' +
      '<div class="media-body"><div class="media-title"><span class="t">' + escapeHtml(item.title) + "</span></div>" +
      '<div class="media-meta"><span class="badge ' + (isImage ? "kind-image" : "kind-text") + '">' + (isImage ? "Imagem" : "Texto") + "</span><span>" + meta + "</span></div></div>" +
      '<div class="media-actions"><button type="button" class="secondary" data-view-notice>Visualizar</button>' +
      '<form method="post" action="/admin/notices/' + id + '/delete" data-confirm="O aviso ' + escapeHtml(item.title) + ' será excluído e some do app na próxima sincronização." data-confirm-title="Excluir aviso?" data-confirm-ok="Excluir aviso" data-confirm-variant="danger"><button class="secondary">Excluir</button></form></div>' +
      "</article>";
  }).join("");
  const body = panelStyles() +
    '<div class="panel-top"><div><h1>Avisos da tela de espera</h1>' +
    '<p class="muted panel-summary">' + notices.length + (notices.length === 1 ? " aviso" : " avisos") + " · " + images + (images === 1 ? " imagem" : " imagens") + " · " + texts + " texto · versão dos dados: " + escapeHtml(version) + "</p></div>" +
    '<button type="button" class="panel-action" id="btn-notice-add">＋ Adicionar aviso</button></div>' +
    '<p class="muted">Os avisos cadastrados aqui sincronizam automaticamente para a aba <strong>Templates</strong> do app da igreja.</p>' +
    (notice ? '<p class="notice">' + escapeHtml(notice) + "</p>" : "") +
    (notices.length > 3 ? '<div class="panel-search"><input id="notice-search" autocomplete="off" placeholder="Filtrar avisos por título" aria-label="Filtrar avisos"></div>' : "") +
    (notices.length ? '<div class="media-grid" id="notice-grid">' + cards + '</div><p class="empty-state" id="notice-empty" hidden>Nenhum aviso encontrado.</p>' : '<p class="empty-state">Nenhum aviso cadastrado ainda. Use <strong>Adicionar aviso</strong> para criar o primeiro.</p>') +
    '<noscript><p><a class="button" href="/admin/notices/new">Novo aviso</a></p></noscript>' +
    '<div class="overlay" id="overlay-notice-add" hidden><div class="modal" role="dialog" aria-modal="true" aria-labelledby="notice-add-heading">' +
    '<div class="modal-head"><h2 id="notice-add-heading">Adicionar aviso</h2><button type="button" class="close-x" data-close-notice-add aria-label="Fechar">×</button></div>' +
    '<div class="modal-body">' + noticeFormsHtml() + "</div>" +
    '<div class="modal-foot"><span class="spacer"></span><button type="button" class="secondary" data-close-notice-add>Cancelar</button></div>' +
    "</div></div>" +
    viewerModalHtml() +
    '<script src="/admin/assets/panel.js" defer><\/script>';
  return layout("Avisos", body, { authenticated: true, version, section: "notices" });
}

export function noticeFormPage({ values = {}, errors = [], version }) {
  const body = panelStyles() +
    '<p style="margin-top:0"><a href="/admin/notices">← Voltar aos avisos</a></p><h1>Novo aviso</h1>' +
    (errors.length ? '<div class="error">' + errors.map(escapeHtml).join("<br>") + "</div>" : "") +
    '<div class="card">' + noticeFormsHtml(values) + "</div>";
  return layout("Novo aviso", body + '<script src="/admin/assets/panel.js" defer><\/script>', { authenticated: true, version, section: "notices" });
}
