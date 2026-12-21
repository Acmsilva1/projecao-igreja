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
`;

function layout(title, body, { authenticated = false, version = null, section = "songs" } = {}) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)} · Projeção Igreja</title><style>${styles}</style></head><body>
${authenticated ? `<header><div class="row"><strong>PROJEÇÃO IGREJA · PAINEL</strong><nav><a href="/admin" class="${section === "songs" ? "active" : ""}">Louvores</a><a href="/admin/illustrated" class="${section === "illustrated" ? "active" : ""}">Ilustrados</a><a href="/admin/notices" class="${section === "notices" ? "active" : ""}">Avisos</a></nav></div><div class="row">${version !== null ? `<span class="muted" id="header-version">Versão dos dados: ${version}</span>` : ""}<form method="post" action="/logout"><button class="secondary">Sair</button></form></div></header>` : ""}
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

export function noticeListPage({ notices, notice = "", version }) {
  const rows = notices.map((item) => {
    const preview = item.kind === "image"
      ? `<img class="thumb" src="/admin/notices/${encodeURIComponent(item.id)}/image" alt="${escapeHtml(item.title)}">`
      : `<div class="excerpt">${escapeHtml((item.content_text ?? "").split("\n").slice(0, 3).join("\n"))}</div>`;
    const meta = item.kind === "image" ? `${Math.max(1, Math.round((item.image_bytes ?? 0) / 1024))} KB` : "Texto";
    return `<tr>
<td>${preview}</td>
<td><strong>${escapeHtml(item.title)}</strong><div class="muted"><span class="badge">${item.kind === "image" ? "Imagem" : "Texto"}</span> · ${meta}</div></td>
<td style="text-align:right"><form method="post" action="/admin/notices/${encodeURIComponent(item.id)}/delete"><button class="secondary">Excluir</button></form></td>
</tr>`;
  }).join("");
  return layout("Avisos", `<div class="row" style="justify-content:space-between"><h1>Avisos da tela de espera</h1><a class="button" href="/admin/notices/new">Novo aviso</a></div>
<p class="muted">Os avisos cadastrados aqui sincronizam automaticamente para a aba <strong>Templates</strong> do app da igreja.</p>
${notice ? `<p class="notice">${escapeHtml(notice)}</p>` : ""}
<p class="muted">${notices.length} avisos cadastrados</p>
<table><thead><tr><th>PRÉVIA</th><th>AVISO</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="3" class="muted">Nenhum aviso cadastrado ainda.</td></tr>`}</tbody></table>`, { authenticated: true, version, section: "notices" });
}

export function noticeFormPage({ values = {}, errors = [], version }) {
  return layout("Novo aviso", `<p><a href="/admin/notices">← Voltar aos avisos</a></p>
<h1>Novo aviso</h1>
${errors.length ? `<div class="error">${errors.map(escapeHtml).join("<br>")}</div>` : ""}
<div class="card">
<h2 style="margin-top:0;font-size:17px">Aviso de imagem (PNG ou JPG)</h2>
<form method="post" action="/admin/notices" enctype="multipart/form-data">
<input type="hidden" name="kind" value="image">
<label>Título do aviso<input name="title" value="${escapeHtml(values.kind === "image" ? values.title ?? "" : "")}" maxlength="120" required placeholder="Ex.: Culto de Ceia"></label>
<label>Arquivo PNG ou JPG (até 5 MB)<input type="file" name="image" accept="image/png,image/jpeg,.png,.jpg,.jpeg" required></label>
<button>Salvar imagem</button>
</form>
</div>
<div class="card">
<h2 style="margin-top:0;font-size:17px">Aviso de texto</h2>
<form method="post" action="/admin/notices" enctype="multipart/form-data">
<input type="hidden" name="kind" value="text">
<label>Título do aviso<input name="title" value="${escapeHtml(values.kind === "text" ? values.title ?? "" : "")}" maxlength="120" required placeholder="Ex.: AVISO PRINCIPAL"></label>
<label>Texto exibido na tela de espera<textarea class="notice-text" name="contentText" required>${escapeHtml(values.kind === "text" ? values.contentText ?? "" : "")}</textarea></label>
<button>Salvar texto</button>
</form>
</div>`, { authenticated: true, version, section: "notices" });
}

export function stanzasToText(stanzas) {
  return stanzas.join(`\n${STANZA_SEPARATOR}\n`);
}

export function illustratedListPage({ songs, query = "", notice = "", errors = [], version }) {
  const rows = songs.map((song) => {
    const thumb = song.first_sha256
      ? `<img class="thumb" src="/media/illustrated/${escapeHtml(song.first_sha256)}.webp" alt="${escapeHtml(song.title)}">`
      : "";
    const kb = Math.max(1, Math.round((song.total_bytes ?? 0) / 1024));
    return `<tr>
<td>${thumb}</td>
<td class="num">${isGroupSong(song.title) ? "GL" : String(song.number).padStart(2, "0")}</td>
<td><a href="/admin/illustrated/${song.number}"><strong>${escapeHtml(song.title)}</strong></a><div class="muted">${song.slide_count} slides · ${kb} KB</div></td>
<td style="text-align:right"><div class="row" style="justify-content:flex-end"><a class="button secondary" href="/admin/illustrated/${song.number}">Gerenciar</a><form method="post" action="/admin/illustrated/${song.number}/delete"><button class="secondary">Remover</button></form></div></td>
</tr>`;
  }).join("");
  return layout("Louvores ilustrados", `<div class="row" style="justify-content:space-between"><h1>Louvores ilustrados</h1></div>
<p class="muted">As imagens ficam fora do SQLite e são sincronizadas de forma incremental por SHA-256 para o cache local do app.</p>
${notice ? `<p class="notice">${escapeHtml(notice)}</p>` : ""}
${errors.length ? `<div class="error">${errors.map(escapeHtml).join("<br>")}</div>` : ""}
<div class="card">
<h2 style="margin-top:0;font-size:17px">Vincular ou substituir slides ilustrados</h2>
<form method="post" action="/admin/illustrated" enctype="multipart/form-data">
<div class="grid">
<label>Número do louvor<input name="number" inputmode="numeric" required placeholder="Ex.: 828"></label>
<label>Imagens dos slides na ordem (PNG, JPG ou WebP)<input type="file" name="images" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" multiple required></label>
</div>
<button>Enviar slides ilustrados</button>
</form>
</div>
<form method="get" action="/admin/illustrated" class="row" style="margin-bottom:14px"><input name="q" value="${escapeHtml(query)}" placeholder="Buscar louvor ilustrado por número ou título" style="flex:1"><button class="secondary">Buscar</button></form>
<p class="muted">${songs.length} louvores ilustrados</p>
<table><thead><tr><th>CAPA</th><th>Nº</th><th>LOUVOR</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="4" class="muted">Nenhum louvor ilustrado cadastrado ainda.</td></tr>`}</tbody></table>`, { authenticated: true, version, section: "illustrated" });
}

export function illustratedManagePage({ song, notice = "", errors = [], version }) {
  const thumbs = song.slides.map((slide) => `<div class="card" style="padding:10px;margin:0">
<div class="muted" style="margin-bottom:6px">Slide ${slide.position} · ${Math.max(1, Math.round(slide.size_bytes / 1024))} KB</div>
<img src="/media/illustrated/${escapeHtml(slide.sha256)}.webp" alt="Slide ${slide.position}" style="width:100%;aspect-ratio:16/9;object-fit:contain;background:#000;border-radius:6px;display:block">
</div>`).join("");
  return layout(`Ilustrações · ${song.title}`, `<p><a href="/admin/illustrated">← Voltar aos ilustrados</a></p>
<h1>${escapeHtml(song.title)}</h1>
<p class="muted">${isGroupSong(song.title) ? "Grupo de Louvor" : `Louvor ${String(song.number).padStart(2, "0")}`} · ${song.slides.length} slides ilustrados</p>
${notice ? `<p class="notice">${escapeHtml(notice)}</p>` : ""}
${errors.length ? `<div class="error">${errors.map(escapeHtml).join("<br>")}</div>` : ""}
<div class="card">
<h2 style="margin-top:0;font-size:17px">Substituir slides ilustrados</h2>
<form method="post" action="/admin/illustrated/${song.number}" enctype="multipart/form-data">
<label>Selecione todas as imagens na ordem de projeção (PNG, JPG ou WebP)<input type="file" name="images" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" multiple required></label>
<div class="row"><button>Salvar novos slides</button></form>
${song.slides.length ? `<form method="post" action="/admin/illustrated/${song.number}/delete"><button class="danger">Remover ilustrações</button></form>` : ""}
</div>
</div>
${song.slides.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px">${thumbs}</div>` : `<p class="muted">Este louvor ainda não possui slides ilustrados.</p>`}`, { authenticated: true, version, section: "illustrated" });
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
.preview-text{width:100%;max-width:96%;min-height:0;flex:1;display:grid;place-items:center;align-self:center;overflow:hidden;margin:0;color:#fff;white-space:pre-wrap;font-weight:600;font-size:7.5cqh;line-height:1.2;text-align:center;text-shadow:0 2px 18px #001a2c}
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
`;

const CHIP_GROUPS = [
  { title: "Vozes", cls: "voice", kind: "inline", items: [["(T)", "Todos"], ["(H)", "Homens"], ["(M)", "Mulheres"], ["(S)", "Servas / soprano"], ["(V)", "Varões"], ["(SERVAS)", "Servas"], ["(VARÕES)", "Varões"]] },
  { title: "Repetições", cls: "repeat", kind: "inline", items: [["(2X)", "Repetir 2 vezes"], ["(3X)", "Repetir 3 vezes"], ["(2X NO FINAL)", "Repetir 2 vezes no final"], ["(2X NO INÍCIO)", "Repetir 2 vezes no início"]] },
  { title: "Blocos", cls: "block", kind: "block", items: [["CORO", "Marca a linha de coro (amarela)"], ["CORO (2X)", "Coro repetido 2 vezes"], ["INSTRUMENTOS", "Parte instrumental (ganha ♪)"], ["FINAL:", "Indicação de final"]] },
];

function chipsBar() {
  const groups = CHIP_GROUPS.map((group) => {
    const chips = group.items.map(([marker, tip]) =>
      '<button type="button" class="chip ' + group.cls + '" data-marker="' + escapeHtml(marker) + '" data-kind="' + group.kind + '" title="' + escapeHtml(tip + " — insere onde o cursor está parado") + '">' + escapeHtml(marker) + "</button>",
    ).join("");
    return '<span class="chip-title">' + group.title + "</span>" + chips;
  });
  return '<div class="chips-bar" data-chips><div class="chip-group chip-row-voices">' + groups[0] + '</div><div class="chip-group chip-row-marks">' + groups[1] + groups[2] + "</div>" + '<span class="chips-hint">Clique num item para inserir exatamente onde o cursor está parado na estrofe ativa (destacada).</span></div>';
  //
  return '<div class="chips-bar" data-chips>' + groups + '<span class="chips-hint">Clique num item para inserir exatamente onde o cursor está parado na estrofe ativa (destacada).</span></div>';
}

function editorMarkup(id) {
  return '<div class="editor" id="editor-' + id + '">' +
    '<div class="flash" data-flash hidden></div>' +
    '<div class="editor-top">' +
    '<label>Número<input data-field="number" inputmode="numeric" maxlength="4" autocomplete="off"></label>' +
    '<label>Título<input data-field="title" maxlength="200" autocomplete="off" placeholder="Ex.: TEU POVO CLAMA"></label>' +
    "</div>" +
    '<label class="cias-toggle"><input type="checkbox" data-field="cias"> Infantil (<code>CIAS&nbsp;-&nbsp;</code>) — coloca o prefixo no título; na projeção o número fica oculto</label>' +
    chipsBar() +
    '<div class="stanzas" data-stanzas></div>' +
    '<div class="stanza-actions"><button type="button" class="secondary" data-act="add-stanza">+ Adicionar estrofe</button>' +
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
    '<script src="/admin/assets/songs.js" defer><\/script>';
  return layout("Louvores", "<style>" + homeStyles + "</style>" + body, { authenticated: true, version, section: "songs" });
}
