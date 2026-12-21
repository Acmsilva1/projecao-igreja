import { STANZA_SEPARATOR } from "./repositories/songs.js";

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function isGroupSong(title) {
  return /^GL\s*-\s*/i.test(title);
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
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · Projeção Igreja</title><style>${styles}</style></head><body>
${authenticated ? `<header><div class="row"><strong>PROJEÇÃO IGREJA · PAINEL</strong><nav><a href="/admin" class="${section === "songs" ? "active" : ""}">Louvores</a><a href="/admin/illustrated" class="${section === "illustrated" ? "active" : ""}">Ilustrados</a><a href="/admin/notices" class="${section === "notices" ? "active" : ""}">Avisos</a></nav></div><div class="row">${version !== null ? `<span class="muted">Versão dos dados: ${version}</span>` : ""}<form method="post" action="/logout"><button class="secondary">Sair</button></form></div></header>` : ""}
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
